using MindAttic.SideBar.Mesh;
using MindAttic.SideBar.Sessions;
using MindAttic.SideBar.Settings;
using NUnit.Framework;

namespace MindAttic.SideBar.Tests;

/// <summary>The split flow's parts (M.ORCH-T5330..T5333): the split and forward marks <c>orchestrator split</c> writes, and the
/// prompt queue move behind <c>orchestrator clis queue move</c>.</summary>
public sealed class SplitFlowTests
{
    private string dir = "";
    private Func<OrchestratorDb> db = null!;

    [SetUp]
    public void SetUp()
    {
        dir = Path.Combine(Path.GetTempPath(), "splitflow-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        db = CliMarks.Db;
        CliMarks.Db = () => new OrchestratorDb(OrchestratorDb.StatePath(dir));
        CliMarks.Db().Open().Dispose();
    }

    [TearDown]
    public void TearDown()
    {
        CliMarks.Db = db;
        try { Directory.Delete(dir, recursive: true); } catch (IOException) { }
    }

    // ---- CliMarks split and forward ----

    [Test]
    public void AddSplit_keeps_each_repo_and_a_repo_split_again_points_at_the_newer_session()
    {
        Assert.That(CliMarks.Splits(dir, 7), Is.Empty);

        Assert.That(CliMarks.AddSplit(dir, 7, "MindAttic.Tickets", "s-1"), Is.True);
        Assert.That(CliMarks.AddSplit(dir, 7, " UnitySolarSystem ", " s-2 "), Is.True);
        Assert.That(CliMarks.AddSplit(dir, 7, "mindattic.tickets", "s-3"), Is.True);

        var splits = CliMarks.Splits(dir, 7);
        Assert.That(splits, Has.Count.EqualTo(2));
        Assert.That(splits["MindAttic.Tickets"], Is.EqualTo("s-3"), "repo names compare without case");
        Assert.That(splits["UnitySolarSystem"], Is.EqualTo("s-2"), "trimmed");
        Assert.That(CliMarks.Splits(dir, 8), Is.Empty, "another CLI's marks are its own");
    }

    [Test]
    public void AddSplit_refuses_a_missing_pid_repo_or_session()
    {
        Assert.That(CliMarks.AddSplit(dir, 0, "r", "s"), Is.False);
        Assert.That(CliMarks.AddSplit(dir, 7, " ", "s"), Is.False);
        Assert.That(CliMarks.AddSplit(dir, 7, "r", ""), Is.False);
        Assert.That(CliMarks.Splits(dir, 7), Is.Empty);
    }

    [Test]
    public void AddSplit_rewrites_a_file_that_holds_the_mark_and_drops_its_cleared_one()
    {
        // A plain mark file beside its .cleared is the newer word and wins (M.ORCH-T1978), so the file's repo is kept.
        File.WriteAllText(Path.Combine(dir, "split-7"), """{"Old":"s-0"}""");
        File.WriteAllText(Path.Combine(dir, "split-7.cleared"), "");
        var both = new Dictionary<string, string> { ["Old"] = "s-0", ["New"] = "s-1" };
        Assert.That(CliMarks.Splits(dir, 7), Is.EqualTo(new Dictionary<string, string> { ["Old"] = "s-0" }), "the plain file beats its .cleared");

        Assert.That(CliMarks.AddSplit(dir, 7, "New", "s-1"), Is.True);

        Assert.That(File.Exists(Path.Combine(dir, "split-7.cleared")), Is.False);
        Assert.That(CliMarks.ParseSplits(File.ReadAllText(Path.Combine(dir, "split-7"))), Is.EqualTo(both));
        Assert.That(CliMarks.Splits(dir, 7), Is.EqualTo(both));
    }

    [Test]
    public void A_cleared_file_overrides_a_split_row_and_the_next_add_starts_over()
    {
        CliMarks.AddSplit(dir, 7, "A", "s-1");
        File.WriteAllText(Path.Combine(dir, "split-7.cleared"), "");

        Assert.That(CliMarks.Splits(dir, 7), Is.Empty);

        CliMarks.AddSplit(dir, 7, "B", "s-2");
        Assert.That(CliMarks.Splits(dir, 7), Is.EqualTo(new Dictionary<string, string> { ["B"] = "s-2" }), "the cleared repo doesn't come back");
    }

    [Test]
    public void ParseSplits_takes_pairs_and_ignores_junk()
    {
        Assert.That(CliMarks.ParseSplits(null), Is.Empty);
        Assert.That(CliMarks.ParseSplits("  "), Is.Empty);
        Assert.That(CliMarks.ParseSplits("not json"), Is.Empty);
        Assert.That(CliMarks.ParseSplits("""{"A":" s ","":"x","B":""}"""), Is.EqualTo(new Dictionary<string, string> { ["A"] = "s" }));
    }

    [Test]
    public void AddForwards_maps_each_agent_to_the_session_and_a_named_again_agent_takes_the_newer_one()
    {
        Assert.That(CliMarks.Forwards(dir, 7), Is.Empty);

        Assert.That(CliMarks.AddForwards(dir, 7, ["agent-a", " agent-b ", " "], "s-1"), Is.True);
        Assert.That(CliMarks.AddForwards(dir, 7, ["agent-a", "agent-c"], "s-2"), Is.True);

        var forwards = CliMarks.Forwards(dir, 7);
        Assert.That(forwards, Is.EqualTo(new Dictionary<string, string> { ["agent-a"] = "s-2", ["agent-b"] = "s-1", ["agent-c"] = "s-2" }));
        Assert.That(CliMarks.Splits(dir, 7), Is.Empty, "forward and split marks are separate kinds");
    }

    [Test]
    public void AddForwards_refuses_no_agents_no_session_or_no_pid()
    {
        Assert.That(CliMarks.AddForwards(dir, 7, [], "s"), Is.False);
        Assert.That(CliMarks.AddForwards(dir, 7, [" "], "s"), Is.False);
        Assert.That(CliMarks.AddForwards(dir, 7, ["a"], " "), Is.False);
        Assert.That(CliMarks.AddForwards(dir, 0, ["a"], "s"), Is.False);
        Assert.That(CliMarks.Forwards(dir, 7), Is.Empty);
    }

    [Test]
    public void A_cleared_file_overrides_a_forward_row_and_adding_again_drops_it()
    {
        CliMarks.AddForwards(dir, 7, ["a"], "s-1");
        File.WriteAllText(Path.Combine(dir, "forward-7.cleared"), "");
        Assert.That(CliMarks.Forwards(dir, 7), Is.Empty);

        CliMarks.AddForwards(dir, 7, ["b"], "s-2");

        Assert.That(File.Exists(Path.Combine(dir, "forward-7.cleared")), Is.False);
        Assert.That(CliMarks.Forwards(dir, 7), Is.EqualTo(new Dictionary<string, string> { ["b"] = "s-2" }));
    }

    // ---- orchestrator clis queue move (PromptQueue.Transfer) ----

    private static string[] Texts(MeshUiReplica replica, string session) => [.. PromptQueue.Items(replica, session).Select(p => p.Text)];

    private static (MeshUiReplica Replica, QueuedPrompt Tickets, QueuedPrompt Other, QueuedPrompt Tickets2) Queue()
    {
        var replica = new MeshUiReplica(null);
        var a = PromptQueue.Add(replica, "from", "fix MindAttic.Tickets search", "rig");
        var b = PromptQueue.Add(replica, "from", "tidy UnitySolarSystem", "rig");
        var c = PromptQueue.Add(replica, "from", "then MindAttic.Tickets export", "rig");
        return (replica, a, b, c);
    }

    [Test]
    public void Move_with_no_filter_sends_every_queued_item_to_the_end_of_the_target_in_order()
    {
        var (replica, _, _, _) = Queue();
        PromptQueue.Add(replica, "to", "already there", "rig");

        var outcome = PromptQueueCli.Transfer(replica, "from", "to", [], null);

        Assert.That(outcome.Exit, Is.Zero);
        Assert.That(Texts(replica, "to"), Is.EqualTo(new[] { "already there", "fix MindAttic.Tickets search", "tidy UnitySolarSystem", "then MindAttic.Tickets export" }));
        Assert.That(PromptQueue.Items(replica, "from"), Is.Empty);
        Assert.That(outcome.Items, Has.Count.EqualTo(3));
        Assert.That(outcome.Written.Count(), Is.EqualTo(6), "three tombstones and three new rows");
    }

    [Test]
    public void Move_with_repo_takes_only_the_items_naming_it_as_a_word_of_its_own()
    {
        var (replica, _, _, _) = Queue();
        PromptQueue.Add(replica, "from", "see MindAttic.Tickets.Desktop", "rig");
        PromptQueue.Add(replica, "from", "see Old.MindAttic.Tickets", "rig");

        var outcome = PromptQueueCli.Transfer(replica, "from", "to", [], "mindattic.tickets");

        Assert.That(outcome.Exit, Is.Zero);
        Assert.That(Texts(replica, "to"), Is.EqualTo(new[] { "fix MindAttic.Tickets search", "then MindAttic.Tickets export" }));
        Assert.That(Texts(replica, "from"), Is.EqualTo(new[] { "tidy UnitySolarSystem", "see MindAttic.Tickets.Desktop", "see Old.MindAttic.Tickets" }));
    }

    [Test]
    public void Move_with_ids_takes_those_items_by_id_or_unique_start_and_keeps_their_order()
    {
        var (replica, a, b, c) = Queue();

        var outcome = PromptQueueCli.Transfer(replica, "from", "to", [c.Id, b.Id[..8]], null);

        Assert.That(outcome.Exit, Is.Zero);
        Assert.That(Texts(replica, "from"), Is.EqualTo(new[] { a.Text }));
        Assert.That(Texts(replica, "to"), Is.EqualTo(new[] { b.Text, c.Text }), "queue order, not the order the ids were named in");
    }

    [Test]
    public void Move_with_ids_and_repo_refuses_an_item_that_doesnt_name_the_repo_and_moves_nothing()
    {
        var (replica, a, b, _) = Queue();

        var outcome = PromptQueueCli.Transfer(replica, "from", "to", [a.Id, b.Id], "MindAttic.Tickets");

        Assert.That(outcome.Exit, Is.EqualTo(4));
        Assert.That(outcome.Message, Does.Contain(b.Id).And.Contain("doesn't name MindAttic.Tickets"));
        Assert.That(PromptQueue.Items(replica, "to"), Is.Empty);
        Assert.That(PromptQueue.Items(replica, "from"), Has.Count.EqualTo(3));
    }

    [Test]
    public void Move_refuses_an_unknown_id_a_sending_item_and_the_same_session()
    {
        var (replica, a, _, _) = Queue();
        replica.Edit(MeshUiKeys.QueueItem("from", a.Id), PromptQueue.ToJson(a with { State = PromptQueue.Sending }));

        Assert.That(PromptQueueCli.Transfer(replica, "from", "to", ["zzzz-nope"], null).Exit, Is.EqualTo(4));
        var sending = PromptQueueCli.Transfer(replica, "from", "to", [a.Id], null);
        Assert.That(sending.Exit, Is.EqualTo(4));
        Assert.That(sending.Message, Does.Contain("already being sent"));
        Assert.That(PromptQueueCli.Transfer(replica, "from", "from", [], null).Exit, Is.EqualTo(4));

        var rest = PromptQueueCli.Transfer(replica, "from", "to", [], null);
        Assert.That(rest.Exit, Is.Zero);
        Assert.That(Texts(replica, "to"), Has.Length.EqualTo(2), "the item being sent stays");
        Assert.That(PromptQueue.Items(replica, "from").Select(i => i.Id), Is.EqualTo(new[] { a.Id }));
    }

    [Test]
    public void Move_with_nothing_to_move_is_not_an_error()
    {
        var (replica, _, _, _) = Queue();

        var outcome = PromptQueueCli.Transfer(replica, "from", "to", [], "NoSuchRepo");

        Assert.That(outcome.Exit, Is.Zero);
        Assert.That(outcome.Message, Does.Contain("nothing moved"));
        Assert.That(PromptQueue.Items(replica, "from"), Has.Count.EqualTo(3));
    }

    [Test]
    public void Move_gives_an_item_a_new_id_when_the_target_already_has_that_id()
    {
        var (replica, a, _, _) = Queue();
        replica.Edit(MeshUiKeys.QueueItem("to", a.Id), PromptQueue.ToJson(a with { Text = "an earlier visit" }));

        var outcome = PromptQueueCli.Transfer(replica, "from", "to", [a.Id], null);

        Assert.That(outcome.Exit, Is.Zero);
        Assert.That(outcome.Items![0].Id, Is.Not.EqualTo(a.Id));
        Assert.That(Texts(replica, "to"), Is.EquivalentTo(new[] { "an earlier visit", a.Text }));
    }
}
