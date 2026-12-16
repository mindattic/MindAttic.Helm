namespace MindAttic.SideBar.Ui.Dashboard;

public static partial class CliWindows
{
    /// <summary>The marker in a CliLite chat's own window title that names its chat, as SideBar's shared chatWindowMarker writes it.</summary>
    internal static string ChatWindowMarker(string chatId) => $"[chat:{chatId}]";

    /// <summary>
    /// A CliLite chat's own SideBar window (M.ORCH-T5351, M.ORCH-T5352): the shown Electron window whose title carries
    /// <see cref="ChatWindowMarker"/> for <paramref name="tabId"/>, which SideBar keeps fixed. None when the renderer hasn't
    /// opened one, or <paramref name="tabId"/> isn't a chat; UiHost never opens it itself.
    /// </summary>
    internal static IntPtr ChatWindow(string tabId)
    {
        if (!OperatingSystem.IsWindows() || string.IsNullOrWhiteSpace(tabId)) return IntPtr.Zero;
        var marker = ChatWindowMarker(tabId);
        var found = IntPtr.Zero;
        EnumWindows((hwnd, _) =>
        {
            if (!IsWindowVisible(hwnd) || ClassOf(hwnd) != "Chrome_WidgetWin_1") return true;
            if (!TitleOf(hwnd).Contains(marker, StringComparison.OrdinalIgnoreCase)) return true;
            found = hwnd;
            return false;
        }, IntPtr.Zero);
        return found;
    }

    /// <summary>Brings chat <paramref name="tabId"/>'s own window <paramref name="hwnd"/> forward and shows where it went; true, since it is open.</summary>
    private static bool FocusChat(DashboardModel model, string tabId, IntPtr hwnd)
    {
        var raised = Forward(hwnd);
        Advertise(model, tabId, hwnd);
        OrchestratorLog.For("Dashboard").Information("Focus CliLite {Tab:l}: {What:l}", tabId,
            raised ? "its own window came forward" : "its own window couldn't be brought forward");
        return true;
    }
}
