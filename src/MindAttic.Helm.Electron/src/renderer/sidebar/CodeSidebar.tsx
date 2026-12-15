import { host } from "../host";
import { TooltipDelaySync } from "../tooltips/TooltipDelay";
import { ArrangeSquare, SavedLayouts } from "./ArrangeStrip";
import { FindButton } from "./CliFinder";
import { CliPreview } from "./CliPreview";
import { SettingsCog } from "./SettingsCog";
import { SlideSettingsPanel } from "./SlideSettingsPanel";
import { DoneFeed } from "./DoneFeed";
import { HotkeyBanner } from "./HotkeyBanner";
import { StuckWatcher } from "./StuckWatcher";
import { WaitingNotifier } from "./WaitingNotifier";
import { LinkNotifier } from "./LinkNotifier";
import { NextWaiting } from "./NextWaiting";
import { UserSettingsHost } from "./LoginMenu";
import { OrgStrip } from "./OrgStrip";
import { usePanelGroup } from "./panelLayout";
import { SidebarPanel } from "./SidebarPanel";
import { SidebarTree } from "./SidebarTree";

/** The group's panel keys and titles, in their default order; WPF's "orgs" and "machine" PanelKeys (M.ORCH-T4921). */
const PANELS = [
  { key: "orgs", title: "Organizations" },
  { key: "machines", title: "Machines" },
] as const;

/** The Code area's sidebar: the org strip and the machines > logins > CLIs tree, each in its own collapsible, draggable
 * panel (M.ORCH-T4921, WPF's MaPanelGroup), reorderable against each other by their grip. Resources lives inside the
 * Machines panel, under the tree and its Add machine… button (M.ORCH-T4990), so collapsing the whole panel folds them away together (M.ORCH-T4920). No page links
 * (owner, 2026-12-12, M.ORCH-T4908): Home, Variants and Chat are reached by route, and Settings from the menu bar. */
export function CodeSidebar() {
  const orgs = host.useHostState("orgs");
  const { order, isCollapsed, toggleCollapsed, dragPropsFor } = usePanelGroup(PANELS.map((panel) => panel.key));

  const shown = (key: string) => key !== "orgs" || orgs?.hasOrgs === true;
  const reorderable = order.filter(shown).length > 1;

  const panel = (key: string) => {
    const title = PANELS.find((entry) => entry.key === key)?.title ?? key;
    if (!shown(key)) return null;
    return (
      <SidebarPanel
        key={key}
        title={title}
        collapsed={isCollapsed(key)}
        onToggleCollapsed={() => {
          toggleCollapsed(key);
        }}
        className={key === "machines" ? "orch-panel--grow" : undefined}
        reorderable={reorderable}
        {...dragPropsFor(key)}
      >
        {key === "orgs" ? (
          <OrgStrip />
        ) : (
          // M.ORCH-T5117: Resources moved inside this machine's listing in the tree, and Add machine… is shuttered while Helm is
          // scaled down to the slide-in tree (both components are kept for when they come back).
          <>
            <SavedLayouts />
            <SidebarTree />
          </>
        )}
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
        <FindButton />
        <ArrangeSquare />
      </div>
      <SettingsCog />
      <HotkeyBanner />
      {order.map((key) => panel(key))}
      <CliPreview />
      <DoneFeed />
      <SlideSettingsPanel />
      <UserSettingsHost />
    </div>
  );
}
