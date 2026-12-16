using System.Globalization;
using MindAttic.SideBar.Settings;

namespace MindAttic.SideBar.Billing;

/// <summary>
/// The Team's claude.ai usage credits (M.ORCH-T5367): the extra usage Team seats spend once past their plan limit, bought on
/// claude.ai's Billing page, not API credit. No API exposes the balance or its expiry, so both are settings
/// (<see cref="OrchestratorSettings.UsageCreditsUsd"/>, <see cref="OrchestratorSettings.UsageCreditsExpires"/>).
/// </summary>
public sealed record UsageCredits(double BalanceUsd, DateTime? Expires, double SpentUsd = 0)
{
    /// <summary>The Organizations header's line: "Usage credits $49.66 · expires Oct 23, 2027", or with logins let run into them
    /// (M.ORCH-T5368) the balance less the estimate of what they spent past their plans: "Usage credits $45.10 ($4.56 used, est.)".</summary>
    public string Face =>
        $"Usage credits {ApiSpend.Usd(Math.Max(0, BalanceUsd - SpentUsd))}" +
        (SpentUsd > 0 ? $" ({ApiSpend.Usd(SpentUsd)} used, est.)" : "") +
        (Expires is { } on ? $" · expires {on.ToString("MMM d, yyyy", CultureInfo.InvariantCulture)}" : "");

    /// <summary>The usage credits <paramref name="settings"/> hold, less the estimate <paramref name="credits"/> keep of what's spent.</summary>
    public static UsageCredits Of(OrchestratorSettings settings, Budget.UsageCreditBook? credits = null) =>
        new(Math.Max(0, settings.UsageCreditsUsd),
            DateTime.TryParseExact(settings.UsageCreditsExpires?.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var on) ? on : null,
            Budget.UsageCreditOptIns.Spent(credits, settings));
}
