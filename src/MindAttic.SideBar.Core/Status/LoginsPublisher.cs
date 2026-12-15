using System.Text.Json;
using MindAttic.SideBar.Settings;
using MindAttic.SideBar.Ui.Dashboard.Logins;

namespace MindAttic.SideBar.Status;

/// <summary>
/// The daemon's side of the <see cref="AppBus.Logins"/> kind (M.ORCH-T4978): after each snapshot it works every login's card out as the
/// dashboard does (<see cref="LoginCardsFeed.Read(StatusAggregator, JsonStore, Snapshot, IEnumerable{Budget.AccountRow}?, DateTime)"/>,
/// <see cref="LoginCardsFeed.Build"/>) and publishes the list when it differs from the last one sent, so a sign-in, a lock or a new
/// reading reaches every subscriber within a refresh. The hub keeps the latest for apps that connect later. Never throws.
/// </summary>
/// <remarks><paramref name="aggregator"/> is read on each offer: the daemon builds a new one when its workspace changes.</remarks>
public sealed class LoginsPublisher(Func<StatusAggregator> aggregator, JsonStore store, Action<LoginsPayload> publish)
{
    private static readonly Serilog.ILogger log = OrchestratorLog.For("LoginsBus");
    private readonly object gate = new();
    private string? lastSent;

    /// <summary>A login's colour as the shared UI state holds it (<see cref="Sessions.SharedColors.From"/>); null when there's no mesh.</summary>
    public Func<string, (bool Shared, string? Hex)>? Shared { get; init; }

    /// <summary>Works the list out beside <paramref name="snapshot"/> and publishes it when it changed; whether it was published.</summary>
    public bool Offer(Snapshot snapshot, DateTime nowUtc)
    {
        try
        {
            var current = aggregator();
            var read = LoginCardsFeed.Read(current, store, snapshot, null, nowUtc);
            var options = current.Options;
            var (cards, _) = LoginCardsFeed.Build(read, options.WorkingWindow, options.WaitingWindow, nowUtc, shared: Shared);
            var logins = Entries(cards, read.Tabs);
            var key = JsonSerializer.Serialize(logins);
            lock (gate)
            {
                if (key == lastSent) return false;
                publish(new LoginsPayload { Logins = logins, AtUtc = nowUtc });
                lastSent = key;
                return true;
            }
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            log.Warning(ex, "The logins couldn't be read for the bus");
            return false;
        }
    }

    /// <summary>Each card as its bus entry; <paramref name="tabs"/> are the cards' tabs, in the same order.</summary>
    public static IReadOnlyList<LoginEntry> Entries(IReadOnlyList<LoginCard> cards, IReadOnlyList<Sessions.LoginTab> tabs) =>
        cards.Select((c, i) => new LoginEntry
        {
            Email = c.Email,
            DisplayName = c.DisplayName,
            Color = c.Color,
            SignedIn = c.SignedIn,
            Locked = c.Locked,
            ApiKey = i < tabs.Count && tabs[i].IsApiKey,
            Org = c.Org,
            Plan = c.Billing,
            FiveHourPercent = Rounded(c.FiveHour.Used),
            FiveHourResetUtc = c.FiveHour.ResetAt,
            WeeklyPercent = Rounded(c.Weekly.Used),
            WeeklyResetUtc = c.Weekly.ResetAt,
        }).ToList();

    // To a tenth of a percent: finer movement isn't a change worth sending every subscriber.
    private static double? Rounded(double? percent) => percent is { } p ? Math.Round(p, 1) : null;
}
