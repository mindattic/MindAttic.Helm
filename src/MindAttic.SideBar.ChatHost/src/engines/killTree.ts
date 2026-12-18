import { spawn, type ChildProcess } from "node:child_process";

/**
 * Ends `child` and everything under it. A child started with `shell: true` on Windows is cmd.exe, and the program runs under
 * it: ChildProcess.kill() ends only cmd.exe and leaves the program running (M.ORCH-T5431), so Windows uses taskkill /T.
 */
export function killTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/T", "/F", "/PID", String(pid)], { windowsHide: true, stdio: "ignore" }).on("error", () => {
      child.kill();
    });
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}
