using System.Diagnostics;
using System.Globalization;
using System.Reflection;
using MindAttic.Helm.Engine;
using MindAttic.Helm.Engine.Contract;

namespace MindAttic.Helm.Engine;

/// <summary>The Engine API's methods (docs/SERVICES.md, "Engine API"), run in the daemon.</summary>
internal sealed class EngineMethods : IEngineMethods
{
    private static readonly DateTime Started = Process.GetCurrentProcess().StartTime.ToUniversalTime();

    public Task<EnginePing> PingAsync(EnginePingParams parameters, CancellationToken cancellationToken) =>
        Task.FromResult(new EnginePing(EngineEndpoint.ApiVersion,
            Assembly.GetEntryAssembly()?.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0] ?? "0.0.0",
            Environment.ProcessId, Started.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture), Environment.MachineName));

    public Task<EngineLogins> LoginsListAsync(EngineLoginsListParams parameters, CancellationToken cancellationToken) =>
        Task.Run(() => EngineCatalog.Logins(), cancellationToken);

    public Task<EngineProjects> ProjectsListAsync(EngineProjectsListParams parameters, CancellationToken cancellationToken) =>
        Task.Run(EngineCatalog.Projects, cancellationToken);
}
