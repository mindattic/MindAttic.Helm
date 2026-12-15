using MindAttic.SideBar.Mesh.Transport;
using MindAttic.SideBar.Settings;
using MindAttic.SideBar.Ui.Contract;

namespace MindAttic.SideBar.Ui.Dashboard.Joins;

/// <summary>Add machine: a one-time join code from this node, as <c>orchestrator mesh invite [--found]</c> makes one.</summary>
public sealed record MeshInviteCommand(bool? Found = null)
{
    public const string Name = "cmd.mesh.invite";
}

/// <summary>A waiting join's Approve, as <c>orchestrator mesh approve &lt;key&gt;</c>.</summary>
public sealed record MeshApproveCommand(string Key)
{
    public const string Name = "cmd.mesh.approve";
}

/// <summary>A waiting join's Refuse, as <c>orchestrator mesh approve &lt;key&gt; --refuse</c>.</summary>
public sealed record MeshRefuseCommand(string Key)
{
    public const string Name = "cmd.mesh.refuse";
}

/// <summary>
/// Adding a machine to the mesh from the dashboard (M.ORCH-T4989): invite mints a join code through the existing mesh invite
/// (<see cref="EnrolIssuer.Issuer"/>, <see cref="JoinCodes.Issue"/>, live <c>MeshJoinCodeMinutes</c>, burned after
/// <c>MeshJoinCodeAttempts</c> wrong tries) and hands it back with the one line to paste on the new PC; approve and refuse answer
/// a waiting join through <see cref="EnrolIssuer.Answer"/>, as <c>orchestrator mesh approve</c> does. Nothing joins without an
/// approve. Each one reads <see cref="MeshJoinsModel"/> again so the slice shows it.
/// </summary>
public static class MeshJoinCommands
{
    /// <summary>Where a new PC's setup comes from: setup-node.ps1 on the repo's main.</summary>
    public const string SetupUrl = "https://raw.githubusercontent.com/mindattic/MindAttic.Orchestrator/main/setup-node.ps1";

    /// <summary>Declares and handles invite, approve and refuse on <paramref name="commands"/>.</summary>
    public static void Add(DashboardCommands commands, DashboardModel model, MeshJoinsModel joins)
    {
        commands.Declare<MeshInviteCommand, MeshInviteResult>(MeshInviteCommand.Name, "the Add machine dialog (orchestrator mesh invite)");
        commands.Handle<MeshInviteCommand, MeshInviteResult>(MeshInviteCommand.Name, (p, ct) => Task.Run(() =>
        {
            var answer = Invite(model.Store.LoadSettings(), p.Found == true, DateTimeOffset.UtcNow, Environment.MachineName);
            joins.Tick();
            return answer;
        }, ct));
        commands.Declare<MeshApproveCommand, MeshJoinAnswer>(MeshApproveCommand.Name, "a waiting join's Approve (orchestrator mesh approve)",
            p => string.IsNullOrWhiteSpace(p.Key) ? ["Name the waiting join's key."] : []);
        commands.Handle<MeshApproveCommand, MeshJoinAnswer>(MeshApproveCommand.Name, (p, ct) => Task.Run(() => Answer(model, joins, p.Key, true), ct));
        commands.Declare<MeshRefuseCommand, MeshJoinAnswer>(MeshRefuseCommand.Name, "a waiting join's Refuse (orchestrator mesh approve --refuse)",
            p => string.IsNullOrWhiteSpace(p.Key) ? ["Name the waiting join's key."] : []);
        commands.Handle<MeshRefuseCommand, MeshJoinAnswer>(MeshRefuseCommand.Name, (p, ct) => Task.Run(() => Answer(model, joins, p.Key, false), ct));
    }

    /// <summary>A join code from this node (<paramref name="machine"/>) under <paramref name="settings"/>, with the new PC's lines;
    /// not ok, with why, when this node can't issue. <paramref name="found"/> founds a mesh here when it holds no issuer or root.</summary>
    public static MeshInviteResult Invite(OrchestratorSettings settings, bool found, DateTimeOffset now, string machine)
    {
        if (EnrolIssuer.Issuer(found, now, out var problem) is not { } issuer) return new(false, problem ?? "This machine can't issue join codes.", "", null, machine, "", "");
        var message = "";
        // M.ORCH-T4557: the founding machine is a node of its mesh too, as orchestrator mesh invite --found makes it.
        using (issuer)
            if (found && EnrolIssuer.BecomeNode(issuer, TimeSpan.FromDays(settings.MeshNodeCertDays), now) is { } became)
                message = became + " Restart the Gateway for it to link up as this node. ";
        var code = new JoinCodes(JoinCodes.DefaultFile).Issue(now, TimeSpan.FromMinutes(settings.MeshJoinCodeMinutes), settings.MeshJoinCodeAttempts);
        return new(true, message + $"Good for one machine until {code.Expires.ToLocalTime():HH:mm}; approve it here once it asks.",
            code.Text, code.Expires.UtcDateTime.ToString("o"), machine, JoinLine(code.Text, machine), SetupLine(code.Text, machine));
    }

    /// <summary>What the new PC runs to join through <paramref name="machine"/> with <paramref name="code"/>.</summary>
    public static string JoinLine(string code, string machine) => $"orchestrator mesh join {code} --via {machine}";

    /// <summary>The one line pasted into PowerShell on the new PC (M.ORCH-T5017): setup-node.ps1 run with <c>-JoinCode</c> and
    /// <c>-Via</c>, so its last step joins by the installed CLI's full path; a fresh PC's session has no orchestrator on PATH yet,
    /// so a trailing <c>orchestrator mesh join</c> would not be found. <c>irm | iex</c> takes no options, so the script runs as a
    /// script block.</summary>
    public static string SetupLine(string code, string machine) =>
        $"& ([scriptblock]::Create((irm {SetupUrl}))) -JoinCode {Quote(code)} -Via {Quote(machine)}";

    /// <summary><paramref name="value"/> as a single-quoted PowerShell string.</summary>
    private static string Quote(string value) => "'" + value.Replace("'", "''") + "'";

    /// <summary>Approves or refuses the waiting join <paramref name="key"/> as <c>orchestrator mesh approve</c> does, then reads the
    /// waiting joins again.</summary>
    public static MeshJoinAnswer Answer(DashboardModel model, MeshJoinsModel joins, string key, bool approve)
    {
        var (exit, line) = EnrolIssuer.Answer(new Enrolment(Enrolment.DefaultFile), key.Trim(), approve,
            TimeSpan.FromDays(model.Store.LoadSettings().MeshNodeCertDays), DateTimeOffset.UtcNow);
        joins.Tick();
        return new(exit == 0, line);
    }
}
