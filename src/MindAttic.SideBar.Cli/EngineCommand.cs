using System.ComponentModel;
using System.Text.Json;
using System.Text.Json.Nodes;
using MindAttic.SideBar.Engine;
using Spectre.Console;
using Spectre.Console.Cli;

/// <summary><c>orchestrator engine &lt;method&gt; [params-json]</c> (M.ORCH-T5042): one call to the daemon's Engine API
/// (<see cref="EngineDirect"/>), its result printed as JSON. The dry run of every Engine API method from a shell.</summary>
internal sealed class EngineCommand : AsyncCommand<EngineCommand.Settings>
{
    public sealed class Settings : CommandSettings
    {
        [CommandArgument(0, "<METHOD>")]
        [Description("The method, e.g. engine.ping.")]
        public string Method { get; init; } = "";

        [CommandArgument(1, "[PARAMS]")]
        [Description("Its params as a JSON object; {} when left out.")]
        public string? Params { get; init; }
    }

    private static readonly JsonSerializerOptions Indented = new() { WriteIndented = true };

    public override async Task<int> ExecuteAsync(CommandContext context, Settings settings)
    {
        JsonObject parameters;
        try { parameters = string.IsNullOrWhiteSpace(settings.Params) ? [] : JsonNode.Parse(settings.Params) as JsonObject ?? throw new JsonException("not an object"); }
        catch (JsonException ex)
        {
            AnsiConsole.MarkupLine($"[red]The params aren't a JSON object: {Markup.Escape(ex.Message)}[/]");
            return 2;
        }
        try
        {
            var result = await EngineDirect.CallAsync(settings.Method, parameters);
            Console.WriteLine(result?.ToJsonString(Indented) ?? "null");
            return 0;
        }
        catch (Exception ex) when (ex is IOException or InvalidOperationException or InvalidDataException or OperationCanceledException
            or System.Net.WebSockets.WebSocketException or UnauthorizedAccessException)
        {
            AnsiConsole.MarkupLine($"[red]The daemon's Engine API didn't answer {Markup.Escape(settings.Method)}: {Markup.Escape(ex.Message)}[/]");
            return 1;
        }
    }
}
