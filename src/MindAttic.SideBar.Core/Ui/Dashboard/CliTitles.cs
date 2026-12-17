using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using MindAttic.SideBar.Sessions;
using MindAttic.SideBar.Term;
using MindAttic.SideBar.Ui.Dashboard.Tabs;

namespace MindAttic.SideBar.Ui.Dashboard;

/// <summary>
/// A CLI's name, kept the same in its tree node and in the CLI itself, both ways, each told of the other's change as it happens
/// (M.ORCH-T5247). Renamed in the tree (right-click Rename, or F2), the CLI is told with Claude Code's own <c>/rename</c>, which
/// names its conversation and so its terminal title. Renamed in the CLI (<c>/rename</c>, or the topic Claude Code titles its
/// terminal with), CliHost writes the new title to the session's record the moment the CLI sets it; a file watcher on those
/// records hears it at once and the node takes the name. Each side ignores the echo of its own change: the new name is what the
/// other side already has.
/// </summary>
public static partial class CliTitles
{
    /// <summary>Claude Code's title before a conversation has a name or a topic: not a name.</summary>
    internal const string DefaultTitle = "Claude Code";

    /// <summary>How long a record's changes settle before it's read: CliHost writes it whole, but the watcher can fire mid-write.</summary>
    private static readonly TimeSpan Settle = TimeSpan.FromMilliseconds(150);

    /// <summary>Each session's title as last seen, so only a change renames its node and a session's first sighting doesn't.</summary>
    private static readonly ConcurrentDictionary<string, string> Seen = new(StringComparer.OrdinalIgnoreCase);
    private static readonly ConcurrentDictionary<string, CancellationTokenSource> Pending = new(StringComparer.OrdinalIgnoreCase);
    private static FileSystemWatcher? watcher;

    /// <summary>Where the gate's hook marks each <c>/rename</c> an owner types into a Claude CLI (<see cref="Setup.AgentGate.CliRenamesName"/>).</summary>
    private static readonly string RenameMarks = Path.Combine(Setup.AgentGate.ClaudeDir, "session-context", Setup.AgentGate.CliRenamesName);

    /// <summary>How long a <c>/rename</c> mark waits for the title Claude Code sets with it.</summary>
    private static readonly TimeSpan RenameMarkLife = TimeSpan.FromMinutes(2);

    /// <summary>A CLI's terminal title as a name: Claude Code's leading status mark (a spinner frame while it works, ✳ at rest)
    /// taken off; null for no name (empty, or Claude Code's default title).</summary>
    internal static string? NameOf(string? title)
    {
        if (string.IsNullOrWhiteSpace(title)) return null;
        var name = StatusMark().Replace(title.Trim(), "").Trim();
        return name.Length == 0 || name.Equals(DefaultTitle, StringComparison.OrdinalIgnoreCase) ? null : name;
    }

    /// <summary>Whether <paramref name="record"/> runs Claude Code, the CLI whose <c>/rename</c> this sends.</summary>
    internal static bool IsClaude(TermSessionRecord record) =>
        record.CommandLine.Contains("claude", StringComparison.OrdinalIgnoreCase) && !record.IsMenu;

    /// <summary>The text typed into a Claude CLI to rename it to <paramref name="name"/>: one line, so it can't submit anything else.</summary>
    internal static string RenameLine(string name) => "/rename " + name.ReplaceLineEndings(" ").Trim();

    /// <summary>Tree to CLI: renames tab <paramref name="tabId"/> to <paramref name="title"/> and, when it is this machine's Claude
    /// CLI, types <c>/rename</c> into it in the background; whether the tab was renamed.</summary>
    internal static bool Rename(DashboardModel model, string tabId, string title)
    {
        var name = title.Trim();
        if (!model.Tabs.Rename(tabId, name)) return false;
        // Its repo's name is its default (M.ORCH-T5381): naming it that clears its own.
        if (model.Tabs.Get(tabId) is { Node: null } tab && !AdoptedClis.IsAdopted(tabId))
            Keep(tabId, string.Equals(name, tab.Repo, StringComparison.Ordinal) ? null : name);
        if (TermSessions.Get(tabId) is { } record && IsClaude(record) && NameOf(record.Title) != name)
        {
            // The echo (the CLI's new title) is then what the node already says.
            Seen[tabId] = name;
            _ = Task.Run(async () =>
            {
                try { await TermSendKeys.SendAsync(tabId, RenameLine(name)).ConfigureAwait(false); }
                catch (Exception ex) when (ex is IOException or TimeoutException or OperationCanceledException or UnauthorizedAccessException)
                {
                    OrchestratorLog.For("Dashboard").Warning("CLI {Tab:l}: /rename couldn't be typed into it: {Why:l}", tabId, ex.Message);
                }
            });
        }
        return true;
    }

