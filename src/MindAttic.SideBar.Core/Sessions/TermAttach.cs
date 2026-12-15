using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Text;
using MindAttic.SideBar.Platform.Ipc;
using MindAttic.SideBar.Term;

namespace MindAttic.SideBar.Sessions;

/// <summary>
/// <c>orchestrator attach &lt;session&gt;</c>'s viewer (M.ORCH-T4980): joins a CLI's TermHost session as an interactive viewer
/// and makes the console it runs in that CLI's terminal -- the Replay and live VT output written to the console as the CLI wrote
/// it, the console's raw keys sent back as Input frames, and the console's size sent as Resize frames (taking the size on attach,
/// so the CLI fits this window). It holds the session's <see cref="TermViewerSlot"/> while attached, so the fallback viewers and
/// Show CLI count the session as already having a window and never open a second one. It ends when the CLI exits or its host
/// goes away; closing the window ends this process only, and the CLI runs on under its host.
/// </summary>
public static class TermAttach
{
    /// <summary>How often the console's size is checked for a resize.</summary>
    public static TimeSpan ResizeEvery { get; } = TimeSpan.FromMilliseconds(200);

    /// <summary>How this viewer names itself in its Hello (the host logs it), with this machine's name.</summary>
    public static string ViewerId => TermProtocol.LogSafeId(TermProtocol.ViewerIdOn($"attach-{Environment.ProcessId}"));

    /// <summary>Written to the console once the attach ends: the modes a CLI may have left on (alternate screen, hidden cursor,
    /// mouse tracking, bracketed paste, focus events, win32-input-mode, application cursor keys) turned off, so the window is a
    /// plain console again.</summary>
    public const string ResetModes = "\u001b[?1049l\u001b[?25h\u001b[?1000l\u001b[?1002l\u001b[?1003l\u001b[?1006l\u001b[?2004l\u001b[?1004l\u001b[?9001l\u001b[?1l\u001b[0m";

    /// <summary>Written before the Replay: the screen and scrollback cleared and the cursor home, so the replay draws on a clean window.</summary>
    public const string ClearScreen = "\u001b[0m\u001b[2J\u001b[3J\u001b[H";

    /// <summary>How an attach ended.</summary>
    /// <param name="ExitCode">The CLI's exit code when it exited; null when the host went away or the attach was cancelled.</param>
    /// <param name="Message">What to tell the person.</param>
    public sealed record Ended(int? ExitCode, string Message);

    /// <summary>Takes <paramref name="sessionId"/>'s viewer slot (<see cref="TermViewerSlot.MutexName"/>), held until the returned
    /// handle is disposed or this process ends; null when another viewer already holds it.</summary>
    public static IDisposable? TryHoldSlot(string sessionId)
    {
        var mutex = new Mutex(false, TermViewerSlot.MutexName(sessionId), out var createdNew);
        if (createdNew) return mutex;
        mutex.Dispose();
        return null;
    }

