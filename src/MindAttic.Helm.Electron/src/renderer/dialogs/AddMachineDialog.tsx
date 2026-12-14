import { Button, Modal, toast } from "@mindattic/electron-react";
import { useEffect, useState } from "react";
import { host } from "../host";
import "./addMachine.css";
import {
  addMachineLabel,
  arrivalSteps,
  arrived,
  lapses,
  machineOf,
  offersFound,
  type FollowedJoin,
  type MeshInvite,
  type PendingJoin,
} from "./addMachine";

/** A line to copy: shown in a monospace box with its own Copy button. */
function CopyLine({ label, text }: { readonly label: string; readonly text: string }) {
  const copy = () => {
    void navigator.clipboard.writeText(text).then(
      () => {
        toast({ kind: "success", message: `${label} copied.` });
      },
      () => {
        toast({ kind: "warning", message: `Couldn't copy the ${label.toLowerCase()}; select it and copy it by hand.` });
      },
    );
  };
  return (
    <div className="orch-addmachine__line">
      <div className="orch-addmachine__line-head">
        <span className="orch-addmachine__label">{label}</span>
        <Button size="sm" onClick={copy} title={`Copy the ${label.toLowerCase()} to the clipboard`}>
          Copy
        </Button>
      </div>
      <code className="orch-addmachine__code" data-testid={`addmachine-${label.toLowerCase().replace(/\s+/g, "-")}`}>
        {text}
      </code>
    </div>
  );
}

/** A waiting join: what it asks, from where, until when, with Approve and Refuse. */
function JoinRow({
  join,
  busy,
  onAnswer,
}: {
  readonly join: PendingJoin;
  readonly busy: boolean;
  readonly onAnswer: (join: PendingJoin, approve: boolean) => void;
}) {
  return (
    <li className="orch-addmachine__join" data-testid="addmachine-join">
      <div className="orch-addmachine__join-text">
        <span className="orch-addmachine__join-name">{join.machine}</span>
        <span className="orch-addmachine__muted">
          {[join.user, join.os, join.source].filter(Boolean).join(" · ")} {lapses(join.expires)}
        </span>
        <span className="orch-addmachine__muted" title={join.nodeId}>
          {join.text}
        </span>
      </div>
      <div className="orch-addmachine__join-actions">
        <Button
          size="sm"
          disabled={busy}
          onClick={() => {
            onAnswer(join, false);
          }}
        >
          Refuse
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={busy}
          title="Signs its node certificate (orchestrator mesh approve), which the new PC then collects"
          onClick={() => {
            onAnswer(join, true);
          }}
        >
          Approve
        </Button>
      </div>
    </li>
  );
}

/** A node approved here, followed through mesh_members until its build and handshake are green. */
function Arrival({ join }: { readonly join: FollowedJoin }) {
  const sidebar = host.useHostState("sidebar");
  const steps = arrivalSteps(machineOf(sidebar, join));
  const done = arrived(steps);
  return (
    <li className="orch-addmachine__arrival" data-testid="addmachine-arrival">
      <span className="orch-addmachine__join-name">
        {join.machine}
        {done ? " joined" : ""}
      </span>
      <ol className="orch-addmachine__steps">
        {steps.map((step) => (
          <li
            key={step.label}
            className={`orch-addmachine__step orch-addmachine__step--${step.state}`}
            title={step.detail}
          >
            <span className="orch-addmachine__dot" aria-hidden="true" />
            {step.label}
            {step.detail ? <span className="orch-addmachine__muted"> {step.detail}</span> : null}
          </li>
        ))}
      </ol>
    </li>
  );
}

/**
 * Add machine (M.ORCH-T4990): mints a one-time join code here (cmd.mesh.invite) and shows it with the setup line the new PC
 * pastes into PowerShell, exactly as the command returns it; lists the machines waiting on this node's codes (the meshJoins
 * slice) with Approve and Refuse (cmd.mesh.approve/refuse); then follows each node approved here in the sidebar's mesh read
 * until it is in mesh_members with its build current and its handshake answered. Nothing joins until it is approved.
 */
