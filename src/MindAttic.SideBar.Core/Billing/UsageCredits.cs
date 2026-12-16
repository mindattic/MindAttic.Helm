using System.Globalization;
using MindAttic.SideBar.Settings;

namespace MindAttic.SideBar.Billing;

/// <summary>
/// The Team's claude.ai usage credits (M.ORCH-T5367): the extra usage Team seats spend once past their plan limit, bought on
/// claude.ai's Billing page, not API credit. No API exposes the balance or its expiry, so both are settings
/// (<see cref="OrchestratorSettings.UsageCreditsUsd"/>, <see cref="OrchestratorSettings.UsageCreditsExpires"/>).
/// </summary>
public sealed record UsageCredits(double BalanceUsd, DateTime? Expires)
{
    /// <summary>The Organizations header's line: "Usage credits $49.66 · expires Oct 23, 2027".</summary>
    public string Face =>
        $"Usage credits {ApiSpend.Usd(BalanceUsd)}" +
        (Expires is { } on ? $" · expires {on.ToString("MMM d, yyyy", CultureInfo.InvariantCulture)}" : "");

    /// <summary>The usage credits <paramref name="settings"/> hold.</summary>
    public static UsageCredits Of(OrchestratorSettings settings) =>
        new(Math.Max(0, settings.UsageCreditsUsd),
            DateTime.TryParseExact(settings.UsageCreditsExpires?.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var on) ? on : null);
}
