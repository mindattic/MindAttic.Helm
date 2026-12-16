using MindAttic.SideBar.Sessions;
using MindAttic.SideBar.Settings;
using NUnit.Framework;

namespace MindAttic.SideBar.Tests;

/// <summary>M.ORCH-T5355: a claude.exe running an auth subcommand is a stale login process, left out of the busy gate and never killed.</summary>
public sealed class BusyClisAuthCommandTests
{
    private static readonly DateTime Now = new(2026, 12, 16, 22, 0, 0, DateTimeKind.Utc);
    private static readonly AccountDirs Accounts = new(root: @"C:\nowhere\.claude-accounts", claudeDir: @"C:\nowhere\.claude");

    [TestCase(@"C:\Users\x\claude.exe auth login")]
    [TestCase(@"""C:\Program Files\Claude\claude.exe"" auth logout")]
    [TestCase(@"claude.exe auth status --json")]
    [TestCase(@"  claude.exe AUTH")]
    public void An_auth_subcommand_is_recognised(string commandLine) => Assert.That(BusyClis.IsAuthCommand(commandLine), Is.True);

    [TestCase(@"claude.exe")]
    [TestCase(@"claude.exe --resume abc")]
    [TestCase(@"claude.exe daemon run")]
    [TestCase(@"claude.exe authorize")]
    [TestCase(@"claude.exe -p auth")]
    [TestCase(@"""C:\Users\auth\claude.exe""")]
    [TestCase(null)]
    public void Anything_else_or_an_unreadable_command_line_is_not(string? commandLine) => Assert.That(BusyClis.IsAuthCommand(commandLine), Is.False);

    [Test]
    public void A_stale_auth_process_is_left_out_and_does_not_block()
    {
        var procs = new[] { new BusyClis.Proc(1, Now.AddHours(-1), null, AuthCommand: true) };
        var report = BusyClis.Judge(procs, [], [], [], null, Accounts, [], Now);
        Assert.That(report.AllIdle, Is.True);
        Assert.That(report.Blocking, Is.Empty);
        var cli = report.Clis.Single();
        Assert.That(cli.Activity, Is.EqualTo(CliActivity.AuthCommand));
        Assert.That(cli.Why.Single(), Does.Contain("stale login process"));
    }

    [Test]
    public void An_auth_process_beside_a_working_cli_leaves_only_the_working_one_blocking()
    {
        var state = new BusyClis.State("a", 2, Now.AddMinutes(-1), "busy", Now.AddMinutes(-1), null, @"D:\Projects\Repo", null);
        var procs = new[] { new BusyClis.Proc(1, Now.AddHours(-1), null, AuthCommand: true), new BusyClis.Proc(2, Now.AddHours(-1), null) };
        var report = BusyClis.Judge(procs, [state], [], [], null, Accounts, [], Now);
        Assert.That(report.Blocking.Select(c => c.Pid), Is.EqualTo(new int?[] { 2 }));
    }
}
