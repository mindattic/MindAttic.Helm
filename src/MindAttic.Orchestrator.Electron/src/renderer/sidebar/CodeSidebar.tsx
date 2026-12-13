import { UserSettingsHost } from "./LoginMenu";
import { OrgStrip } from "./OrgStrip";
import { ResourcesPanel } from "./ResourcesPanel";
import { SidebarTree } from "./SidebarTree";

/** The Code area's sidebar: the org strip and the machines > logins > CLIs tree. No page links (owner, 2026-12-12, M.ORCH-T4908):
 * Home, Variants and Chat are reached by route, and Settings from the menu bar. */
export function CodeSidebar() {
  return (
    <>
      <OrgStrip />
      <SidebarTree />
      <ResourcesPanel />
      <UserSettingsHost />
    </>
  );
}
