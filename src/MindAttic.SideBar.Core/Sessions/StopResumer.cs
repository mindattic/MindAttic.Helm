using MindAttic.SideBar.Budget;
using MindAttic.SideBar.Settings;
using MindAttic.SideBar.Term;

namespace MindAttic.SideBar.Sessions;

/// <summary>
/// Sends <c>/do</c> to each hosted CLI that froze mid-work at its login's stop once that window has reset (M.ORCH-T5033), so work
/// goes on whenever there are tokens, with no one there. Each tick looks at every TermHost session this machine hosts
/// (<see cref="TermSessions.Enumerate()"/>): one whose login is at its weekly or 5-hour cutoff while its badge
/// (<see cref="TermActivity.Read"/>) is busy or paced gets a resume recorded for that window's reset (the weekly one for a weekly
/// stop or an Ultra login, which has no 5-hour window), kept in the store's <see cref="StateName"/> row beside the stop latch so a
/// daemon restart keeps it. Once <see cref="OrchestratorSettings.ResumeAfterStopDelaySeconds"/> past the reset, with its login back
/// under its cutoffs and its badge idle, the record is dropped and saved first, then <c>/do</c> is queued on the session's prompt
/// queue, whose delivery types it once and never twice. A CLI busy or asking by then has gone on (or needs you): its record is
/// dropped untouched; so is one whose session is gone, whose queue already holds a prompt, or that is
/// <see cref="OrchestratorSettings.LimitWakeForgetHours"/> past due.
/// </summary>
public sealed class StopResumer(JsonStore store)
{
    /// <summary>The resumes recorded at a login's stop, by TermHost session id, in the engine's store (machine-local, beside the stop latch).</summary>
    public const string StateName = "stop-resumes";

    /// <summary>What is typed into a CLI to carry on.</summary>
    public const string Prompt = "/do";

    /// <summary>A resume recorded at a stop: the session's login (null: the global one), the window that stopped it, when that
    /// window resets and when the stop was seen.</summary>
    public sealed record StopResume(string? Login, string Window, DateTime ResetUtc, DateTime StoppedUtc);

    /// <summary>A login's stop as read now: the window at its cutoff and when it resets; null when it is under its cutoffs.</summary>
    public sealed record LoginStop(string Window, DateTime ResetUtc);

    /// <summary>The sessions this machine hosts (seam).</summary>
    internal Func<IReadOnlyList<TermSessionRecord>> Sessions { get; init; } = () => TermSessions.Enumerate();

    /// <summary>This machine's hosted CLIs' badges at a time, by session id (seam).</summary>
    internal Func<DateTime, IReadOnlyDictionary<string, TermActivityEntry>> Badges { get; init; } = now => TermActivity.Read(now);

    /// <summary>A login's stop now (null login: the global one) under the settings (seam).</summary>
    internal Func<string?, DateTime, OrchestratorSettings, LoginStop?>? StopOf { get; init; }

    /// <summary>Queues a prompt on a session's prompt queue; false when it holds one already or can't be queued, so nothing is added.</summary>
    public required Func<string, string, bool> Queue { get; init; }

    private readonly AccountDirs dirs = new();

    private Dictionary<string, StopResume>? recorded;

