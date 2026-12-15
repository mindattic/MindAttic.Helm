using MindAttic.SideBar.Engine.Contract;
using MindAttic.SideBar.Sessions;

namespace MindAttic.SideBar.Engine;

/// <summary>What the Engine API lists of this machine (M.ORCH-T5043): its logins and the workspace's projects, read from their
/// owners (<see cref="AccountDirs"/>, <see cref="LoginLook"/>, <see cref="ProjectRoster"/>), never kept a copy of.</summary>
public static class EngineCatalog
{
    /// <summary>Every login under <c>.claude-accounts</c>, by email.</summary>
    public static EngineLogins Logins(AccountDirs? dirs = null)
    {
        dirs ??= new AccountDirs();
        var locked = dirs.LockedNow();
        return new([.. dirs.All().Select(a =>
        {
            var look = LoginLook.For(a.Directory, a.Email);
            var plan = a.SignedInPlan;
            return new EngineLogin(a.Email, look.Alias, look.Initials, look.TabColor, plan, PlanKind(plan),
                a.SignedIn && a.BorrowedFrom is null, locked.Contains(a.Email));
        })]);
    }

    /// <summary>The project roster: each repo, its checkout here and whether it is cloned yet.</summary>
    public static EngineProjects Projects() =>
        new([.. ProjectRoster.Load().Select(p => new EngineProject(p.Name, p.Path, p.RepoUrl, !p.NotCloned && Directory.Exists(p.Path)))]);

    /// <summary>A plan as its sign-in names it ("Ultra", "Team · Max") as a kind; none when there's no plan.</summary>
    public static EnginePlanKind PlanKind(string? plan) =>
        string.IsNullOrWhiteSpace(plan) ? EnginePlanKind.None
        : plan.Contains("Ultra", StringComparison.OrdinalIgnoreCase) ? EnginePlanKind.Ultra
        : plan.Contains("Team", StringComparison.OrdinalIgnoreCase) ? EnginePlanKind.Team
        : EnginePlanKind.Other;
}
