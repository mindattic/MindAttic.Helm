using MindAttic.Helm.Settings;
using MindAttic.Helm.Ui.Dashboard.Chats;
using NUnit.Framework;

namespace MindAttic.Helm.Tests;

/// <summary>ChatSweep (M.ORCH-T5146): an idle open chat over the same Claude session as another open chat is redundant, and is
/// closed once it has been so for the grace period; a live chat, a chat with no session and a lone chat never are.</summary>
[TestFixture]
public sealed class ChatSweepTests
{
    private static readonly DateTime Now = new(2026, 12, 15, 3, 30, 0, DateTimeKind.Utc);

    private static ChatInfo Chat(string id, string? session, string state = "idle", string title = "MindAttic.Helm") =>
        new(id, "amy@example.com", @"D:\Projects\MindAttic\MindAttic.Helm", title, state, session, null, null);

    private static readonly Dictionary<string, string> NoActivity = [];

    [Test]
    public void TwoIdleChatsOverOneSession_KeepTheOneListedLast()
    {
        var redundant = ChatSweep.Redundant([Chat("old", "s1"), Chat("new", "s1")], NoActivity);

        Assert.That(redundant.Keys, Is.EquivalentTo(new[] { "old" }));
        Assert.That(redundant["old"], Does.Contain("new").And.Contain("s1"));
    }

    [Test]
    public void TheTwinActiveLast_IsKept()
    {
        var activity = new Dictionary<string, string> { ["old"] = "2026-12-15T03:21:21.430Z", ["new"] = "2026-12-15T00:23:54.865Z" };

        var redundant = ChatSweep.Redundant([Chat("old", "s1"), Chat("new", "s1")], activity);

        Assert.That(redundant.Keys, Is.EquivalentTo(new[] { "new" }));
    }

    [TestCase("running")]
    [TestCase("waiting")]
    public void ALiveTwin_IsKeptAndNeverRedundant(string state)
    {
        var redundant = ChatSweep.Redundant([Chat("live", "s1", state), Chat("idle", "s1")], NoActivity);

        Assert.That(redundant.Keys, Is.EquivalentTo(new[] { "idle" }));
    }

    [Test]
    public void TwoLiveTwins_AreBothKept()
    {
        var redundant = ChatSweep.Redundant([Chat("a", "s1", "running"), Chat("b", "s1", "waiting")], NoActivity);

        Assert.That(redundant, Is.Empty);
    }

    [Test]
    public void LoneChats_AndChatsWithNoSession_AreNeverRedundant()
    {
        var redundant = ChatSweep.Redundant([Chat("a", "s1"), Chat("b", "s2"), Chat("c", null), Chat("d", null), Chat("e", " ")], NoActivity);

        Assert.That(redundant, Is.Empty);
    }

    [Test]
    public void ARedundantChat_IsDueOnlyAfterTheGrace()
    {
        var since = new Dictionary<string, DateTime>();
        var redundant = new Dictionary<string, string> { ["old"] = "twin" };
        var grace = TimeSpan.FromMinutes(2);

        Assert.That(ChatSweep.Due(redundant, since, Now, grace), Is.Empty);
        Assert.That(ChatSweep.Due(redundant, since, Now.AddSeconds(119), grace), Is.Empty);
        Assert.That(ChatSweep.Due(redundant, since, Now.AddMinutes(2), grace), Is.EqualTo(new[] { "old" }));
        Assert.That(since, Is.Empty);
    }

    [Test]
    public void AChatNoLongerRedundant_StartsItsGraceAgain()
    {
        var since = new Dictionary<string, DateTime>();
        var grace = TimeSpan.FromMinutes(2);
        ChatSweep.Due(new Dictionary<string, string> { ["old"] = "twin" }, since, Now, grace);

        ChatSweep.Due(new Dictionary<string, string>(), since, Now.AddMinutes(1), grace);
        var due = ChatSweep.Due(new Dictionary<string, string> { ["old"] = "twin" }, since, Now.AddMinutes(2), grace);

        Assert.That(due, Is.Empty);
        Assert.That(since["old"], Is.EqualTo(Now.AddMinutes(2)));
    }

    [Test]
    public void AGraceOfZero_SweepsNothing()
    {
        var since = new Dictionary<string, DateTime>();
        var redundant = new Dictionary<string, string> { ["old"] = "twin" };

        ChatSweep.Due(redundant, since, Now, TimeSpan.Zero);

        Assert.That(ChatSweep.Due(redundant, since, Now.AddDays(1), TimeSpan.Zero), Is.Empty);
    }

    [Test]
    public void ChatsModel_NamesTheStaleTwinAfterTheGrace_FromTheLastList()
    {
        var model = new ChatsModel();
        var grace = TimeSpan.FromMinutes(2);
        model.Listed([Chat("old", "s1"), Chat("new", "s1"), Chat("other", "s2")]);

        Assert.That(model.Stale(Now, grace), Is.Empty);
        var stale = model.Stale(Now.AddMinutes(3), grace);

        Assert.That(stale.Select(s => s.ChatId), Is.EqualTo(new[] { "old" }));
        Assert.That(stale[0].Reason, Does.Contain("same Claude session"));
    }

    [Test]
    public void TheGraceSetting_DefaultsToTwoMinutes()
    {
        Assert.That(new OrchestratorSettings().StaleChatGraceSeconds, Is.EqualTo(120));
        Assert.That(new OrchestratorVaultSettings().StaleChatGraceSeconds, Is.EqualTo(120));
    }
}
