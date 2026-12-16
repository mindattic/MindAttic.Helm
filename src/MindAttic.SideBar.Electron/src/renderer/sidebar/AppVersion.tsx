import { ContextMenu, toast, type MenuItem } from "@mindattic/electron-react";
import { useEffect, useState } from "react";
import { host } from "../host";
import { orchestratorNative } from "../native";
import { appVersionLabel } from "./versionLabel";

/**
 * The top bar's upper left (M.ORCH-T5268): "SideBar v196", the version this window runs, so a glance says which build is up.
 * A dev run (unpackaged) says "SideBar dev"; nothing before Main answers, or outside Electron. Right-click (M.ORCH-T5300):
 * Redeploy puts the newest build in place (the repo's run.ps1 -Redeploy -RunRelease, in its own window), Exit closes SideBar.
 */
export function AppVersion() {
  const [label, setLabel] = useState<string | undefined>(undefined);
  const redeploy = host.useHostCall("cmd.sidebar.redeploy").call;
  useEffect(() => {
    let live = true;
    void orchestratorNative()
      ?.appBuild?.()
      .then((build) => {
        if (live) setLabel(appVersionLabel(build));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!label) return null;
  const items: MenuItem[] = [
    {
      id: "app.redeploy",
      label: "Redeploy",
      onSelect: () => {
        void redeploy({}).then((why) => {
          if (why) toast({ kind: "warning", title: "Couldn't redeploy", message: why });
          else toast({ kind: "info", title: "Redeploying", message: "The newest build replaces this one; SideBar restarts when it's in." });
        });
      },
    },
    {
      id: "app.exit",
      label: "Exit",
      onSelect: () => {
        void orchestratorNative()?.exitApp?.();
      },
    },
  ];
  return (
    <ContextMenu native className="orch-topbar__version" items={items} label="SideBar" title="Right-click: Redeploy or Exit">
      <span data-testid="app-version">{label}</span>
    </ContextMenu>
  );
}
