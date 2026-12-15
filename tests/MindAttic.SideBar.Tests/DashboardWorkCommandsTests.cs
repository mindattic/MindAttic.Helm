using System.Text.Json;
using MindAttic.SideBar.Settings;
using MindAttic.SideBar.Ui.Dashboard;
using MindAttic.SideBar.Ui.Dashboard.People;
using MindAttic.SideBar.Ui.Dashboard.Tabs;
using NUnit.Framework;

namespace MindAttic.SideBar.Tests;

/// <summary>The tab, CLI and project commands (M.ORCH-T3783): their params checks, the commit flows' host instructions, and
/// cmd.settings.set held to each setting's own range.</summary>
[TestFixture]
public sealed class DashboardWorkCommandsTests
{
    private readonly TempDirs temps = new();

    [TearDown]
    public void TearDown() => temps.DeleteAll();

    private DashboardModel NewModel()
    {
        var dir = temps.New();
        return new DashboardModel(new ThreadPoolUiScheduler(), new JsonStore(Path.Combine(dir, "store")), new OrchestratorOptions { WorkspaceRoot = dir });
    }

    private static JsonElement Json(string text) => JsonDocument.Parse(text).RootElement.Clone();

    [Test]
    public void Every_tab_CLI_and_project_command_is_declared()
    {
        Assert.That(NewModel().Commands.All.Select(c => c.Name), Is.SupersetOf(new[]
        {
            NewCliCommand.Name, CloseTabCommand.Name, RenameTabCommand.Name, RestartTabCommand.Name, MoveTabCommand.Name, RestartDaemonCommand.Name,
            OpenProjectCommand.Name, RefreshProjectsCommand.Name, StartCommitCommand.Name, SetLoginColourCommand.Name, SetSettingCommand.Name, ListSettingsCommand.Name,
        }));
    }

    [Test]
    public async Task Bad_params_are_refused_before_the_host_runs_anything()
    {
        var commands = NewModel().Commands;
        var ran = 0;
        commands.Handle<NewCliCommand, bool>(NewCliCommand.Name, _ => ++ran > 0);
        commands.Handle<RenameTabCommand, bool>(RenameTabCommand.Name, _ => ++ran > 0);
        commands.Handle<SetLoginColourCommand, bool>(SetLoginColourCommand.Name, _ => ++ran > 0);
        commands.Handle<OpenProjectCommand, bool>(OpenProjectCommand.Name, _ => ++ran > 0);

        Assert.That((await commands.InvokeAsync(NewCliCommand.Name, new NewCliCommand("not-an-email", "Repo"))).Ok, Is.False);
        Assert.That((await commands.InvokeAsync(NewCliCommand.Name, new NewCliCommand("a@b.com", " "))).Ok, Is.False);
        Assert.That((await commands.InvokeAsync(RenameTabCommand.Name, new RenameTabCommand("tab1", ""))).Ok, Is.False);
        Assert.That((await commands.InvokeAsync(SetLoginColourCommand.Name, new SetLoginColourCommand("a@b.com", "red"))).Ok, Is.False);
        Assert.That((await commands.InvokeAsync(OpenProjectCommand.Name, Json("""{"login":"a@b.com","repo":"X"}"""))).Ok, Is.False);
        Assert.That(ran, Is.Zero);

        Assert.That((await commands.InvokeAsync(SetLoginColourCommand.Name, Json("""{"login":"a@b.com","colour":"#12abef"}"""))).Ok, Is.True);
        Assert.That((await commands.InvokeAsync(SetLoginColourCommand.Name, new SetLoginColourCommand("a@b.com", null))).Ok, Is.True);
        Assert.That((await commands.InvokeAsync(OpenProjectCommand.Name, new OpenProjectCommand("a@b.com", null, "claude"))).Ok, Is.True);
        Assert.That(ran, Is.EqualTo(3));
    }

    [Test]
    public async Task Host_commands_are_refused_until_the_host_handles_them()
    {
        var outcome = await NewModel().Commands.InvokeAsync(SetBillingCommand.Name, new SetBillingCommand("team"));

        Assert.That(outcome.Ok, Is.False);
        Assert.That(outcome.Problems.Single(), Does.Contain("isn't run by this host"));
    }

    [Test]
    public async Task A_move_to_the_login_the_tab_is_on_already_is_refused()
    {
        var model = NewModel();
        model.Tabs.Put("a@b.com", new TabEntry("tab1", TabKind.Terminal, "CLI", TabState.Idle, null, "", null, null, null));
        model.Commands.Handle<MoveTabCommand, bool>(MoveTabCommand.Name, _ => true);

        var same = await model.Commands.InvokeAsync(MoveTabCommand.Name, new MoveTabCommand("tab1", "A@B.com"));
        var other = await model.Commands.InvokeAsync(MoveTabCommand.Name, new MoveTabCommand("tab1", "c@d.com"));
        var sameOnAPeer = await model.Commands.InvokeAsync(MoveTabCommand.Name, new MoveTabCommand("tab1", "a@b.com", "other-pc"));
        var blankMachine = await model.Commands.InvokeAsync(MoveTabCommand.Name, new MoveTabCommand("tab1", "c@d.com", " "));

        Assert.That(same.Problems, Has.Some.Contains("already"));
        Assert.That(other.Ok, Is.True);
        Assert.That(sameOnAPeer.Ok, Is.True);
        Assert.That(blankMachine.Problems, Has.Some.Contains("machine is blank"));
    }