    /// <summary>Connects to <paramref name="pipeName"/> (the session's TermHost pipe) and runs <see cref="RunAsync"/> over it.</summary>
    public static async Task<Ended> AttachAsync(string pipeName, Stream console, Stream keys, Func<(ushort Cols, ushort Rows)> size,
        Action<string>? title, CancellationToken ct)
    {
        await using var pipe = new NamedPipeClientStream(".", IpcPipes.Name(pipeName), PipeDirection.InOut,
            PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
        using (var connecting = CancellationTokenSource.CreateLinkedTokenSource(ct))
        {
            connecting.CancelAfter(TermSendKeys.Timeout);
            await pipe.ConnectAsync(connecting.Token).ConfigureAwait(false);
        }
        return await RunAsync(pipe, console, keys, size, title, ct).ConfigureAwait(false);
    }

    /// <summary>
    /// Attaches over <paramref name="host"/> (a TermHost pipe, or any stream carrying its frames) as an interactive viewer of size
    /// <paramref name="size"/>: writes the Replay and every Output frame to <paramref name="console"/>, sends what
    /// <paramref name="keys"/> reads as Input frames, sends a Resize whenever <paramref name="size"/> changes, and passes each
    /// Title to <paramref name="title"/>. Answers once the CLI exits, the host closes the pipe, or <paramref name="ct"/> is cancelled.
    /// </summary>
    public static async Task<Ended> RunAsync(Stream host, Stream console, Stream keys, Func<(ushort Cols, ushort Rows)> size,
        Action<string>? title, CancellationToken ct)
    {
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var writeLock = new SemaphoreSlim(1, 1);
        async Task SendAsync(TermFrameKind kind, ReadOnlyMemory<byte> payload)
        {
            await writeLock.WaitAsync(stop.Token).ConfigureAwait(false);
            try
            {
                await host.WriteAsync(TermProtocol.Frame(kind, payload.Span), stop.Token).ConfigureAwait(false);
                await host.FlushAsync(stop.Token).ConfigureAwait(false);
            }
            finally { writeLock.Release(); }
        }

        var (cols, rows) = size();
        await SendAsync(TermFrameKind.Hello, TermProtocol.Hello(TermProtocol.MultiViewer, cols, rows, interactive: true, ViewerId)).ConfigureAwait(false);

        var live = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var reader = Task.Run(() => ReadAsync(host, console, title, live, stop.Token), CancellationToken.None);
        var writers = Task.Run(async () =>
        {
            await live.Task.WaitAsync(stop.Token).ConfigureAwait(false);
            // This window is the CLI's own: it takes the size, so the CLI draws to fit it.
            await SendAsync(TermFrameKind.TakeSize, ReadOnlyMemory<byte>.Empty).ConfigureAwait(false);
            await SendAsync(TermFrameKind.Resize, TermProtocol.Size(cols, rows)).ConfigureAwait(false);
            await Task.WhenAll(PumpKeysAsync(keys, SendAsync, stop.Token), WatchSizeAsync(size, (cols, rows), SendAsync, stop.Token)).ConfigureAwait(false);
        }, CancellationToken.None);

        var ended = await reader.ConfigureAwait(false);
        stop.Cancel();
        // A console read can't be cancelled, so the key pump isn't waited on: the process ends with it still blocked.
        _ = writers.ContinueWith(t => _ = t.Exception, TaskScheduler.Default);
        return ended;
    }

    private static async Task<Ended> ReadAsync(Stream host, Stream console, Action<string>? title, TaskCompletionSource live, CancellationToken ct)
    {
        try
        {
            while (true)
            {
                var (kind, payload) = await TermProtocol.ReadFrameAsync(host, ct).ConfigureAwait(false);
                switch (kind)
                {
                    case TermFrameKind.Hello:
                        if (TermProtocol.ReadHello(payload) is { } hello && TermProtocol.Check(hello.Protocol) is { Ok: false } compat)
                            return new Ended(null, compat.Message);
                        break;
                    case TermFrameKind.Replay when TermProtocol.ReadReplay(payload) is { } replay:
                        await console.WriteAsync(Encoding.UTF8.GetBytes(ClearScreen), ct).ConfigureAwait(false);
                        await console.WriteAsync(replay.Data, ct).ConfigureAwait(false);
                        await console.WriteAsync(replay.Reassert, ct).ConfigureAwait(false);
                        await console.FlushAsync(ct).ConfigureAwait(false);
                        break;
                    case TermFrameKind.Live:
                        live.TrySetResult();
                        break;
                    case TermFrameKind.Output:
                        await console.WriteAsync(payload, ct).ConfigureAwait(false);
                        await console.FlushAsync(ct).ConfigureAwait(false);
                        break;
                    case TermFrameKind.Title:
                        title?.Invoke(TermProtocol.ReadTitle(payload));
                        break;
                    case TermFrameKind.Exit:
                        var code = TermProtocol.ReadExit(payload);
                        return new Ended(code, $"The CLI exited (code {code}).");
                }
            }
        }
        catch (EndOfStreamException) { return new Ended(null, "The CLI's host closed the session."); }
        catch (OperationCanceledException) { return new Ended(null, "Detached."); }
        catch (IOException ex) { return new Ended(null, $"The CLI's host went away: {ex.Message}"); }
        catch (InvalidDataException ex) { return new Ended(null, $"The CLI's host sent a bad frame: {ex.Message}"); }
        finally { live.TrySetCanceled(); }
    }

    private static async Task PumpKeysAsync(Stream keys, Func<TermFrameKind, ReadOnlyMemory<byte>, Task> send, CancellationToken ct)
    {
        var buffer = new byte[4096];
        while (!ct.IsCancellationRequested)
        {
            var read = await keys.ReadAsync(buffer, ct).ConfigureAwait(false);
            if (read <= 0) return;
            await send(TermFrameKind.Input, buffer.AsMemory(0, read).ToArray()).ConfigureAwait(false);
        }
    }

    private static async Task WatchSizeAsync(Func<(ushort Cols, ushort Rows)> size, (ushort Cols, ushort Rows) last,
        Func<TermFrameKind, ReadOnlyMemory<byte>, Task> send, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            await Task.Delay(ResizeEvery, ct).ConfigureAwait(false);
            var now = size();
            if (now == last || now.Cols == 0 || now.Rows == 0) continue;
            last = now;
            await send(TermFrameKind.Resize, TermProtocol.Size(now.Cols, now.Rows)).ConfigureAwait(false);
        }
    }
}

