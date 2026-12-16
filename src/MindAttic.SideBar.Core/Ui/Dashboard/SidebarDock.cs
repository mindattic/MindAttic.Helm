using System.Runtime.InteropServices;

namespace MindAttic.SideBar.Ui.Dashboard;

/// <summary>Pins or unpins the sidebar (M.ORCH-T5246): window <paramref name="Handle"/> (its HWND, decimal) as an app bar
/// <paramref name="Width"/> device-independent pixels wide on its screen's <paramref name="Side"/> edge ("left", the default, or
/// "right", M.ORCH-T5301), or no longer one; null when done, else why not.</summary>
public sealed record DockSidebarCommand(string Handle, bool Pinned, int Width, string? Side = null)
{
    public const string CommandName = "cmd.sidebar.dock";
}

/// <summary>
/// The pinned sidebar (M.ORCH-T5246) is a Windows app bar on its screen's left edge: Windows takes its strip out of that screen's
/// work area, so maximized windows, Snap and every arrangement SideBar makes (<see cref="CliWindows"/> reads the work area) start at
/// its right edge, and nothing goes under it. Unpinned, the strip is given back. Done on a per-monitor DPI aware thread, since
/// UiHost isn't DPI aware and the bar's rectangle is in physical pixels.
/// </summary>
public static partial class SidebarDock
{
    private const uint AbmNew = 0, AbmRemove = 1, AbmQueryPos = 2, AbmSetPos = 3;
    private const uint AbeLeft = 0, AbeRight = 2;
    /// <summary>The message Windows sends the bar about the shell's changes; the sidebar's window ignores it.</summary>
    private const uint CallbackMessage = 0x8000 /* WM_APP */ + 0x246;

    private static readonly Lock Gate = new();
    private static IntPtr docked;
    private static bool dockedRight;

    internal static void Add(DashboardCommands commands)
    {
        commands.Declare<DockSidebarCommand, string?>(DockSidebarCommand.CommandName, "Pin or unpin the sidebar as a left-edge app bar (M.ORCH-T5246)",
            p => ParseHandle(p.Handle) is null ? ["The sidebar's window handle is needed."] : []);
        commands.Handle<DockSidebarCommand, string?>(DockSidebarCommand.CommandName, (p, _) => Task.FromResult(Dock(p)));
    }

    internal static IntPtr? ParseHandle(string? handle) =>
        ulong.TryParse(handle, out var value) && value != 0 ? (IntPtr)(long)value : null;

    /// <summary>The bar's strip on a screen whose work area is <paramref name="work"/>: its left <paramref name="width"/> physical
    /// pixels, full height, never wider than the screen.</summary>
    internal static (int Left, int Top, int Right, int Bottom) Strip((int Left, int Top, int Right, int Bottom) work, int width) =>
        (work.Left, work.Top, work.Left + Math.Clamp(width, 1, Math.Max(1, work.Right - work.Left)), work.Bottom);

    private static string? Dock(DockSidebarCommand p)
    {
        if (!OperatingSystem.IsWindows()) return "Pinning needs Windows.";
        if (ParseHandle(p.Handle) is not { } hwnd || !IsWindow(hwnd)) return "The sidebar's window isn't there.";
        string? result = null;
        var thread = new Thread(() =>
        {
            SetThreadDpiAwarenessContext((IntPtr)(-4) /* DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 */);
            lock (Gate) result = p.Pinned ? Pin(hwnd, p.Width, IsRight(p.Side)) : Unpin(hwnd);
        }) { IsBackground = true, Name = "Sidebar dock" };
        thread.Start();
        thread.Join();
        OrchestratorLog.For("Dashboard").Information("Sidebar {What:l}: {Result:l}", p.Pinned ? "pin" : "unpin", result ?? "done");
        return result;
    }

    /// <summary>Whether <paramref name="side"/> names the right edge (M.ORCH-T5301); anything else is the left.</summary>
    internal static bool IsRight(string? side) => string.Equals(side, "right", StringComparison.OrdinalIgnoreCase);

    /// <summary>The bar's strip on the right of a screen whose bounds are <paramref name="work"/> (M.ORCH-T5301): its right
    /// <paramref name="width"/> physical pixels, full height, never wider than the screen.</summary>
    internal static (int Left, int Top, int Right, int Bottom) RightStrip((int Left, int Top, int Right, int Bottom) work, int width) =>
        (work.Right - Math.Clamp(width, 1, Math.Max(1, work.Right - work.Left)), work.Top, work.Right, work.Bottom);