export function AddMachineDialog({ onClose }: { readonly onClose: () => void }) {
  const invite = host.useHostCall("cmd.mesh.invite");
  const approve = host.useHostCall("cmd.mesh.approve");
  const refuse = host.useHostCall("cmd.mesh.refuse");
  const joins = host.useHostState("meshJoins")?.joins ?? [];
  const [code, setCode] = useState<MeshInvite | undefined>(undefined);
  const [answering, setAnswering] = useState<string | undefined>(undefined);
  const [followed, setFollowed] = useState<readonly FollowedJoin[]>([]);

  const mint = async (found: boolean) => {
    const result = await invite.call(found ? { found: true } : {});
    if (result) setCode(result);
  };
  useEffect(() => {
    void invite.call({}).then((result) => {
      if (result) setCode(result);
    });
    // A code is minted once per opening; New code mints another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const answer = async (join: PendingJoin, yes: boolean) => {
    setAnswering(join.id);
    try {
      const said = await (yes ? approve : refuse).call({ key: join.id });
      if (!said) return;
      toast({ kind: said.ok ? "success" : "warning", message: said.message });
      if (said.ok && yes)
        setFollowed((was) => [
          ...was.filter((f) => f.id !== join.id),
          { id: join.id, nodeId: join.nodeId, machine: join.machine },
        ]);
    } finally {
      setAnswering(undefined);
    }
  };

  const failed = invite.error?.message;
  return (
    <Modal
      open
      title="Add machine"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <Button
            disabled={invite.loading}
            onClick={() => void mint(false)}
            title="Mints another one-time join code (orchestrator mesh invite)"
          >
            New code
          </Button>
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="orch-addmachine" data-testid="add-machine-dialog">
        <section className="orch-addmachine__section">
          {invite.loading && !code ? <p className="orch-addmachine__muted">Minting a join code…</p> : null}
          {failed ? <p className="orch-addmachine__problem">{failed}</p> : null}
          {code && !code.ok ? (
            <div className="orch-addmachine__line-head">
              <p className="orch-addmachine__problem">{code.message}</p>
              {offersFound(code) ? (
                <Button
                  size="sm"
                  disabled={invite.loading}
                  title="Founds a new mesh with this machine as its issuer and first node (mesh invite --found)"
                  onClick={() => void mint(true)}
                >
                  Found a mesh here
                </Button>
              ) : null}
            </div>
          ) : null}
          {code?.ok ? (
            <>
              <p className="orch-addmachine__muted">
                On the new PC, paste the setup line into PowerShell. It installs MindAttic there and asks to join
                through {code.via}; approve it below once it shows up. {code.message}
              </p>
              <CopyLine label="Join code" text={code.code} />
              <CopyLine label="Setup line" text={code.setup} />
              {code.join ? <CopyLine label="Join line" text={code.join} /> : null}
            </>
          ) : null}
        </section>

        <section className="orch-addmachine__section">
          <h3 className="orch-addmachine__heading">Waiting to join</h3>
          {joins.length === 0 ? (
            <p className="orch-addmachine__muted">No machine is waiting on this node&apos;s codes yet.</p>
          ) : (
            <ul className="orch-addmachine__list">
              {joins.map((join) => (
                <JoinRow
                  key={join.id}
                  join={join}
                  busy={answering !== undefined}
                  onAnswer={(j, yes) => void answer(j, yes)}
                />
              ))}
            </ul>
          )}
        </section>

        {followed.length > 0 ? (
          <section className="orch-addmachine__section">
            <h3 className="orch-addmachine__heading">Joining</h3>
            <ul className="orch-addmachine__list">
              {followed.map((join) => (
                <Arrival key={join.id} join={join} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </Modal>
  );
}

/** The Machines panel's Add machine… button, with how many joins wait; it opens the dialog. */
export function AddMachineButton() {
  const waiting = host.useHostState("meshJoins")?.joins.length ?? 0;
  const [open, setOpen] = useState(false);
  return (
    <div className="orch-addmachine__open">
      <Button
        size="sm"
        variant={waiting > 0 ? "primary" : "default"}
        title="Mint a join code for a new PC and approve it when it asks"
        onClick={() => {
          setOpen(true);
        }}
      >
        {addMachineLabel(waiting)}
      </Button>
      {open ? (
        <AddMachineDialog
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