/// <summary>
/// Puts the Windows console into raw VT mode for <see cref="TermAttach"/> (M.ORCH-T4980): input as VT sequences with no line
/// editing, echo or Ctrl+C handling (so Ctrl+C reaches the CLI as a key), output with VT processing on and UTF-8 both ways.
/// Disposing restores the modes and code pages it found.
/// </summary>
[SupportedOSPlatform("windows")]
public sealed class RawConsole : IDisposable
{
    private const int StdInput = -10, StdOutput = -11;
    private const uint EnableProcessedInput = 0x1, EnableLineInput = 0x2, EnableEchoInput = 0x4, EnableWindowInput = 0x8,
        EnableMouseInput = 0x10, EnableQuickEditMode = 0x40, EnableExtendedFlags = 0x80, EnableVirtualTerminalInput = 0x200;
    private const uint EnableProcessedOutput = 0x1, EnableWrapAtEolOutput = 0x2, EnableVirtualTerminalProcessing = 0x4,
        DisableNewlineAutoReturn = 0x8;

    private readonly IntPtr input, output;
    private readonly uint inputMode, outputMode, inputCp, outputCp;

    private RawConsole(IntPtr input, IntPtr output, uint inputMode, uint outputMode)
    {
        this.input = input;
        this.output = output;
        this.inputMode = inputMode;
        this.outputMode = outputMode;
        inputCp = GetConsoleCP();
        outputCp = GetConsoleOutputCP();
    }

    /// <summary>Raw mode on the console this process runs in; null (with <paramref name="error"/>) when there is none, or it
    /// won't take VT mode.</summary>
    public static RawConsole? Enter(out string? error)
    {
        var input = GetStdHandle(StdInput);
        var output = GetStdHandle(StdOutput);
        if (!GetConsoleMode(input, out var inMode) || !GetConsoleMode(output, out var outMode))
        {
            error = "attach needs a console window: its input or output is redirected.";
            return null;
        }
        var raw = new RawConsole(input, output, inMode, outMode);
        var newIn = (inMode | EnableVirtualTerminalInput | EnableExtendedFlags | EnableWindowInput)
            & ~(EnableProcessedInput | EnableLineInput | EnableEchoInput | EnableMouseInput | EnableQuickEditMode);
        var newOut = outMode | EnableProcessedOutput | EnableWrapAtEolOutput | EnableVirtualTerminalProcessing | DisableNewlineAutoReturn;
        if (!SetConsoleMode(output, newOut) || !SetConsoleMode(input, newIn))
        {
            raw.Dispose();
            error = "This console doesn't take VT mode; attach in Windows Terminal or a Windows 10+ console.";
            return null;
        }
        SetConsoleCP(65001);
        SetConsoleOutputCP(65001);
        error = null;
        return raw;
    }

    /// <summary>The console window's size, in cells.</summary>
    public (ushort Cols, ushort Rows) Size()
    {
        if (!GetConsoleScreenBufferInfo(output, out var info)) return (0, 0);
        var cols = info.Right - info.Left + 1;
        var rows = info.Bottom - info.Top + 1;
        return ((ushort)Math.Clamp(cols, 0, ushort.MaxValue), (ushort)Math.Clamp(rows, 0, ushort.MaxValue));
    }

    /// <summary>Restores the console's modes and code pages.</summary>
    public void Dispose()
    {
        SetConsoleMode(input, inputMode);
        SetConsoleMode(output, outputMode);
        if (inputCp != 0) SetConsoleCP(inputCp);
        if (outputCp != 0) SetConsoleOutputCP(outputCp);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ScreenBufferInfo
    {
        public short SizeX, SizeY, CursorX, CursorY;
        public ushort Attributes;
        public short Left, Top, Right, Bottom;
        public short MaxX, MaxY;
    }

    [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr GetStdHandle(int handle);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetConsoleMode(IntPtr handle, out uint mode);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool SetConsoleMode(IntPtr handle, uint mode);
    [DllImport("kernel32.dll")] private static extern uint GetConsoleCP();
    [DllImport("kernel32.dll")] private static extern uint GetConsoleOutputCP();
    [DllImport("kernel32.dll")] private static extern bool SetConsoleCP(uint codePage);
    [DllImport("kernel32.dll")] private static extern bool SetConsoleOutputCP(uint codePage);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetConsoleScreenBufferInfo(IntPtr handle, out ScreenBufferInfo info);
}