    /// <summary>CLI to tree: watches the session records from now on; once.</summary>
    internal static void Watch(DashboardModel model, string? directory = null)
    {
        if (watcher is not null) return;
        var folder = directory ?? TermSessions.DefaultDirectory;
        try
        {
            Directory.CreateDirectory(folder);
            foreach (var file in Directory.EnumerateFiles(folder, "*.json"))
                if (TermSessions.Get(Path.GetFileNameWithoutExtension(file), directory) is { } record && NameOf(record.Title) is { } name)
                    Seen[record.Id] = name;
            var w = new FileSystemWatcher(folder, "*.json") { NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName };
            FileSystemEventHandler changed = (_, e) => Soon(model, Path.GetFileNameWithoutExtension(e.Name ?? ""), directory);
            w.Changed += changed;
            w.Created += changed;
            w.Renamed += (_, e) => Soon(model, Path.GetFileNameWithoutExtension(e.Name ?? ""), directory);
            // A record deleted is a CLI ended: its node goes at once (M.ORCH-T5255).
            w.Deleted += (_, e) => CliLifetimes.RecordDeleted(model, Path.GetFileNameWithoutExtension(e.Name ?? ""),
                directory is null ? null : id => TermSessions.Get(id, directory));
            w.EnableRaisingEvents = true;
            watcher = w;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            OrchestratorLog.For("Dashboard").Warning("CLI titles: the session records can't be watched ({Why:l}); a CLI's own rename won't reach its node", ex.Message);
        }
    }

    private static void Soon(DashboardModel model, string id, string? directory)
    {
        if (id.Length == 0) return;
        var cts = new CancellationTokenSource();
        if (Pending.TryGetValue(id, out var old)) old.Cancel();
        Pending[id] = cts;
        _ = Task.Delay(Settle, cts.Token).ContinueWith(t =>
        {
            if (t.IsCanceled) return;
            Pending.TryRemove(new KeyValuePair<string, CancellationTokenSource>(id, cts));
            try { Follow(model, id, directory); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidOperationException)
            {
                OrchestratorLog.For("Dashboard").Debug("CLI titles: {Id:l} couldn't be read: {Why:l}", id, ex.Message);
            }
        }, TaskScheduler.Default);
    }

    /// <summary>Session <paramref name="id"/>'s record changed: its node takes the CLI's new name, when it has a new one.</summary>
    internal static void Follow(DashboardModel model, string id, string? directory = null)
    {
        if (TermSessions.Get(id, directory) is not { } record || NameOf(record.Title) is not { } name) return;
        var before = Seen.TryGetValue(id, out var seen) ? seen : null;
        Seen[id] = name;
        // The owner's own /rename is a name whenever it comes (M.ORCH-T5404), the CLI's first title included.
        var owner = before != name && OwnerRenamed(name);
        // A session's first sighting is its starting title, not a rename.
        if (!owner && (before is null || before == name)) return;
        if (model.Tabs.Get(id) is not { Kind: TabKind.Terminal } tab) return;
        if (AdoptedClis.IsAdopted(id) || tab.Node is not null || string.IsNullOrWhiteSpace(tab.Repo))
        {
            model.Tabs.Rename(id, name);
            return;
        }
        // A CLI SideBar opened goes by its repo's name until the owner names it (M.ORCH-T5381): until then a new title is the
        // topic Claude Code gave its conversation, not a name.
        if (!owner && TermPaneFile.Read(id, directory)?.CustomName is not { Length: > 0 }) return;
        if (tab.Title != name) model.Tabs.Rename(id, name);
        Keep(id, name, directory);
    }

    /// <summary>Whether the owner typed <c>/rename</c> <paramref name="name"/> into a Claude CLI lately: the gate's UserPromptSubmit
    /// hook marks each one, so the title Claude Code sets with it is told apart from the topic it titles a conversation with. The
    /// matching mark is used up, and marks past <see cref="RenameMarkLife"/> are swept.</summary>
    private static bool OwnerRenamed(string name)
    {
        try
        {
            if (!Directory.Exists(RenameMarks)) return false;
            var found = false;
            foreach (var file in Directory.EnumerateFiles(RenameMarks, "*.json"))
            {
                var fresh = DateTime.UtcNow - File.GetLastWriteTimeUtc(file) < RenameMarkLife;
                if (fresh && (found || !string.Equals(NameOf(MarkedName(file)), name, StringComparison.OrdinalIgnoreCase))) continue;
                found |= fresh;
                File.Delete(file);
            }
            return found;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    private static string? MarkedName(string file)
    {
        try { return JsonNode.Parse(File.ReadAllText(file))?["name"]?.GetValue<string>(); }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or FormatException) { return null; }
    }

    /// <summary>Saves <paramref name="name"/> as CLI <paramref name="tabId"/>'s own name in its tab file, so the next tabs pass
    /// (<see cref="TabsFeed.Kept"/>) and a restart keep it; null clears it, back to its repo's name.</summary>
    private static void Keep(string tabId, string? name, string? directory = null)
    {
        if (!TabsFeed.SavePaneFile(tabId, pane => pane with { CustomName = name, AutoNamed = false }, directory))
            OrchestratorLog.For("Dashboard").Warning("CLI {Tab:l}: its name couldn't be saved to its tab file", tabId);
    }

    /// <summary>A leading run of marks that aren't letters or digits (spinner frames, ✳), then the space after it.</summary>
    [GeneratedRegex(@"^[^\p{L}\p{N}]+(\s+|$)")]
    private static partial Regex StatusMark();
}
