using System.Globalization;
using MindAttic.SideBar.Budget;
using MindAttic.SideBar.Settings;

namespace MindAttic.SideBar.Billing;

/// <summary>
/// The Team plan's monthly API credit (M.ORCH-T5356, support.claude.com/en/articles/17154008): each Standard seat earns
/// <see cref="OrchestratorSettings.TeamCreditStandardSeatUsd"/> and each Premium seat <see cref="OrchestratorSettings.TeamCreditPremiumSeatUsd"/>
/// a month, pooled and capped at <see cref="OrchestratorSettings.TeamCreditCapUsd"/>, deposited on
/// <see cref="OrchestratorSettings.TeamCreditDepositDay"/> into the one Console org a Team Owner links. It's spent before any
/// purchased credit, so this cycle's spend (Anthropic's cost report, read with the Vault's Admin API key) comes off it first.
/// Anthropic has no balance endpoint: with no Admin API key, or no read of the bill yet, the spend can't be known, so it says
/// "not linked". The API key person is a billing destination, not a seat, so it never counts.
/// </summary>
public sealed record TeamApiCredit(int StandardSeats, int PremiumSeats, double CreditUsd, double? SpentUsd, DateTime CycleStartUtc, DateTime NextDepositUtc)
{
    /// <summary>What's left of this cycle's credit; null while the spend can't be read.</summary>
    public double? LeftUsd => SpentUsd is { } spent ? Math.Max(0, CreditUsd - spent) : null;

    /// <summary>Whether this cycle's spend was read from Anthropic's bill (a Console org linked and an Admin API key in the Vault).</summary>
    public bool Linked => SpentUsd is not null;

    /// <summary>The API key's node in the sidebar: "$260 credit · $12.34 spent · $247.66 left · next Jan 1, leftover expires", or
    /// "not linked": what's left of the credit expires when the next one arrives (M.ORCH-T5366).</summary>
    public string Face => (Linked
        ? $"{ApiSpend.Usd(CreditUsd)} credit · {ApiSpend.Usd(SpentUsd!.Value)} spent · {ApiSpend.Usd(LeftUsd!.Value)} left"
        : $"{ApiSpend.Usd(CreditUsd)} credit · not linked / no Admin key") +
        $" · next {NextDepositUtc.ToLocalTime().ToString("MMM d", CultureInfo.InvariantCulture)}, leftover expires";

    /// <summary>One line for <c>orchestrator billing</c> and <c>orchestrator report --detail</c>.</summary>
    public string Line =>
        $"Team API credit: {Face} ({StandardSeats} Standard seat{(StandardSeats == 1 ? "" : "s")}, {PremiumSeats} Premium seat{(PremiumSeats == 1 ? "" : "s")}; " +
        $"cycle from {CycleStartUtc.ToLocalTime().ToString("MMM d", CultureInfo.InvariantCulture)}, spent before purchased credit; what's left expires when the next credit arrives)";

    /// <summary>The month's credit: every seat's amount, capped.</summary>
    public static double Credit(int standardSeats, int premiumSeats, OrchestratorSettings settings) =>
        Math.Min(Math.Max(0, settings.TeamCreditCapUsd),
            Math.Max(0, standardSeats) * Math.Max(0, settings.TeamCreditStandardSeatUsd) + Math.Max(0, premiumSeats) * Math.Max(0, settings.TeamCreditPremiumSeatUsd));

    /// <summary>The last deposit at or before <paramref name="nowUtc"/>: <paramref name="day"/> (1 to 28) of a month, local midnight.</summary>
    public static DateTime CycleStart(int day, DateTime nowUtc)
    {
        day = Math.Clamp(day, 1, 28);
        var local = nowUtc.ToLocalTime();
        var start = new DateTime(local.Year, local.Month, day, 0, 0, 0, DateTimeKind.Local);
        if (start > local) start = start.AddMonths(-1);
        return start.ToUniversalTime();
    }

    /// <summary>The Team seats in <paramref name="members"/>: active members that hold a Team seat (<see cref="Member.Seat"/>, M.ORCH-T5366), never the API key person.</summary>
    public static (int Standard, int Premium) Seats(IEnumerable<Member> members)
    {
        var seats = members.Where(m => m.Seat && !ApiKeyPerson.Is(m.Email) && string.Equals(m.Status, MemberRoster.Statuses[0], StringComparison.OrdinalIgnoreCase)).ToList();
        return (seats.Count(m => string.Equals(m.Tier, "standard", StringComparison.OrdinalIgnoreCase)),
                seats.Count(m => string.Equals(m.Tier, "premium", StringComparison.OrdinalIgnoreCase)));
    }

    /// <summary>This cycle's credit for <paramref name="members"/>, its spend from <paramref name="ledger"/> when the ledger holds
    /// Anthropic's bill (else unknown: "not linked").</summary>
    public static TeamApiCredit Of(IEnumerable<Member> members, OrchestratorSettings settings, ApiSpendLedger? ledger, DateTime nowUtc)
    {
        var (standard, premium) = Seats(members);
        var start = CycleStart(settings.TeamCreditDepositDay, nowUtc);
        var next = DateTime.SpecifyKind(start.ToLocalTime().AddMonths(1), DateTimeKind.Local).ToUniversalTime();
        double? spent = ledger is { BilledAtUtc: not null }
            ? ledger.Spend(null, start, nowUtc, DateTime.Today.ToUniversalTime()).SpentUsd
            : null;
        return new TeamApiCredit(standard, premium, Credit(standard, premium, settings), spent, start, next);
    }
}
