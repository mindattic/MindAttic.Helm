using MindAttic.SideBar.Settings;
using MindAttic.SideBar.Term;
using MindAttic.SideBar.Ui.Dashboard;
using MindAttic.SideBar.Ui.Dashboard.Tabs;
using NUnit.Framework;

namespace MindAttic.SideBar.Tests;

/// <summary>A CLI and its tree node end together (M.ORCH-T5255): a closed window closes its CLI, an ended CLI takes its node,
/// and a window SideBar closes itself changes nothing.</summary>
[TestFixture]
public sealed class CliLifetimesTests
{
    private readonly TempDirs temps = new();

    [TearDown]
    public void TearDown() => temps.DeleteAll();

    private DashboardModel NewModel()
    {
        var dir = temps.New();
        var model = new DashboardModel(new ThreadPoolUiScheduler(), new JsonStore(Path.Combine(dir, "store")), new OrchestratorOptions { WorkspaceRoot = dir })
        {
            ReadLoginCards = _ => null,
        };
        model.Tabs.Put("erin@example.com", new TabEntry("t1", TabKind.Terminal, "MindAttic", TabState.Idle, null, ""));
        return model;
    }

    private static readonly TermSessionRecord Live = new() { Id = "t1", HostPid = 4242 };

    [Test]
    public void Closing_a_running_CLIs_window_stops_the_CLI()
    {
        var model = NewModel();
        var stopped = new List<string>();

        var outcome = CliLifetimes.WindowClosed(model, "t1", ours: true, _ => Live, _ => true, id => { stopped.Add(id); return model.Tabs.Close(id); });

        Assert.That(outcome, Is.EqualTo(WindowCloseOutcome.Stopped));
        Assert.That(stopped, Is.EqualTo(new[] { "t1" }));
        Assert.That(model.Tabs.Get("t1"), Is.Null);
    }

    [Test]
    public void A_window_SideBar_closed_itself_leaves_the_CLI_and_its_node()
    {
        var model = NewModel();

        var outcome = CliLifetimes.WindowClosed(model, "t1", ours: false, _ => Live, _ => true, _ => throw new AssertionException("not stopped"));

        Assert.That(outcome, Is.EqualTo(WindowCloseOutcome.SideBarClosedIt));
        Assert.That(model.Tabs.Get("t1"), Is.Not.Null);
    }

    [Test]
    public void A_window_that_closed_because_its_CLI_ended_takes_only_the_node()
    {
        var model = NewModel();

        var outcome = CliLifetimes.WindowClosed(model, "t1", ours: true, _ => null, _ => false, _ => throw new AssertionException("nothing to stop"));

        Assert.That(outcome, Is.EqualTo(WindowCloseOutcome.NodeRemoved));
        Assert.That(model.Tabs.Get("t1"), Is.Null);
    }

    [Test]
    public void A_CLI_whose_host_died_with_its_record_left_is_not_stopped_again()
    {
        var model = NewModel();

        var outcome = CliLifetimes.WindowClosed(model, "t1", ours: true, _ => Live, _ => false, _ => throw new AssertionException("its host is gone"));

        Assert.That(outcome, Is.EqualTo(WindowCloseOutcome.NodeRemoved));
    }

    [Test]
    public void A_CLI_that_wont_stop_keeps_its_node()
    {
        var model = NewModel();

        Assert.That(CliLifetimes.WindowClosed(model, "t1", ours: true, _ => Live, _ => true, _ => false), Is.EqualTo(WindowCloseOutcome.StopFailed));
        Assert.That(model.Tabs.Get("t1"), Is.Not.Null);
    }

    [Test]
    public void An_ended_session_takes_its_node_and_a_live_one_keeps_it()
    {
        var model = NewModel();

        Assert.That(CliLifetimes.Ended(model, "t1", _ => Live), Is.False);
        Assert.That(model.Tabs.Get("t1"), Is.Not.Null);
        Assert.That(CliLifetimes.Ended(model, "t1", _ => null), Is.True);
        Assert.That(model.Tabs.Get("t1"), Is.Null);
    }

    [Test]
    public void Another_machines_or_a_chats_node_is_never_touched()
    {
        var model = NewModel();
        model.Tabs.Put("erin@example.com", new TabEntry("chat", TabKind.Chat, "Chat", TabState.Idle, null, ""));

        Assert.That(CliLifetimes.Ended(model, "chat", _ => null), Is.False);
        Assert.That(CliLifetimes.WindowClosed(model, "chat", ours: true, _ => null, _ => false), Is.EqualTo(WindowCloseOutcome.NoNode));
        Assert.That(model.Tabs.Get("chat"), Is.Not.Null);
    }
}
