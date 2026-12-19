import type { KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from "react";
import { host } from "../../host";
import { openCommitProjectDialog } from "../../dialogs/CommitProjectsDialog";
import { allocateAction, allocateOf, paceCliOf, pacingAction } from "../../pacing/pacing";
import { WalkerIcon } from "../icons";
import { allocateMark, goalMark, paceMark, uncommittedMark, type Mark } from "../cliMarks";

/** Keeps a press on a mark from reaching the row (which would bring the CLI's window forward). */
const hold = (event: MouseEvent | PointerEvent | KeyboardEvent) => {
  event.stopPropagation();
};

function MarkChip({ mark, icon, onClick }: { readonly mark: Mark; readonly icon?: ReactNode; readonly onClick?: () => void }) {
  const className = `orch-state-chip orch-state-chip--${mark.tone}`;
  if (!onClick)
    return (
      <span className={className} title={mark.tip} role="note" aria-label={`${mark.text}: ${mark.tip}`}>
        {icon ?? mark.text}
      </span>
    );
  return (
    <button
      type="button"
      className={className}
      title={mark.tip}
      aria-label={mark.tip}
      onMouseDown={hold}
      onPointerDown={hold}
      onKeyDown={hold}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      {icon ?? mark.text}
    </button>
  );
}

/**
 * A CLI row's state marks (M.ORCH-T5309): pacing (on, held and why, or off), /allocate (a click turns it on or off for this CLI),
 * its /goal, and how many files its repo has uncommitted (a click opens Commit for that repo). Each says itself in its tip.
 */
export function CliStateMarks({
  tabId,
  email,
  heldText,
}: {
  readonly tabId: string;
  readonly email: string;
  readonly heldText?: string | null;
}) {
  const unattended = host.useHostState("unattended");
  const tabs = host.useHostState("tabs");
  const repos = host.useHostState("repos");
  const setAllocate = host.useHostCall("cmd.allocate.set");
  const setPacing = host.useHostCall("cmd.pacing.set");
  const tab = tabs?.logins.flatMap((login) => login.tabs).find((entry) => entry.id === tabId);
  const login = unattended?.logins.find((l) => l.email.toLowerCase() === email.toLowerCase());
  const allocation = allocateOf(unattended, tabId);
  const paceCli = paceCliOf(unattended, tabId);
  const pace = paceMark(unattended, login, heldText, paceCli);
  // M.ORCH-T5466: a click turns this CLI's own /pacing off, a second click on again; another machine's CLI is its own node's.
  const paceClick = pace && !paceCli?.node && (paceCli || /^adopt-\d+$/i.test(tabId)) ? pacingAction(tabId, paceCli?.unthrottled ?? false) : undefined;
  const alloc = allocation
    ? allocateMark(allocation.allocate, allocation.allocateRepos, unattended?.allocateOn ?? false)
    : undefined;
  const goal = goalMark(tab?.goal);
  const repo = tab?.repo;
  const uncommitted = uncommittedMark(repo, repos?.repos.find((r) => r.name === repo)?.uncommitted);
  return (
    <>
      {pace && (
        <MarkChip
          mark={paceClick ? { ...pace, tip: `${pace.tip} · ${paceClick.label}` } : pace}
          icon={<WalkerIcon upright={pace.tone === "on"} />}
          onClick={
            paceClick
              ? () => {
                  void setPacing.call(paceClick.params);
                }
              : undefined
          }
        />
      )}
      {alloc && allocation && (
        <MarkChip
          mark={alloc}
          onClick={() => {
            void setAllocate.call(allocateAction(allocation).params);
          }}
        />
      )}
      {goal && <MarkChip mark={goal} />}
      {uncommitted && repo && (
        <MarkChip
          mark={uncommitted}
          onClick={() => {
            openCommitProjectDialog(repo);
          }}
        />
      )}
    </>
  );
}
