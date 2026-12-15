import { useEffect, useState } from "react";
import { orchestratorNative } from "../native";
import { appVersionLabel } from "./versionLabel";

/**
 * The top bar's upper left (M.ORCH-T5268): "SideBar v196", the version this window runs, so a glance says which build is up.
 * A dev run (unpackaged) says "SideBar dev"; nothing before Main answers, or outside Electron.
 */
export function AppVersion() {
  const [label, setLabel] = useState<string | undefined>(undefined);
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
  return (
    <span className="orch-topbar__version" data-testid="app-version">
      {label}
    </span>
  );
}