    [Test]
    public async Task Commit_flows_hand_the_window_its_commit_window()
    {
        var commands = NewModel().Commands;

        var pick = await commands.InvokeAsync(StartCommitCommand.Name);
        var all = await commands.InvokeAsync(StartCommitCommand.Name, Json("""{"all":true,"login":"a@b.com"}"""));

        Assert.That(pick.ResultAs<HostInstruction>(), Is.EqualTo(new HostInstruction(HostInstruction.ShowCommitProjects, "")));
        Assert.That(all.ResultAs<HostInstruction>(), Is.EqualTo(new HostInstruction(HostInstruction.ShowCommitAll, "a@b.com")));
    }

    [Test]
    public async Task A_setting_is_set_only_inside_its_own_range()
    {
        var model = NewModel();
        var commands = model.Commands;

        Assert.That((await commands.InvokeAsync(SetSettingCommand.Name, new SetSettingCommand("WarnPercent", "101"))).Ok, Is.False);
        Assert.That((await commands.InvokeAsync(SetSettingCommand.Name, new SetSettingCommand("WarnPercent", "7.5"))).Ok, Is.False);
        Assert.That((await commands.InvokeAsync(SetSettingCommand.Name, new SetSettingCommand("WarnPercent", "lots"))).Ok, Is.False);
        Assert.That((await commands.InvokeAsync(SetSettingCommand.Name, new SetSettingCommand("NoSuchSetting", "1"))).Ok, Is.False);
        Assert.That((await commands.InvokeAsync(SetSettingCommand.Name, new SetSettingCommand("WorkspaceRoot", "C:\\x"))).Ok, Is.False);
        Assert.That(model.Store.LoadSettings().WarnPercent, Is.Not.EqualTo(65));

        var set = await commands.InvokeAsync(SetSettingCommand.Name, Json("""{"setting":"warnPercent","value":"65"}"""));

        Assert.That(set.Ok, Is.True, string.Join(" ", set.Problems));
        Assert.That(model.Store.LoadSettings().WarnPercent, Is.EqualTo(65));
    }

    [Test]
    public void The_settings_cog_lists_exactly_the_settings_set_takes_with_their_metadata()
    {
        var rows = SettingChange.List(new JsonStore(Path.Combine(temps.New(), "store")).LoadSettings());

        Assert.That(rows, Is.Not.Empty);
        Assert.That(rows.Select(r => r.Name), Is.Unique);
        Assert.That(rows.All(r => SettingChange.Find(r.Name) is not null), Is.True);
        Assert.That(rows.Select(r => r.Name), Has.None.EqualTo("WorkspaceRoot").And.None.EqualTo("PsstAlertTo"));
        var warn = rows.Single(r => r.Name == "WarnPercent");
        Assert.That((warn.Kind, warn.Section, warn.Min, warn.Max, warn.Nullable), Is.EqualTo(("int", "Budget", 1d, 100d, false)));
        Assert.That(warn.Label, Is.EqualTo("Warn at (%)"));
        Assert.That(warn.Description, Is.Not.Null.And.Not.Empty);
        Assert.That(rows.Single(r => r.Name == "BlockBudget").Nullable, Is.True);
        var sections = rows.Select(r => r.Section).ToList();
        Assert.That(sections.Distinct().Count(), Is.EqualTo(sections.Select((s, i) => i == 0 || sections[i - 1] != s).Count(b => b)), "each section's rows sit together");
    }

    [Test]
    public async Task A_listed_setting_shows_the_value_set_saved()
    {
        var model = NewModel();
        var commands = model.Commands;
        Assert.That((await commands.InvokeAsync(SetSettingCommand.Name, new SetSettingCommand("WarnPercent", "65"))).Ok, Is.True);

        var warn = SettingChange.List(model.Store.LoadSettings()).Single(r => r.Name == "WarnPercent");

        Assert.That(warn.Value, Is.EqualTo("65"));
        Assert.That(warn.DefaultValue, Is.EqualTo(SettingChange.Text(new OrchestratorVaultSettings().WarnPercent)));
    }

    [Test]
    public void Values_read_back_as_the_text_set_takes()
    {
        Assert.That(SettingChange.Text(true), Is.EqualTo("true"));
        Assert.That(SettingChange.Text(2.5), Is.EqualTo("2.5"));
        Assert.That(SettingChange.Text(12L), Is.EqualTo("12"));
        Assert.That(SettingChange.Text(""), Is.Null);
        Assert.That(SettingChange.Text(null), Is.Null);
    }
}
