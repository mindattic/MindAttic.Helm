using MindAttic.SideBar.Platform.Processes;
using MindAttic.SideBar.Ui.Dashboard;
using MindAttic.SideBar.Ui.Dashboard.Tabs;
using NUnit.Framework;

namespace MindAttic.SideBar.Tests;

/// <summary>CLIs opened by hand (M.ORCH-T5266): Claude Code's per-CLI file read, a reused pid told apart, a CLI SideBar started
/// left alone, the tab id carrying the pid, and the record a hand-opened CLI becomes.</summary>
public sealed class AdoptedClisTests
{
    [Test]
    public void Claude_codes_file_for_a_cli_gives_its_pid_folder_name_and_status()
    {
        var path = Path.Combine(Path.GetTempPath(), $"adopt-{Guid.NewGuid():N}.json");
        try
        {
            File.WriteAllText(path, """
                {"pid":29844,"cwd":"D:\\Projects\\MindAttic\\Mods.BattletechUCU.SeamlessCoop","startedAt":1797358036406,
                 "procStart":"134418316342668248","kind":"interactive","name":"Battle log removal from Seamless coop","status":"busy"}
                """);
            var s = AdoptedClis.Read(path);
            Assert.That(s, Is.Not.Null);
            Assert.That((s!.Pid, s.Name, s.Status, s.Kind), Is.EqualTo((29844, "Battle log removal from Seamless coop", "busy", "interactive")));
            Assert.That(s.Cwd, Is.EqualTo(@"D:\Projects\MindAttic\Mods.BattletechUCU.SeamlessCoop"));
        }
        finally { File.Delete(path); }
    }

    [Test]
    public void A_file_with_no_pid_or_broken_json_is_skipped()
    {
        var path = Path.Combine(Path.GetTempPath(), $"adopt-{Guid.NewGuid():N}.json");
        try
        {
            File.WriteAllText(path, """{"cwd":"D:\\x"}""");
            Assert.That(AdoptedClis.Read(path), Is.Null);
            File.WriteAllText(path, "{not json");
            Assert.That(AdoptedClis.Read(path), Is.Null);
        }
        finally { File.Delete(path); }
    }

    [Test]
    public void A_reused_pid_isnt_the_cli_the_file_names()
    {
        var started = new DateTime(2026, 12, 15, 18, 7, 14, DateTimeKind.Utc);
        var ft = started.ToFileTimeUtc().ToString(System.Globalization.CultureInfo.InvariantCulture);
        Assert.That(AdoptedClis.SameStart(started.AddMilliseconds(400), ft), Is.True);
        Assert.That(AdoptedClis.SameStart(started.AddMinutes(5), ft), Is.False);
        Assert.That(AdoptedClis.SameStart(started, null), Is.True);
    }

    [Test]
    public void A_cli_under_a_termhost_is_sidebars_own()
    {
        var snapshot = new Dictionary<int, ProcessEntry>
        {
            [10] = new(1, "explorer.exe"),
            [20] = new(10, "cmd.exe"),
            [30] = new(20, "claude.exe"),
            [40] = new(1, "MindAttic.Orchestrator.TermHost.exe"),
            [50] = new(40, "powershell.exe"),
            [60] = new(50, "claude.exe"),
        };
        Assert.That(AdoptedClis.UnderOurs(snapshot, 30), Is.False);
        Assert.That(AdoptedClis.UnderOurs(snapshot, 60), Is.True);
    }

    [Test]
    public void The_tab_id_carries_the_pid()
    {
        Assert.That(AdoptedClis.PidOf("adopt-29844"), Is.EqualTo(29844));
        Assert.That(AdoptedClis.PidOf("ce6551ea7941"), Is.Null);
        Assert.That(AdoptedClis.IsAdopted("adopt-1"), Is.True);
        Assert.That(AdoptedClis.IsClaude("claude.exe"), Is.True);
        Assert.That(AdoptedClis.IsClaude("Claude.exe"), Is.True);
        Assert.That(AdoptedClis.IsClaude("claudette.exe"), Is.False);
    }

    [Test]
    public void A_hand_opened_cli_is_a_record_on_its_login_named_for_its_folder_and_titled_for_its_session()
    {
        var started = DateTime.UtcNow;
        var record = AdoptedClis.RecordOf(new AdoptedClis.SessionFile(29844, @"D:\Projects\MindAttic\Mods.BattletechUCU.SeamlessCoop\",
            "Battle log removal from Seamless coop", "busy", "interactive", null, null), "ryan@example.com", @"C:\acc\ryan", started);
        Assert.That(record.Id, Is.EqualTo("adopt-29844"));
        Assert.That(record.HostPid, Is.EqualTo(29844));
        Assert.That(record.Login, Is.EqualTo("ryan@example.com"));
        Assert.That(record.Repo, Is.EqualTo("Mods.BattletechUCU.SeamlessCoop"));
        Assert.That(record.Title, Is.EqualTo("Battle log removal from Seamless coop"));
        Assert.That(record.StartedUtc, Is.EqualTo(started));
    }

    [Test]
    public void Only_terminal_windows_are_searched_for_a_hand_opened_cli()
    {
        Assert.That(MindAttic.SideBar.Ui.Dashboard.CliWindows.IsTerminalClass("CASCADIA_HOSTING_WINDOW_CLASS"), Is.True);
        Assert.That(MindAttic.SideBar.Ui.Dashboard.CliWindows.IsTerminalClass("ConsoleWindowClass"), Is.True);
        Assert.That(MindAttic.SideBar.Ui.Dashboard.CliWindows.IsTerminalClass("Chrome_WidgetWin_1"), Is.False);
    }
}
