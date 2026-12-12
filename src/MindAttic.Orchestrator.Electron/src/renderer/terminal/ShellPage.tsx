import { Badge, Button } from "@mindattic/electron-react";
import { Terminal as Screen } from "@xterm/xterm";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { TermConnection, type TermState } from "./termConnection";
import { describe } from "./TerminalPage";
import "./shell.css";

/** The size the shell's screen is kept at: wide enough that little wraps, tall enough for a full-screen program. */
const SHELL_COLS = 160;
const SHELL_ROWS = 40;
const SHELL_SCROLLBACK = 5000;
/** How many sent lines Up and Down step back through. */
const HISTORY = 200;
/** How close to the bottom, in pixels, still counts as following the output. */
const FOLLOW_PX = 24;

export interface ShellPageProps {
  /** The TermHost session: the tab's id in the tabs slice. */
  readonly sessionId: string;
  readonly title: string;
}

/**
 * `screen`'s scrollback and screen as plain text, a wrapped row joined to the row it continues and the blank rows after the
 * last written one left out.
 */
export function screenText(screen: Pick<Screen, "buffer">): string {
  const buffer = screen.buffer.active;
  const lines: string[] = [];
  for (let y = 0; y < buffer.length; y++) {
    const line = buffer.getLine(y);
    if (!line) continue;
    const text = line.translateToString(true);
    const last = lines.at(-1);
    if (line.isWrapped && last !== undefined) lines[lines.length - 1] = last + text;
    else lines.push(text);
  }
  while (lines.length > 0 && lines.at(-1) === "") lines.pop();
  return lines.join("\n");
}

/**
 * A shell (a raw command line, M.ORCH-T4889) as text, not a terminal: its TermHost session's output kept by an xterm that is
 * never drawn, so cursor moves and redraws land where the shell put them, shown as plain selectable text that follows the
 * end while scrolled there, with one input line under it. Enter sends the line, Up and Down step through what was sent, and
 * Ctrl+C with nothing selected interrupts.
 */
export function ShellPage({ sessionId, title }: ShellPageProps) {
  const [text, setText] = useState("");
  const [state, setState] = useState<TermState>({ kind: "connecting", attempt: 0 });
  const [line, setLine] = useState("");
  const connection = useRef<TermConnection | undefined>(undefined);
  const output = useRef<HTMLPreElement>(null);
  const following = useRef(true);
  const sent = useRef<string[]>([]);
  /** Where Up and Down are in `sent`: its length when on the line being typed. */
  const back = useRef(0);

  useEffect(() => {
    const screen = new Screen({ cols: SHELL_COLS, rows: SHELL_ROWS, scrollback: SHELL_SCROLLBACK });
    let frame = 0;
    const redraw = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        setText(screenText(screen));
      });
    };
    const live = new TermConnection(sessionId, { cols: SHELL_COLS, rows: SHELL_ROWS }, {
      output: (data) => {
        screen.write(data, redraw);
      },
      attached: () => {
        screen.reset();
        redraw();
      },
      // Another viewer's size: the shell draws for it, so the screen takes it too.
      hostText: (message) => {
        if (message.type === "resize" && message.cols > 0 && message.rows > 0 && (message.cols !== screen.cols || message.rows !== screen.rows))
          screen.resize(message.cols, message.rows);
      },
      state: setState,
    });
    connection.current = live;
    return () => {
      live.close();
      cancelAnimationFrame(frame);
      screen.dispose();
      connection.current = undefined;
    };
  }, [sessionId]);

  useLayoutEffect(() => {
    const element = output.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [text]);

  const send = (data: string): boolean => connection.current?.sendInput(data) ?? false;

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (!send(line + "\r")) return;
      if (line.trim() !== "" && sent.current.at(-1) !== line) sent.current = [...sent.current, line].slice(-HISTORY);
      back.current = sent.current.length;
      following.current = true;
      setLine("");
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const next = Math.max(0, Math.min(sent.current.length, back.current + (event.key === "ArrowUp" ? -1 : 1)));
      back.current = next;
      setLine(sent.current[next] ?? "");
    } else if (event.key === "c" && event.ctrlKey && !event.shiftKey && !event.altKey) {
      const input = event.currentTarget;
      if (input.selectionStart !== input.selectionEnd) return;
      event.preventDefault();
      send("\u0003");
      setLine("");
    }
  };

  const status = describe(state);
  const exited = state.kind === "exited";
  return (
    <div className="orch-shell-page">
      {status && (
        <div className="orch-terminal-page__status" role="status">
          <Badge kind={status.kind}>{status.text}</Badge>
          {(exited || state.kind === "waiting") && (
            <Button size="sm" onClick={() => connection.current?.reconnect()}>
              Reconnect
            </Button>
          )}
        </div>
      )}
      <div className="orch-terminal-page__bar">
        <Button size="sm" title="Interrupt what the shell is running (Ctrl+C)" disabled={state.kind !== "open"} onClick={() => send("\u0003")}>
          Interrupt
        </Button>
      </div>
      <pre
        ref={output}
        className="orch-shell-page__output"
        aria-label={`${title} output`}
        aria-live="polite"
        onScroll={(event) => {
          const element = event.currentTarget;
          following.current = element.scrollHeight - element.scrollTop - element.clientHeight < FOLLOW_PX;
        }}
      >
        {text}
      </pre>
      <input
        className="orch-shell-page__input"
        aria-label={`${title} input`}
        placeholder={exited ? "The shell has exited." : "Type a command and press Enter"}
        spellCheck={false}
        autoComplete="off"
        autoFocus
        disabled={exited}
        value={line}
        onChange={(event) => {
          setLine(event.target.value);
        }}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