    private static string? Pin(IntPtr hwnd, int width, bool right)
    {
        // Moved to the other edge: the old bar goes first, so Windows gives its strip back before taking the new one.
        if (docked == hwnd && dockedRight != right) Unpin(hwnd);
        if (docked != IntPtr.Zero && docked != hwnd) Unpin(docked);
        var data = Data(hwnd);
        if (docked != hwnd)
        {
            if (SHAppBarMessage(AbmNew, ref data) == 0) return "Windows refused the app bar.";
            docked = hwnd;
        }
        var monitor = MonitorFromWindow(hwnd, 2 /* nearest */);
        var info = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        if (!GetMonitorInfoW(monitor, ref info)) return "The sidebar's screen couldn't be read.";
        var pixels = (int)Math.Round(Math.Max(1, width) * GetDpiForWindow(hwnd) / 96.0);
        // The whole screen's left edge, not the work area's: the work area already leaves out this bar's own strip once it's set.
        var screen = (info.Monitor.Left, info.Monitor.Top, info.Monitor.Right, info.Monitor.Bottom);
        var strip = right ? RightStrip(screen, pixels) : Strip(screen, pixels);
        dockedRight = right;
        data.Edge = right ? AbeRight : AbeLeft;
        data.Rect = new Rect { Left = strip.Left, Top = strip.Top, Right = strip.Right, Bottom = strip.Bottom };
        SHAppBarMessage(AbmQueryPos, ref data);
        // Windows may move the edge it shares with the work area; the bar keeps its own width from the screen's edge.
        if (right) data.Rect.Left = data.Rect.Right - (strip.Right - strip.Left);
        else data.Rect.Right = data.Rect.Left + (strip.Right - strip.Left);
        SHAppBarMessage(AbmSetPos, ref data);
        MoveWindow(hwnd, data.Rect.Left, data.Rect.Top, data.Rect.Right - data.Rect.Left, data.Rect.Bottom - data.Rect.Top, true);
        // M.ORCH-T5259: the window's rectangle takes in Windows' invisible resize border (on the left, right and bottom, none on
        // top), so the part you see sat that far inside the strip, with gaps at three edges. Grow the window by that border so
        // what you see fills the strip exactly.
        if (GetWindowRect(hwnd, out var outer)
            && DwmGetWindowAttribute(hwnd, DwmwaExtendedFrameBounds, out var seen, Marshal.SizeOf<Rect>()) == 0)
        {
            var grown = Grow((outer.Left, outer.Top, outer.Right, outer.Bottom), (seen.Left, seen.Top, seen.Right, seen.Bottom),
                (data.Rect.Left, data.Rect.Top, data.Rect.Right, data.Rect.Bottom));
            MoveWindow(hwnd, grown.Left, grown.Top, grown.Right - grown.Left, grown.Bottom - grown.Top, true);
        }
        return null;
    }

    /// <summary>The window rectangle whose visible part (the window's <paramref name="outer"/> rectangle less the invisible border
    /// that <paramref name="seen"/>, its visible frame, shows) is exactly <paramref name="target"/> (M.ORCH-T5259).</summary>
    internal static (int Left, int Top, int Right, int Bottom) Grow(
        (int Left, int Top, int Right, int Bottom) outer, (int Left, int Top, int Right, int Bottom) seen,
        (int Left, int Top, int Right, int Bottom) target) =>
        (target.Left - Math.Max(0, seen.Left - outer.Left), target.Top - Math.Max(0, seen.Top - outer.Top),
         target.Right + Math.Max(0, outer.Right - seen.Right), target.Bottom + Math.Max(0, outer.Bottom - seen.Bottom));

    private const int DwmwaExtendedFrameBounds = 9;

    private static string? Unpin(IntPtr hwnd)
    {
        if (docked == IntPtr.Zero) return null;
        var data = Data(docked);
        SHAppBarMessage(AbmRemove, ref data);
        docked = IntPtr.Zero;
        return null;
    }

    private static AppBarData Data(IntPtr hwnd) =>
        new() { Size = Marshal.SizeOf<AppBarData>(), Window = hwnd, CallbackMessage = CallbackMessage };

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct AppBarData
    {
        public int Size;
        public IntPtr Window;
        public uint CallbackMessage;
        public uint Edge;
        public Rect Rect;
        public IntPtr Param;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo { public int Size; public Rect Monitor, Work; public uint Flags; }

    [DllImport("shell32.dll")]
    private static extern UIntPtr SHAppBarMessage(uint message, ref AppBarData data);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool IsWindow(IntPtr window);

    [LibraryImport("user32.dll")]
    private static partial uint GetDpiForWindow(IntPtr window);

    [LibraryImport("user32.dll")]
    private static partial IntPtr MonitorFromWindow(IntPtr window, uint flags);

    [LibraryImport("user32.dll", EntryPoint = "GetMonitorInfoW")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GetMonitorInfoW(IntPtr monitor, ref MonitorInfo info);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool MoveWindow(IntPtr window, int x, int y, int width, int height, [MarshalAs(UnmanagedType.Bool)] bool repaint);

    [LibraryImport("user32.dll")]
    private static partial IntPtr SetThreadDpiAwarenessContext(IntPtr context);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GetWindowRect(IntPtr window, out Rect rect);

    [LibraryImport("dwmapi.dll")]
    private static partial int DwmGetWindowAttribute(IntPtr window, int attribute, out Rect value, int size);
}
