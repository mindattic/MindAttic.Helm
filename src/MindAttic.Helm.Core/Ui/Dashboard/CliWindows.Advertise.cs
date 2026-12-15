using System.Runtime.InteropServices;
using MindAttic.Helm.Settings;

namespace MindAttic.Helm.Ui.Dashboard;

public static partial class CliWindows
{
    /// <summary>
    /// Shows the user where focus went (M.ORCH-T5235): once a sidebar click has brought CLI window <paramref name="hwnd"/> forward,
    /// a ring pulses around its visible frame for <c>CliFlashMilliseconds</c>, in a topmost window the pointer and keyboard pass
    /// straight through, so it can't take focus or a click back; and, with <c>CliFocusWarpPointer</c> on, the pointer moves onto
    /// the window over its input line, near its bottom, where the keyboard already is. Runs on a thread of its own, so the
    /// command answers at once; anything that fails only skips the show.
    /// </summary>
    private static void Advertise(DashboardModel model, string tabId, IntPtr hwnd)
    {
        if (!OperatingSystem.IsWindows() || hwnd == IntPtr.Zero) return;
        var settings = model.Store.TryLoadSettings(out var s) ? s : new OrchestratorSettings();
        var ms = Math.Clamp(settings.CliFlashMilliseconds, 0, 5000);
        var thickness = Math.Clamp(settings.CliFlashThickness, 2, 40);
        var warp = settings.CliFocusWarpPointer;
        if (ms == 0 && !warp) return;
        var thread = new Thread(() =>
        {
            try
            {
                // UiHost isn't DPI-aware; this thread is, so the frame, the ring and the pointer all count physical pixels.
                SetThreadDpiAwarenessContext((IntPtr)(-4) /* DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 */);
                if (VisibleFrame(hwnd) is not { } frame) return;
                if (warp)
                {
                    var (x, y) = PointerSpot(frame.Left, frame.Top, frame.Right, frame.Bottom);
                    SetCursorPos(x, y);
                }
                if (ms > 0) Flash(frame, ms, thickness);
            }
            catch (Exception ex) when (ex is ExternalException or InvalidOperationException or EntryPointNotFoundException)
            {
                OrchestratorLog.For("Dashboard").Warning(ex, "Focus CLI {Tab:l}: its window couldn't be shown off", tabId);
            }
        })
        { IsBackground = true, Name = "CLI focus flash" };
        thread.Start();
    }

    /// <summary>Where the pointer lands on a window from (<paramref name="left"/>, <paramref name="top"/>) to (<paramref name="right"/>,
    /// <paramref name="bottom"/>): its middle across, over its input line near the bottom (a quarter of its height up at most,
    /// <see cref="PointerInset"/> pixels for a tall one).</summary>
    internal static (int X, int Y) PointerSpot(int left, int top, int right, int bottom) =>
        (left + (right - left) / 2, bottom - Math.Min(PointerInset, Math.Max(0, bottom - top) / 4));

    /// <summary>How far above a CLI window's bottom edge the pointer lands: the CLI's input line, over its status line.</summary>
    internal const int PointerInset = 60;

    /// <summary>The opacity of the ring <paramref name="t"/> of the way (0-1) through a flash of <paramref name="pulses"/>
    /// pulses: each rises and falls as a sine, so the ring starts and ends unseen.</summary>
    internal static byte FlashAlpha(double t, int pulses) =>
        (byte)Math.Round(255 * Math.Abs(Math.Sin(Math.PI * pulses * Math.Clamp(t, 0, 1))));

    /// <summary>How many times the ring pulses in one flash.</summary>
    internal const int FlashPulses = 2;

    /// <summary>The ring's colour (COLORREF, 0x00BBGGRR): the dashboard's cyan accent.</summary>
    private const int FlashColour = 0x00FFBE00;

    private static Rect? VisibleFrame(IntPtr hwnd)
    {
        if (DwmGetWindowAttribute(hwnd, 9 /* DWMWA_EXTENDED_FRAME_BOUNDS */, out var frame, Marshal.SizeOf<Rect>()) == 0) return frame;
        return GetWindowRect(hwnd, out var outer) ? outer : null;
    }

    private static readonly Lazy<bool> FlashClass = new(RegisterFlashClass);
    private const string FlashClassName = "MindAttic.Orchestrator.CliFlash";

    /// <summary>The ring's window class: a plain popup filled with <see cref="FlashColour"/>, every message left to Windows.</summary>
    private static unsafe bool RegisterFlashClass()
    {
        var user32 = GetModuleHandleW("user32.dll");
        fixed (char* name = FlashClassName)
        {
            var cls = new WndClassEx
            {
                Size = Marshal.SizeOf<WndClassEx>(),
                WndProc = GetProcAddress(user32, "DefWindowProcW"),
                Instance = GetModuleHandleW(null),
                Background = CreateSolidBrush(FlashColour),
                ClassName = (IntPtr)name,
            };
            return RegisterClassExW(ref cls) != 0 || Marshal.GetLastPInvokeError() == 1410 /* ERROR_CLASS_ALREADY_EXISTS */;
        }
    }

