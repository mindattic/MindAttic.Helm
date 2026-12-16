using MindAttic.SideBar.Billing;
using MindAttic.SideBar.Settings;

namespace MindAttic.SideBar.Budget;

/// <summary>One login the owner let run into the Team's claude.ai usage credits (M.ORCH-T5368): past its plan cutoffs, up to its
/// own dollar stop. Off for every login until the owner turns it on (<c>orchestrator org limit &lt;who&gt; --usage-credits on</c>).</summary>
public sealed class UsageCreditOptIn
{
    /// <summary>The member's login email: the key it's found by.</summary>
    public string Email { get; set; } = "";
    /// <summary>The member's display name when it was turned on.</summary>
    public string Name { get; set; } = "";
    /// <summary>The most this login may spend of the usage credits, in dollars; null: up to what's left of the balance.</summary>
    public double? StopUsd { get; set; }
    /// <summary>When it was turned on.</summary>
    public DateTime SinceUtc { get; set; }
    /// <summary>The estimate of the usage credits this login spent since it was turned on: its tokens at list price while past
    /// 100% of its 5-hour window or week.</summary>
    public double SpentUsd { get; set; }
    /// <summary>The last token event counted into <see cref="SpentUsd"/>.</summary>
    public DateTime CountedThroughUtc { get; set; }
}

/// <summary>What the database keeps (<see cref="UsageCreditOptIns.StateName"/>): the logins turned on, and the estimate of credit
/// spent since the balance setting last changed.</summary>
public sealed class UsageCreditBook
{
    /// <summary>The logins turned on, at most one row per email.</summary>
    public List<UsageCreditOptIn> OptIns { get; set; } = [];
    /// <summary>The <see cref="OrchestratorSettings.UsageCreditsUsd"/> <see cref="SpentSinceBalanceUsd"/> counts against: typing in
    /// a fresh balance from claude.ai starts the estimate over.</summary>
    public double BalanceBasisUsd { get; set; }
    /// <summary>The estimate of credit spent by every login since the balance was <see cref="BalanceBasisUsd"/>.</summary>
    public double SpentSinceBalanceUsd { get; set; }
}

/// <summary>
/// Per-login opt-in to the Team's usage credits (M.ORCH-T5368). A person's own Claude use always wins and the API key is never
/// spent automatically, so this is the owner's explicit choice for one login: while it's on and the login is under its dollar
/// stop and the balance isn't spent, the pacer lets it past its weekly and 5-hour cutoffs and past Claude's plan limit, and every
/// token it spends past 100% is priced into the estimate taken off the balance on the Organizations header.
/// </summary>
public static class UsageCreditOptIns
{
    /// <summary>The <c>state</c> row they're kept in.</summary>
    public const string StateName = "usage-credit-optins";

    /// <summary>What <paramref name="store"/> keeps; empty when nothing is, or it can't be read now.</summary>
    public static UsageCreditBook Load(JsonStore? store)
    {
        if (store is null) return new();
        try { return store.Load<UsageCreditBook>(StateName); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException) { return new(); }
    }

    /// <summary><paramref name="email"/>'s opt-in, or null when it's off.</summary>
    public static UsageCreditOptIn? For(UsageCreditBook? book, string? email) =>
        email is not { Length: > 0 } ? null
        : book?.OptIns.FirstOrDefault(o => string.Equals(o.Email, email, StringComparison.OrdinalIgnoreCase));

    /// <summary>The estimate of credit spent against <paramref name="settings"/>' balance (none once a new balance is typed in).</summary>
    public static double Spent(UsageCreditBook? book, OrchestratorSettings settings) =>
        book is not null && book.BalanceBasisUsd == settings.UsageCreditsUsd ? book.SpentSinceBalanceUsd : 0;

    /// <summary>Whether <paramref name="optIn"/>'s login may spend usage credits now: on, under its own stop, and the balance not spent.</summary>
    public static bool May(UsageCreditOptIn? optIn, UsageCreditBook book, OrchestratorSettings settings) =>
        optIn is not null && (optIn.StopUsd is not { } stop || optIn.SpentUsd < stop) && settings.UsageCreditsUsd - Spent(book, settings) > 0;

    /// <summary><paramref name="settings"/> with the cutoffs lifted to the walls, for a login that <see cref="May"/> spend credits.</summary>
    public static OrchestratorSettings Apply(OrchestratorSettings settings) =>
        settings with { WeeklyReservePercent = 0, PaceTargetPercent = 100 };

    /// <summary>The note its pace carries: "Running into usage credits: $1.20 of $20.00 spent."</summary>
    public static string Note(UsageCreditOptIn optIn) =>
        $"Running into usage credits: {ApiSpend.Usd(optIn.SpentUsd)}{(optIn.StopUsd is { } stop ? $" of {ApiSpend.Usd(stop)}" : "")} spent.";

    /// <summary>Turns <paramref name="email"/>'s opt-in on (with <paramref name="stopUsd"/>: null keeps the one it has, 0 lifts it) or off.
    /// Turning it on afresh starts its spend at nothing. Returns the row as stored, or null when it's off.</summary>
    public static UsageCreditOptIn? Set(JsonStore store, string email, string name, bool on, double? stopUsd, DateTime nowUtc)
    {
        UsageCreditOptIn? result = null;
        store.Update<UsageCreditBook>(StateName, book =>
        {
            var old = For(book, email);
            book.OptIns.RemoveAll(o => string.Equals(o.Email, email, StringComparison.OrdinalIgnoreCase));
            if (!on) return;
            result = old ?? new UsageCreditOptIn { Email = email, Name = name, SinceUtc = nowUtc, CountedThroughUtc = nowUtc };
            if (stopUsd is { } usd) result.StopUsd = usd > 0 ? usd : null;
            book.OptIns.Add(result);
        });
        return result;
    }

    /// <summary>Counts <paramref name="email"/>'s token events after its last counted one: priced (as <see cref="ApiPricing"/>'s
    /// default model, never under-counted) when <paramref name="pastPlan"/>, so spent from the credits. Returns the row as stored.</summary>
    public static UsageCreditOptIn? Count(JsonStore store, string email, IEnumerable<UsageEvent> events, bool pastPlan,
        OrchestratorSettings settings)
    {
        UsageCreditOptIn? result = null;
        store.Update<UsageCreditBook>(StateName, book =>
        {
            if (For(book, email) is not { } optIn) return;
            result = optIn;
            var fresh = events.Where(e => e.AtUtc > optIn.CountedThroughUtc).ToList();
            if (fresh.Count == 0) return;
            optIn.CountedThroughUtc = fresh.Max(e => e.AtUtc);
            if (!pastPlan) return;
            var usd = fresh.Sum(e => ApiPricing.Cost(null, e.Usage));
            optIn.SpentUsd += usd;
            if (book.BalanceBasisUsd != settings.UsageCreditsUsd) (book.BalanceBasisUsd, book.SpentSinceBalanceUsd) = (settings.UsageCreditsUsd, 0);
            book.SpentSinceBalanceUsd += usd;
        });
        return result;
    }

    /// <summary>The opt-in as a phrase: "may run into usage credits, up to $20.00 ($1.20 spent)" or "stays within its plan".</summary>
    public static string Text(UsageCreditOptIn? optIn) => optIn is null ? "stays within its plan"
        : $"may run into usage credits, {(optIn.StopUsd is { } stop ? $"up to {ApiSpend.Usd(stop)}" : "up to the balance")} ({ApiSpend.Usd(optIn.SpentUsd)} spent)";
}
