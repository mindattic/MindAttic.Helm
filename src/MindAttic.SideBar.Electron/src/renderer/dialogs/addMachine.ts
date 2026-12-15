import type { ResultOf, StateOf } from "@mindattic/electron-bridge/contract";
import type contract from "@mindattic/orchestrator-contract";

type Contract = typeof contract;
export type MeshInvite = ResultOf<Contract, "cmd.mesh.invite">;
export type PendingJoin = StateOf<Contract, "meshJoins">["joins"][number];
type SidebarMachine = StateOf<Contract, "sidebar">["machines"][number];

/** A join approved from the dialog that it follows until the new node is green: its key, NodeId and machine name. */
export interface FollowedJoin {
  readonly id: string;
  readonly nodeId: string;
  readonly machine: string;
}

/** One step of a followed node's arrival: done (green), waiting, or what stands in its way. */
export interface ArrivalStep {
  readonly label: string;
  readonly state: "done" | "waiting" | "problem";
  readonly detail?: string;
}

/** The sidebar's section for a followed join's machine: its key or name matched without case, else its NodeId. */
export function machineOf(
  slice: StateOf<Contract, "sidebar"> | undefined,
  join: FollowedJoin,
): SidebarMachine | undefined {
  const same = (a: string, b: string) => a.length > 0 && a.toLowerCase() === b.toLowerCase();
  return slice?.machines.find(
    (m) => !m.isThis && (same(m.nodeId, join.machine) || same(m.name, join.machine) || same(m.nodeId, join.nodeId)),
  );
}

/** Whether a sidebar machine's problem is a build skew (MeshCompat.NeedsUpdate: "OMNI needs update"). */
const needsUpdate = (problem: string | null) => problem?.toLowerCase().endsWith("needs update") === true;

/**
 * A followed node's arrival in order: approved here, listed in mesh_members (the sidebar shows it), its build current (no
 * "needs update" skew) and its handshake answered (its gateway is online with no problem). Each step waits on the one before.
 */
export function arrivalSteps(machine: SidebarMachine | undefined): readonly ArrivalStep[] {
  const listed = machine !== undefined;
  const buildOk = listed && !needsUpdate(machine.problem);
  const handshakeOk = buildOk && machine.online && machine.problem === null;
  return [
    { label: "Approved here", state: "done" },
    { label: "In mesh_members", state: listed ? "done" : "waiting" },
    {
      label: "Build current",
      state: buildOk ? "done" : listed ? "problem" : "waiting",
      detail: listed && !buildOk ? (machine.problem ?? undefined) : undefined,
    },
    {
      label: "Handshake",
      state: handshakeOk ? "done" : buildOk ? (machine.problem ? "problem" : "waiting") : "waiting",
      detail: buildOk && !handshakeOk ? (machine.problem ?? machine.note ?? undefined) : undefined,
    },
  ];
}

/** True once every step of a followed node is green. */
export const arrived = (steps: readonly ArrivalStep[]): boolean => steps.every((s) => s.state === "done");

/** "lapses 14:32" from an ISO time, or "" when there is none or it doesn't parse. */
export function lapses(iso: string | null | undefined): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return `lapses ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

/** Whether a failed invite's message says this machine holds no issuer or root yet, so Found a new mesh here can help. */
export const offersFound = (invite: MeshInvite | undefined): boolean =>
  invite !== undefined && !invite.ok && /--found|no (mesh )?(issuer|root)/i.test(invite.message);

/** The Machines panel's button: "Add machine…", with how many joins wait when any do. */
export const addMachineLabel = (waiting: number): string =>
  waiting > 0 ? `Add machine… (${String(waiting)} waiting)` : "Add machine…";
