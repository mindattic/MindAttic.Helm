using MindAttic.SideBar.Ui.Dashboard;
using MindAttic.SideBar.Ui.Dashboard.Chats;
using NUnit.Framework;

namespace MindAttic.SideBar.Tests;

/// <summary>CliToChat's reuse (M.ORCH-T5151): a terminal turned into a chat brings back the open chat already resuming its Claude
/// session instead of making a second one, closes idle twins, and never closes a running or asking chat.</summary>
[TestFixture]
public sealed class CliToChatReuseTests
{
    /// <summary>A ChatHost in memory: open chats in made order, closed ones kept so they can reopen.</summary>
    private sealed class FakeChatHost
    {
        public readonly List<ChatInfo> Open = [];
        public readonly Dictionary<string, ChatInfo> Closed = [];
        public readonly List<string> ClosedIds = [];
        public int Created;
        public bool RefuseReopen;

        public CliToChat.ChatHostCalls Calls => new(
            _ => Task.FromResult<IReadOnlyList<ChatInfo>>([.. Open]),
            (id, _) =>
            {
                var chat = Open.Single(c => c.ChatId == id);
                Open.Remove(chat);
                Closed[id] = chat;
                ClosedIds.Add(id);
                return Task.CompletedTask;
            },
            (id, _) =>
            {
                if (RefuseReopen) throw new InvalidOperationException("transcript unreadable");
                Open.Add(Closed[id]);
                Closed.Remove(id);
                return Task.CompletedTask;
            });

        public Task<string> OpenAsync(ChatOpenRequest request, CancellationToken ct)
        {
            var id = $"chat-{++Created}";
            Open.Add(Chat(id, request.Resume));
            return Task.FromResult(id);
        }

        /// <summary>One crash fallback and return: the chat's session ran in a terminal, now turns back into a chat.</summary>
        public async Task<string> ConvertAsync(string session)
        {
            var reuse = CliToChat.Plan(await Calls.List(CancellationToken.None), session);
            return await CliToChat.OpenOverAsync(Calls, OpenAsync, new ChatOpenRequest("amy@example.com", Cwd) { Resume = session }, reuse,
                CancellationToken.None);
        }
    }

    private const string Cwd = @"D:\Projects\MindAttic\MindAttic.SideBar";

    private static ChatInfo Chat(string id, string? session, string state = "idle") =>
        new(id, "amy@example.com", Cwd, "MindAttic.SideBar", state, session, null, null);

    [Test]
    public async Task TwoConversionsInARow_LeaveOneOpenChatPerSession()
    {
        var host = new FakeChatHost();

        var first = await host.ConvertAsync("s1");
        var second = await host.ConvertAsync("s1");
        await host.ConvertAsync("s2");

        Assert.That(second, Is.EqualTo(first));
        Assert.That(host.Open.Count(c => c.SdkSessionId == "s1"), Is.EqualTo(1));
        Assert.That(host.Open.Count(c => c.SdkSessionId == "s2"), Is.EqualTo(1));
        Assert.That(host.Created, Is.EqualTo(2));
    }

    [Test]
    public async Task AnOpenChatOverTheSession_IsBroughtBack_NotDoubled()
    {
        var host = new FakeChatHost();
        host.Open.Add(Chat("old", "s1"));

        var chatId = await host.ConvertAsync("s1");

        Assert.That(chatId, Is.EqualTo("old"));
        Assert.That(host.Open.Select(c => c.ChatId), Is.EqualTo(new[] { "old" }));
        Assert.That(host.Created, Is.Zero);
    }

    [Test]
    public async Task IdleTwins_AreClosed_AndTheLastMadeIsKept()
    {
        var host = new FakeChatHost();
        host.Open.AddRange([Chat("ghost1", "s1"), Chat("other", "s2"), Chat("ghost2", "s1")]);

        var chatId = await host.ConvertAsync("s1");

        Assert.That(chatId, Is.EqualTo("ghost2"));
        Assert.That(host.Open.Select(c => c.ChatId), Is.EquivalentTo(new[] { "other", "ghost2" }));
    }

    [Test]
    public async Task AChatThatWontReopen_StaysClosed_AndOnlyThenANewOneOpens()
    {
        var host = new FakeChatHost { RefuseReopen = true };
        host.Open.Add(Chat("unreadable", "s1"));

        var chatId = await host.ConvertAsync("s1");

        Assert.That(chatId, Is.EqualTo("chat-1"));
        Assert.That(host.Open.Select(c => c.ChatId), Is.EqualTo(new[] { "chat-1" }));
    }

    [TestCase("running")]
    [TestCase("waiting")]
    public void ALiveChatOverTheSession_BlocksTheTurn_AndIsNeverClosed(string state)
    {
        var host = new FakeChatHost();
        host.Open.AddRange([Chat("idle", "s1"), Chat("live", "s1", state)]);

        var reuse = CliToChat.Plan(host.Open, "s1");

        Assert.That(reuse.Live?.ChatId, Is.EqualTo("live"));
        Assert.ThrowsAsync<InvalidOperationException>(() =>
            CliToChat.OpenOverAsync(host.Calls, host.OpenAsync, new ChatOpenRequest("amy@example.com", Cwd) { Resume = "s1" }, reuse, CancellationToken.None));
        Assert.That(host.ClosedIds, Is.Empty);
        Assert.That(host.Created, Is.Zero);
    }

    [Test]
    public void ChatsOverOtherSessions_AreLeftAlone()
    {
        var reuse = CliToChat.Plan([Chat("a", "s2"), Chat("b", null)], "s1");

        Assert.That(reuse.Live, Is.Null);
        Assert.That(reuse.Keep, Is.Null);
        Assert.That(reuse.Extra, Is.Empty);
    }
}
