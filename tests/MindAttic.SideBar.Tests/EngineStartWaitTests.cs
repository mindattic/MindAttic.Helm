using MindAttic.SideBar.Engine;
using NUnit.Framework;

namespace MindAttic.SideBar.Tests;

/// <summary>M.ORCH-T5346: a start whose wait ended is told apart from a daemon that isn't there, so <c>orchestrator start --peer</c> exits 124.</summary>
public sealed class EngineStartWaitTests
{
    [Test]
    public void The_wait_ended_prefix_is_not_the_message_of_a_daemon_that_is_down()
    {
        Assert.That(EngineDirect.StartWaitEnded, Is.Not.Empty);
        const string down = "the daemon (MindAttic.Orchestrator.Daemon.exe) didn't start it: start the daemon and try again (x)";
        Assert.That(down.StartsWith(EngineDirect.StartWaitEnded, StringComparison.Ordinal), Is.False);
        var ended = $"{EngineDirect.StartWaitEnded} 30 seconds without an answer";
        Assert.That(ended.StartsWith(EngineDirect.StartWaitEnded, StringComparison.Ordinal), Is.True);
    }
}
