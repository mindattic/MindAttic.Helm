using System.Text.Json;
using System.Text.Json.Nodes;
using MindAttic.Helm.Chats;

namespace MindAttic.Helm.Engine;

/// <summary>
/// The Engine API (M.ORCH-T5042, docs/SERVICES.md): JSON-RPC 2.0 on the kit's loopback host, served by the daemon only. Its
/// discovery file and user-only token are the kit's <c>uihost.json</c> and <c>uihost.token</c> under <see cref="Folder"/>, so a
/// caller authenticates as it does to UiHost's /ui: <c>session.hello</c> with the token, then its calls.
/// </summary>
public static class EngineEndpoint
{
    /// <summary>The kit's app name for the engine host: the folder under <c>%LOCALAPPDATA%\MindAttic</c> holding its discovery files.</summary>
    public const string AppName = "Orchestrator.Engine";

    /// <summary>The socket path.</summary>
    public const string SocketPath = "/engine";

    /// <summary>The Engine API version the daemon serves (engine.ping's apiVersion); bumped when a method's shape changes.</summary>
    public const int ApiVersion = 1;

    /// <summary>Where the daemon writes its discovery files.</summary>
    public static string Folder => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MindAttic", AppName);
}

/// <summary>
/// One call to the daemon's Engine API from a process with no standing link (UiHost, the CLI): its socket found through
/// <see cref="EngineEndpoint.Folder"/>, <c>session.hello</c> as <paramref name="role"/>, the call, then closed. Throws when the
/// daemon isn't running, can't be reached or refuses.
/// </summary>
public static class EngineDirect
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>The daemon's Engine API socket on this machine.</summary>
    public static IChatHostConnector Connector() => new ChatHostSocket(EngineEndpoint.Folder, "uihost", EngineEndpoint.SocketPath);

    /// <summary>Calls <paramref name="method"/> with <paramref name="parameters"/> and answers its raw result.</summary>
    public static Task<JsonNode?> CallAsync(string method, JsonObject parameters, string role = "cli", CancellationToken cancel = default) =>
        ChatHostDirect.RunAsync(call => call(method, parameters), Connector(), "the daemon's Engine API", role, cancel);

    /// <summary>Calls <paramref name="method"/> with <paramref name="parameters"/> (a contract record) and answers its result as <typeparamref name="T"/>.</summary>
    public static async Task<T> CallAsync<T>(string method, object parameters, string role = "cli", CancellationToken cancel = default)
    {
        var node = JsonSerializer.SerializeToNode(parameters, parameters.GetType(), Json) as JsonObject ?? [];
        var result = await CallAsync(method, node, role, cancel).ConfigureAwait(false);
        return result.Deserialize<T>(Json) ?? throw new InvalidOperationException($"The daemon's Engine API answered {method} with nothing.");
    }
}