    /// <summary>One pass: records the CLIs working at their login's stop and sends <c>/do</c> to the ones due. Answers what was
    /// done, one line each, for the log.</summary>
    public IReadOnlyList<string> Tick(DateTime nowUtc, OrchestratorSettings settings)
    {
        // A load that failed (the store held) isn't an empty list: nothing is recorded or sent until the records are read.
        if (recorded is null)
        {
            if (!store.TryLoad<Dictionary<string, StopResume>>(StateName, out var kept)) return [];
            recorded = new(kept, StringComparer.OrdinalIgnoreCase);
        }
        var lines = new List<string>();
        var sessions = Sessions();
        var badges = Badges(nowUtc);
        var stops = new Dictionary<string, LoginStop?>(StringComparer.OrdinalIgnoreCase);
        LoginStop? Stop(string? login) =>
            stops.TryGetValue(login ?? "", out var s) ? s : stops[login ?? ""] = (StopOf ?? ReadStop)(login, nowUtc, settings);
        var drift = OrchestratorSettings.SecondsSpan(settings.LimitResetDriftMinutes * 60);
        var changed = false;

        foreach (var session in sessions)
        {
            if (Stop(session.Login) is not { } stop || !badges.TryGetValue(session.Id, out var badge) || !Working(badge.Activity)) continue;
            if (recorded.TryGetValue(session.Id, out var known) && (known.ResetUtc - stop.ResetUtc).Duration() <= drift) continue;
            recorded[session.Id] = new StopResume(session.Login, stop.Window, stop.ResetUtc, nowUtc);
            changed = true;
            lines.Add($"stop resume: {Where(session)} was working at its login's {stop.Window} stop; /do is due {Formatting.ResetTime(stop.ResetUtc + Delay(settings), nowUtc)}");
        }

        var hosted = sessions.ToDictionary(s => s.Id, StringComparer.OrdinalIgnoreCase);
        var forget = OrchestratorSettings.SecondsSpan(settings.LimitWakeForgetHours * 3600);
        foreach (var (id, resume) in recorded.ToList())
        {
            var due = resume.ResetUtc + Delay(settings);
            if (nowUtc < due) continue;
            string? drop = null;
            if (!hosted.TryGetValue(id, out var session)) drop = "its CLI has closed";
            else if (nowUtc - due > forget) drop = "it's long past due";
            else if (Stop(session.Login) is not null) continue;
            else if (!badges.TryGetValue(id, out var badge)) continue;
            else if (badge.Activity != TermActivity.Idle) drop = badge.Activity == TermActivity.Asking ? "it's asking you something" : "it's already going again";
            recorded.Remove(id);
            if (!Save()) { recorded[id] = resume; continue; }
            changed = false;
            if (drop is not null)
            {
                lines.Add($"stop resume: no /do for {(session is null ? id : Where(session))} after its {resume.Window} reset: {drop}");
                continue;
            }
            lines.Add(Queue(id, Prompt)
                ? $"stop resume: the {resume.Window} window reset at {Formatting.ResetTime(resume.ResetUtc, nowUtc)}; queued /do for {Where(session!)}, typed once it settles idle"
                : $"stop resume: the {resume.Window} window reset; {Where(session!)} already has a prompt queued (or its queue couldn't be reached), so no /do");
        }
        if (changed) Save();
        return lines;
    }

    private static bool Working(string activity) => activity is TermActivity.Busy or TermActivity.Paced;

    private static TimeSpan Delay(OrchestratorSettings s) => OrchestratorSettings.SecondsSpan(s.ResumeAfterStopDelaySeconds);

    private static string Where(TermSessionRecord s) =>
        $"{(string.IsNullOrWhiteSpace(s.Repo) ? s.Title ?? s.Id : s.Repo)} ({s.Login ?? "global login"})";

    private bool Save()
    {
        try { store.Save(StateName, recorded); return true; }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return false; }
    }

    /// <summary>A login's stop by Claude's meter: its week at its weekly cutoff (100 while allowed past it), else, for a login
    /// with a 5-hour window, that window at its 5-hour cutoff.</summary>
    private LoginStop? ReadStop(string? login, DateTime nowUtc, OrchestratorSettings settings)
    {
        try
        {
            var dir = AccountDirs.Normalize(login) is { } email ? dirs.For(email) : null;
            var plan = dir is not null ? dir.SignedInPlan : AccountProfile.Read(dirs.HomeConfigPath)?.Plan;
            var usage = AccountPacer.ForPlan(ReportedUsage.Load(nowUtc, dir?.UsagePath), plan);
            var cutoffEmail = dir?.Email ?? LoginLook.GlobalEmail(dirs);
            var cutoffs = UsageCutoffs.Load(store);
            var weekly = WeeklyAllowances.For(WeeklyAllowances.Active(store, nowUtc), cutoffEmail, nowUtc) is not null
                ? 100 : UsageCutoffs.WeeklyFor(cutoffs, cutoffEmail, settings.WeeklyStopPercent);
            if (ReportedUsage.Usable(usage?.Week, nowUtc) is { } week && week.Percent >= weekly) return new("weekly", week.ResetUtc);
            var fiveHour = UsageCutoffs.FiveHourFor(cutoffs, cutoffEmail, settings.PaceTargetPercent);
            if (ReportedUsage.Usable(usage?.FiveHour, nowUtc) is { } five && five.Percent >= fiveHour) return new("5-hour", five.ResetUtc);
            return null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Text.Json.JsonException or ArgumentException) { return null; }
    }
}
