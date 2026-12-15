using MindAttic.SideBar.Settings;
using MindAttic.SideBar.Ui.Dashboard;
using NUnit.Framework;

namespace MindAttic.SideBar.Tests;

/// <summary>The engine side of the slide-in switcher (story M.ORCH-T5110): the WPF fallback viewers ("lifeboats") stay off unless
/// asked for (M.ORCH-T5116), a new CLI starts headless unless + Add asks for its window (M.ORCH-T5117), and a terminal's attach
/// waits for a stopped CLI's session record to go so Windows Terminal closes its tab (M.ORCH-T5116).</summary>
[TestFixture]
public sealed class SlideSwitcherDefaultsTests
{
    private readonly TempDirs temps = new();

    [TearDown]
    public void TearDown() => temps.DeleteAll();

    [Test]
    public void The_daemon_opens_no_fallback_viewers_unless_asked()
    {
        var store = new JsonStore(Path.Combine(temps.New(), "store"));
        Assert.That(new Daemon(store).ShowFallbackViewers, Is.False);
        Assert.That(new Daemon(store) { ShowFallbackViewers = true }.ShowFallbackViewers, Is.True);
    }

    [Test]
    public void A_new_cli_starts_headless_unless_its_window_is_asked_for()
    {
        Assert.That(new NewCliCommand("a@b.com", "Repo").OpenWindow, Is.False);
        Assert.That(new NewCliCommand("a@b.com", "Repo") { OpenWindow = true }.OpenWindow, Is.True);
    }

    [Test]
    public async Task Attach_sees_a_session_already_gone_at_once()
    {
        var started = DateTime.UtcNow;
        Assert.That(await global::AttachCommand.SessionGoneAsync("s1", TimeSpan.FromSeconds(5), _ => false), Is.True);
        Assert.That(DateTime.UtcNow - started, Is.LessThan(TimeSpan.FromSeconds(1)));
    }

    [Test]
    public async Task Attach_waits_for_a_session_that_goes_a_moment_later()
    {
        var checks = 0;
        Assert.That(await global::AttachCommand.SessionGoneAsync("s1", TimeSpan.FromSeconds(5), _ => ++checks < 3), Is.True);
        Assert.That(checks, Is.EqualTo(3));
    }

    [Test]
    public async Task Attach_gives_up_on_a_session_still_there_when_the_wait_ends()
    {
        var started = DateTime.UtcNow;
        Assert.That(await global::AttachCommand.SessionGoneAsync("s1", TimeSpan.FromMilliseconds(600), _ => true), Is.False);
        Assert.That(DateTime.UtcNow - started, Is.GreaterThanOrEqualTo(TimeSpan.FromMilliseconds(600)));
    }
}
