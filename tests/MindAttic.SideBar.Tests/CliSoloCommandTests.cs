using System.Text.Json;
using MindAttic.SideBar.Settings;
using MindAttic.SideBar.Ui.Dashboard;
using NUnit.Framework;

namespace MindAttic.SideBar.Tests;

/// <summary>Focus mode's command (M.ORCH-T5125): declared with the dashboard's other commands, and refused before any window
/// is touched when it names no CLI.</summary>
[TestFixture]
public sealed class CliSoloCommandTests
{
    private readonly TempDirs temps = new();

    [TearDown]
    public void TearDown() => temps.DeleteAll();

    private DashboardModel NewModel()
    {
        var dir = temps.New();
        return new DashboardModel(new ThreadPoolUiScheduler(), new JsonStore(Path.Combine(dir, "store")), new OrchestratorOptions { WorkspaceRoot = dir });
    }

    [Test]
    public void Focus_mode_is_one_of_the_dashboards_commands() =>
        Assert.That(NewModel().Commands.All.Select(c => c.Name), Does.Contain(CliSoloCommand.Name));

    [Test]
    public async Task Focus_mode_naming_no_cli_is_refused()
    {
        var outcome = await NewModel().Commands.InvokeAsync(CliSoloCommand.Name,
            JsonDocument.Parse("""{"tabId":" ","others":["a"]}""").RootElement.Clone());
        Assert.That(outcome.Ok, Is.False);
    }
}
