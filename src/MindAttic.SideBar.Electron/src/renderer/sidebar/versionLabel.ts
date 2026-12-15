import type { AppBuild } from "../../shared/appBuild";

/** What the top bar's upper left says (M.ORCH-T5268): "SideBar v196" for a release, "SideBar dev" for a dev run. */
export const appVersionLabel = (build: AppBuild): string => `SideBar ${build.version ?? "dev"}`;
