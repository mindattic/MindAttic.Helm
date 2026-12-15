import { useEffect, useState } from "react";
import { host } from "../host";
import { PEEK_DELAY_MS, useHoveredCli } from "./hoverPreview";
import { doingBySession } from "./cliActivity";

/**
 * The hover preview (M.ORCH-T5127, the Legion panel's sixth pick): at the sidebar's foot, the last screen lines of the CLI the
 * pointer rests on in the tree, or the one Find highlights, read once from its TermHost (cmd.cli.peek) after a short rest. It
 * draws nothing while no CLI is hovered.
 */
export function CliPreview() {
  const tabId = useHoveredCli();
  const peek = host.useHostCall("cmd.cli.peek");
  const activity = host.useHostState("activity")?.rows;
  const machines = host.useHostState("sidebar")?.machines;
  const live = (machines ?? []).some((machine) =>
    machine.logins.some((login) => login.clis.some((cli) => cli.tabId === tabId)),
  );
  const [shown, setShown] = useState<{ readonly tabId: string; readonly lines: readonly string[] } | undefined>(
    undefined,
  );

  useEffect(() => {
    if (tabId === undefined) return;
    let current = true;
    const timer = setTimeout(() => {
      void peek.call({ tabId }).then((lines) => {
        if (current && Array.isArray(lines)) setShown({ tabId, lines });
      });
    }, PEEK_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // peek is a stable host call; only the hovered CLI starts a read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId]);

  // A CLI that has gone (stopped while its row was hovered) shows no preview (review fix, M.ORCH-T5129).
  if (tabId === undefined || shown?.tabId !== tabId || !live) return null;
  return (
    <section className="orch-preview" aria-label="The hovered CLI's last lines" aria-live="polite">
      {doing(activity, tabId)}
      {shown.lines.length === 0 ? (
        <div className="orch-preview__empty">Nothing on its screen yet</div>
      ) : (
        <pre className="orch-preview__lines">{shown.lines.join("\n")}</pre>
      )}
    </section>
  );
}

/** What the hovered CLI is doing (M.ORCH-T5129), over its lines, when the live activity names it. */
function doing(rows: readonly { readonly sessionId: string; readonly summary: string }[] | undefined, tabId: string) {
  const summary = doingBySession(rows ?? []).get(tabId);
  return summary ? <div className="orch-preview__doing">{summary}</div> : null;
}
