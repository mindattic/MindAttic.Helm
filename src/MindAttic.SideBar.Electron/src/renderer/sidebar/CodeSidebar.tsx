import { AppVersion } from "./AppVersion";
import { useRoute } from "@mindattic/electron-shell";
import { host } from "../host";
import { UsageStrip } from "../terminal/UsageStrip";
import { cardOf } from "./loginCards";
import { TooltipDelaySync } from "../tooltips/TooltipDelay";
import { ArrangeSquare } from "./ArrangeStrip";
import { FindButton } from "./CliFinder";
import { CliPreview } from "./CliPreview";
import { PinButton } from "./PinButton";
import { SettingsCog } from "./SettingsCog";
import { DoneFeed } from "./DoneFeed";
import { HotkeyBanner } from "./HotkeyBanner";
import { StuckWatcher } from "./StuckWatcher";
import { WaitingNotifier } from "./WaitingNotifier";
import { LinkNotifier } from "./LinkNotifier";
import { NextWaiting } from "./NextWaiting";
import { UserSettingsHost } from "./LoginMenu";
import { OrgStrip } from "./OrgStrip";
import { QuicksavesPanel } from "./QuicksavesPanel";
import { usePanelGroup } from "./panelLayout";
import { SidebarPanel } from "./SidebarPanel";
import { SidebarTree } from "./SidebarTree";
import { useSelectedLogin } from "./selectedLogin";

/** The group's panel keys and titles, in their default order; WPF's "orgs" and "machine" PanelKeys (M.ORCH-T4921). */
const PANELS = [
  { key: "orgs", title: "Organizations" },
  { key: "machines", title: "Machines" },
] as const;

const GRAPH_HEIGHT = 64;

/** The pacing graph pinned under the scrolling body: the selected CLI's login's window, else this machine's first login's;
 * an Ultra login (no 5-hour window) shows its weekly one. */
function PacingGraph() {
  const slice = host.useHostState("sidebar");
  const logins = host.useHostState("logins");
  const { params } = useRoute();
  const tabId = params.tabId;
  const picked = useSelectedLogin();
  const machines = slice?.machines ?? [];
  const selected = tabId
    ? machines.flatMap((machine) => machine.logins).find((login) => login.clis.some((cli) => cli.tabId === tabId))
    : undefined;
  const email = picked ?? (selected ?? machines.find((machine) => machine.isThis)?.logins[0])?.email;
  if (!email) return null;
  const weeklyOnly = cardOf(logins, email)?.weeklyPace.noFiveHourWindow === true;
  return <UsageStrip login={email} height={GRAPH_HEIGHT} weeklyOnly={weeklyOnly} className="orch-code-sidebar__graph" />;
}

/** The Code area's sidebar: the org strip and the machines > logins > CLIs tree, each in its own collapsible, draggable
 * panel (M.ORCH-T4921, WPF's MaPanelGroup), reorderable against each other by their grip. Resources lives inside the
 * Machines panel, under the tree and its Add machine… button (M.ORCH-T4990), so collapsing the whole panel folds them away together (M.ORCH-T4920). No page links
 * (owner, 2026-12-12, M.ORCH-T4908): Home, Variants and Chat are reached by route, and Settings from the menu bar. */
export function CodeSidebar() {
  const orgs = host.useHostState("orgs");
  const { order, isCollapsed, toggleCollapsed, dragPropsFor } = usePanelGroup(PANELS.map((panel) => panel.key));

  const shown = (key: string) => key !== "orgs" || orgs?.hasOrgs === true || !!orgs?.usageCredits;
  // The machines have no panel header of their own (M.ORCH-T5249): each machine folds by its own
  // chevron, so only Organizations is a panel, and with one panel there's nothing to reorder.
  const reorderable = false;

  const panel = (key: string) => {
    const title = PANELS.find((entry) => entry.key === key)?.title ?? key;
    if (!shown(key)) return null;
    if (key === "machines")
      return (
        <section key={key} className="orch-panel orch-panel--grow orch-panel--bare" aria-label="Machines">
          <div className="orch-panel__body">
            <SidebarTree />
          </div>
        </section>
      );
    return (
      <SidebarPanel
        key={key}
        title={title}
        collapsed={isCollapsed(key)}
        onToggleCollapsed={() => {
          toggleCollapsed(key);
        }}
        reorderable={reorderable}
        {...dragPropsFor(key)}
      >
        <OrgStrip />
      </SidebarPanel>
    );
  };

  return (
    <div className="orch-code-sidebar">
      {/* Outside every panel, so collapsing one never silences the notifications or takes Find away (M.ORCH-T5121, T5123). */}
      <WaitingNotifier />
      <TooltipDelaySync />
      <LinkNotifier />
      <NextWaiting />
      <StuckWatcher />
      {/* The top bar (M.ORCH-T5237): Find and Arrange as square buttons, with the cog at its right end. */}
      <div className="orch-topbar" role="toolbar" aria-label="Find and arrange CLIs">
        <AppVersion />
        <FindButton />
        <ArrangeSquare />
      </div>
      <SettingsCog />
      <PinButton />
      <div className="ma-scroll orch-code-sidebar__scroll">
        <HotkeyBanner />
        {order.map((key) => panel(key))}
        <QuicksavesPanel />
      </div>
      <PacingGraph />
      <CliPreview />
      <DoneFeed />
      <UserSettingsHost />
    </div>
  );
}
