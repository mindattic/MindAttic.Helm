import { Badge } from "@mindattic/electron-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { SLIDE_IN_EVENT } from "../../shared/slide";
import { host } from "../host";
import { tabStatusKind, tabStatusOf } from "../theme/variants";
import { FIND_LIMIT, findableClis, findClis, findHeading, type FoundCli } from "./finder";
import { useFocusMode } from "./focusMode";

/**
 * The slide-in sidebar's Find (M.ORCH-T5121): it takes the keyboard each time the sidebar slides in. With nothing typed it
 * lists the CLIs waiting on you, across every person; typing narrows every CLI here by repo or person. Enter (or a click)
 * brings the highlighted CLI's window forward (Shift+Enter: alone, every other CLI window minimised), the arrows move the
 * highlight, and with nothing typed 1-9 pick one straight away. The sidebar slides away once the CLI's window takes the focus.
 */
export function CliFinder() {
  const machines = host.useHostState("sidebar")?.machines;
  const focusWindow = host.useHostCall("cmd.cli.focus");
  const focusMode = useFocusMode();
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const all = useMemo(() => findableClis(machines), [machines]);
  const found = useMemo(() => findClis(all, query), [all, query]);
  const at = Math.min(highlight, Math.max(0, found.length - 1));

  useEffect(() => {
    const slidIn = () => {
      setQuery("");
      setHighlight(0);
      input.current?.focus();
    };
    globalThis.addEventListener(SLIDE_IN_EVENT, slidIn);
    return () => {
      globalThis.removeEventListener(SLIDE_IN_EVENT, slidIn);
    };
  }, []);

  const bring = (cli: FoundCli | undefined) => {
    if (cli) void focusWindow.call({ tabId: cli.tabId });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlight(found.length === 0 ? 0 : (at + step + found.length) % found.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const cli = found[at];
      // Shift+Enter: focus mode, that CLI alone with every other CLI window minimised (M.ORCH-T5125).
      if (event.shiftKey && cli) void focusMode(cli.tabId, cli.title);
      else bring(cli);
    } else if (query === "" && /^[1-9]$/.test(event.key)) {
      event.preventDefault();
      bring(found[Number(event.key) - 1]);
    }
  };

  return (
    <div className="orch-finder" role="search">
      <input
        ref={input}
        className="orch-finder__input"
        type="search"
        placeholder="Find a CLI by repo or person"
        aria-label="Find a CLI by repo or person"
        aria-controls="orch-finder-list"
        value={query}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          setQuery(event.target.value);
          setHighlight(0);
        }}
        onKeyDown={onKeyDown}
      />
      <div className="orch-finder__heading" aria-live="polite">
        {findHeading(query, found, all)}
      </div>
      {found.length > 0 && (
        <ul id="orch-finder-list" className="orch-finder__list" role="listbox" aria-label="CLIs found">
          {found.slice(0, FIND_LIMIT).map((cli, i) => {
            const status = tabStatusOf(cli.status);
            return (
              <li key={cli.tabId} role="option" aria-selected={i === at}>
                <button
                  type="button"
                  className={`orch-finder__item${i === at ? " orch-finder__item--at" : ""}`}
                  title={cli.asking ?? undefined}
                  onMouseEnter={() => {
                    setHighlight(i);
                  }}
                  onClick={() => {
                    bring(cli);
                  }}
                >
                  <span className="orch-finder__key">{query === "" ? String(i + 1) : ""}</span>
                  {status ? <Badge kind={tabStatusKind(status)} /> : <span className="orch-finder__nostatus" />}
                  <span className="orch-finder__text">
                    <span className="orch-finder__title">{cli.title}</span>
                    <span className="orch-finder__person">{cli.person}</span>
                    {cli.asking && <span className="orch-finder__asking">{cli.asking}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