    /// <summary>Pulses a <paramref name="thickness"/>-pixel ring just inside <paramref name="frame"/> for <paramref name="ms"/>: a
    /// layered, transparent, topmost tool window that never activates, cut to the ring by its region, faded by its alpha, and
    /// pumped here until it's destroyed.</summary>
    private static void Flash(Rect frame, int ms, int thickness)
    {
        if (!FlashClass.Value) return;
        var width = frame.Right - frame.Left;
        var height = frame.Bottom - frame.Top;
        if (width <= thickness * 2 || height <= thickness * 2) return;
        const int exStyle = 0x00080000 /* WS_EX_LAYERED */ | 0x00000020 /* WS_EX_TRANSPARENT */ | 0x00000008 /* WS_EX_TOPMOST */
            | 0x00000080 /* WS_EX_TOOLWINDOW */ | 0x08000000 /* WS_EX_NOACTIVATE */;
        var ring = CreateWindowExW(exStyle, FlashClassName, "", unchecked((int)0x80000000) /* WS_POPUP */, frame.Left, frame.Top, width, height,
            IntPtr.Zero, IntPtr.Zero, GetModuleHandleW(null), IntPtr.Zero);
        if (ring == IntPtr.Zero) return;
        try
        {
            var outer = CreateRectRgn(0, 0, width, height);
            var inner = CreateRectRgn(thickness, thickness, width - thickness, height - thickness);
            CombineRgn(outer, outer, inner, 4 /* RGN_DIFF */);
            DeleteObject(inner);
            SetWindowRgn(ring, outer, false); // the window owns the region from here
            SetLayeredWindowAttributes(ring, 0, 0, 2 /* LWA_ALPHA */);
            ShowWindow(ring, 4 /* SW_SHOWNOACTIVATE */);
            var started = Environment.TickCount64;
            while (Environment.TickCount64 - started is var elapsed && elapsed < ms)
            {
                SetLayeredWindowAttributes(ring, 0, FlashAlpha(elapsed / (double)ms, FlashPulses), 2 /* LWA_ALPHA */);
                while (PeekMessageW(out var msg, IntPtr.Zero, 0, 0, 1 /* PM_REMOVE */))
                {
                    TranslateMessage(ref msg);
                    DispatchMessageW(ref msg);
                }
                Thread.Sleep(15);
            }
        }
        finally
        {
            DestroyWindow(ring);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WndClassEx
    {
        public int Size;
        public int Style;
        public IntPtr WndProc;
        public int ClassExtra;
        public int WindowExtra;
        public IntPtr Instance;
        public IntPtr Icon;
        public IntPtr Cursor;
        public IntPtr Background;
        public IntPtr MenuName;
        public IntPtr ClassName;
        public IntPtr SmallIcon;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Msg
    {
        public IntPtr Hwnd;
        public int Message;
        public IntPtr WParam;
        public IntPtr LParam;
        public int Time;
        public Point Pt;
        public int Private;
    }

    [LibraryImport("user32.dll")]
    private static partial IntPtr SetThreadDpiAwarenessContext(IntPtr context);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetCursorPos(int x, int y);

    [LibraryImport("kernel32.dll", EntryPoint = "GetModuleHandleW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial IntPtr GetModuleHandleW(string? name);

    [LibraryImport("kernel32.dll", StringMarshalling = StringMarshalling.Utf8)]
    private static partial IntPtr GetProcAddress(IntPtr module, string name);

    [LibraryImport("gdi32.dll")]
    private static partial IntPtr CreateSolidBrush(int colour);

    [LibraryImport("user32.dll", SetLastError = true)]
    private static partial ushort RegisterClassExW(ref WndClassEx cls);

    [LibraryImport("user32.dll", SetLastError = true, StringMarshalling = StringMarshalling.Utf16)]
    private static partial IntPtr CreateWindowExW(int exStyle, string className, string title, int style, int x, int y, int width, int height,
        IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DestroyWindow(IntPtr hwnd);

    [LibraryImport("gdi32.dll")]
    private static partial IntPtr CreateRectRgn(int left, int top, int right, int bottom);

    [LibraryImport("gdi32.dll")]
    private static partial int CombineRgn(IntPtr dest, IntPtr a, IntPtr b, int mode);

    [LibraryImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DeleteObject(IntPtr obj);

    [LibraryImport("user32.dll")]
    private static partial int SetWindowRgn(IntPtr hwnd, IntPtr region, [MarshalAs(UnmanagedType.Bool)] bool redraw);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetLayeredWindowAttributes(IntPtr hwnd, int key, byte alpha, int flags);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool PeekMessageW(out Msg msg, IntPtr hwnd, int min, int max, int remove);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool TranslateMessage(ref Msg msg);

    [LibraryImport("user32.dll")]
    private static partial IntPtr DispatchMessageW(ref Msg msg);
}
