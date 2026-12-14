import { Badge, Button, confirm, toast, usePlatform, type BadgeKind } from "@mindattic/electron-react";
import { Terminal as Screen } from "@xterm/xterm";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { routePath } from "../../shared/deeplink";
import { TermCloseCode } from "../../shared/termWire";
import { openRoute } from "../app/routes";
import { host } from "../host";
import { orchestratorNative } from "../native";
import { registerShownTerminal } from "../shell/shownTerminal";
import { linkPieces, runStyle, screenRows, type KeyedRow, type ScreenRow } from "./screenHtml";
import { TermConnection, type TermState } from "./termConnection";
import { droppedPathsText, pastedLineCount, pasteNeedsConfirm, pastePayload } from "./termRules";
import { chartHeightFor } from "./usageChart";
import { UsageStrip } from "./UsageStrip";
import "./terminal.css";
import "./shell.css";

/** The size the session's screen starts at, until the page has measured how many cells its output area holds. */
const SCREEN_COLS = 160;
const SCREEN_ROWS = 40;
/** The smallest size the page asks the CLI for, however narrow the window. */
const MIN_COLS = 40;
const MIN_ROWS = 10;
/** How long the page's size must hold before the CLI is told it changed, so dragging a window edge doesn't flood it. */
const RESIZE_SETTLE_MS = 150;
const SCREEN_SCROLLBACK = 5000;
/** How many sent lines Up and Down step back through while the input line has text. */
const HISTORY = 200;
/** How close to the bottom, in pixels, still counts as following the output. */
const FOLLOW_PX = 24;

/** What Open as chat does (cmd.cli.toChat, M.ORCH-T4857). */
const TO_CHAT_TIP = "Close this CLI and reopen its Claude session as a chat: formatted replies, and a composer that takes text, images and files";

/** What Restart session does (cmd.tab.restart, M.ORCH-T4045). */
const RESTART_TIP = "Restart this CLI on the same login, resuming the same session at its next idle point";

export interface BridgePageProps {
  /** The TermHost session: the tab's id in the tabs slice. */
  readonly sessionId: string;
  readonly title: string;
  /** The login the CLI runs on: its usage line shows under it. "" for none. */
  readonly login: string;
  /** A raw command line (M.ORCH-T4889): no session to open as a chat or restart, no login's usage. */
  readonly shell?: boolean;
  /** Another machine's CLI seen here: its own UI shows its window, so there is no Show CLI. */
  readonly remote?: boolean;
}

/** What Show CLI does (cmd.cli.visible, M.ORCH-T4895). */
const SHOW_TIP = "Open the CLI itself in its own window; it keeps running headless, and Hide CLI closes the window again";

/** How far up from the last written line a CLI's input box and status lines can reach. */
const CHROME_LINES = 15;

/** Box-drawing characters a CLI draws its input box and rules with. */
const BOX = /[\u2500-\u257f]/gu;

/** Whether `line` is a rule or a box edge: at least ten characters, nearly all of them box-drawing ones. */
export function isRule(line: string): boolean {
  const text = line.replace(/\s/g, "");
  if (text.length < 10) return false;
  return (text.match(BOX)?.length ?? 0) >= text.length * 0.9;
}

/**
 * Where a CLI's own chrome starts in `lines` (its trailing blanks gone): among the rules and box edges in the last
 * {@link CHROME_LINES} lines, the second-last, since a TUI such as Claude Code draws its input box between its last two (a
 * rule above and below the prompt, or a box's top and bottom edges), with its hints and status under it; a rule in the
 * content above stays. The last one when there is only one; the length of `lines` when there is none, so a shell or a plain
 * CLI keeps everything.
 */
export function chromeStart(lines: readonly string[]): number {
  const rules: number[] = [];
  for (let i = Math.max(0, lines.length - CHROME_LINES); i < lines.length; i++) if (isRule(lines[i] ?? "")) rules.push(i);
  return rules.at(-2) ?? rules.at(-1) ?? lines.length;
}

/** What the page measures a cell by: its width over this many characters, its height as one row. */
const MEASURE_TEXT = "MMMMMMMMMM";

/** `rows` without the CLI's own input box and what's under it (M.ORCH-T4899, {@link chromeStart}), trailing blanks gone. */
export function contentRows(rows: readonly KeyedRow[]): KeyedRow[] {
  const kept = rows.slice(0, chromeStart(rows.map((r) => r.row.text)));
  while (kept.length > 0 && (kept.at(-1)?.row.text ?? "") === "") kept.pop();
  return kept;
}

/** One terminal row as HTML: its runs styled as the CLI drew them, each URL in them a link that opens in the browser. */
const Row = memo(function Row({ row }: { readonly row: ScreenRow }) {
  return (
    <div className="orch-cli-screen__row">
      {row.runs.map((run, i) => (
        <span key={i} style={runStyle(run)}>
          {linkPieces(run.text).map((piece, j) =>
            piece.href ? (
              <a key={j} href={piece.href} target="_blank" rel="noreferrer" title={piece.href}>
                {piece.text}
              </a>
            ) : (
              piece.text
            ),
          )}
        </span>
      ))}
    </div>
  );
});

/**
 * The bytes a key sends straight to the CLI while the input line is empty (M.ORCH-T4890), so its menus, prompts and history
 * answer as in a terminal: arrows (in application cursor mode when the CLI asked for it), Esc, Tab and Shift+Tab, Enter,
 * Backspace, Delete, Home, End, Page Up and Page Down. Undefined for any other key, which types into the line.
 */
export function passthroughKey(key: string, shift: boolean, applicationCursor: boolean): string | undefined {
  const cursor = applicationCursor ? "\u001bO" : "\u001b[";
  switch (key) {
    case "ArrowUp":
      return `${cursor}A`;
    case "ArrowDown":
      return `${cursor}B`;
    case "ArrowRight":
      return `${cursor}C`;
    case "ArrowLeft":
      return `${cursor}D`;
    case "Home":
      return `${cursor}H`;
    case "End":
      return `${cursor}F`;
    case "Escape":
      return "\u001b";
    case "Tab":
      return shift ? "\u001b[Z" : "\t";
    case "Enter":
      return "\r";
    case "Backspace":
      return "\u007f";
    case "Delete":
      return "\u001b[3~";
    case "PageUp":
      return "\u001b[5~";
    case "PageDown":
      return "\u001b[6~";
    default:
      return undefined;
  }
}

/**
 * A TermHost CLI through the two-lane bridge (M.ORCH-T4890), never a drawn terminal: the lane out is the session's output,
 * kept by an xterm that is never drawn so cursor moves and redraws land where the CLI put them, shown as plain selectable
 * text that follows the end while scrolled there; the lane in is one input line. Enter sends the line; with the line empty,
 * arrows, Esc, Tab, Enter and the editing keys go to the CLI as they are, so its menus answer; Up and Down step through what
 * was sent while the line has text; Ctrl+C with nothing selected interrupts. A paste of several lines goes as the CLI takes
 * it (bracketed, or confirmed when each line would press Enter), and dropped files type their paths. Serves every frontend
 * (Electron, Tauri, MAUI, the WPF shell) and every node's sessions, a shell's (M.ORCH-T4889) included.
 */
export function BridgePage({ sessionId, title, login, shell = false, remote = false }: BridgePageProps) {
  const platform = usePlatform();
  const visibility = host.useHostCall("cmd.cli.visible");
  const pasteImage = host.useHostCall("cmd.term.pasteImage");
  const [asked, setShown] = useState(false);
  // The tabs slice's window state (M.ORCH-T4983) wins over the page's own last answer, so a window opened or closed from the
  // sidebar, another node or the CLI itself shows here at once.
  const tabs = host.useHostState("tabs");
  const sliceShown = tabs?.logins.flatMap((entry) => entry.tabs).find((tab) => tab.id === sessionId)?.windowShown;
  const shown = !remote && (sliceShown ?? asked);
  /** While the CLI's own window is open the page only watches (M.ORCH-T4984): the window has the CLI's keyboard. */
  const readOnly = shown;
  const readOnlyNow = useRef(readOnly);
  useEffect(() => {
    readOnlyNow.current = readOnly;
  }, [readOnly]);
  const restart = host.useHostCall("cmd.tab.restart");
  const toChat = host.useHostCall("cmd.cli.toChat");
  const [rows, setRows] = useState<readonly KeyedRow[]>([]);
  const [state, setState] = useState<TermState>({ kind: "connecting", attempt: 0 });
  const [line, setLine] = useState("");
  const [chartHeight, setChartHeight] = useState(0);
  const page = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const connection = useRef<TermConnection | undefined>(undefined);
  const screen = useRef<Screen | undefined>(undefined);
  const output = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLSpanElement>(null);
  /** The scrollback rows already worked out, cleared whenever they could have moved (see screenRows). */
  const rowCache = useRef(new Map<number, ScreenRow>());
  const following = useRef(true);
  const sent = useRef<string[]>([]);
  /** Where Up and Down are in `sent`: its length when on the line being typed. */
  const back = useRef(0);

  useEffect(() => {
    const kept = new Screen({ cols: SCREEN_COLS, rows: SCREEN_ROWS, scrollback: SCREEN_SCROLLBACK });
    const cache = rowCache.current;
    cache.clear();
    let trimmed = 0;
    let lastLength = 0;
    // Each line feed with the scrollback full drops its top row, which moves every cached row's index by one.
    const fed = kept.onLineFeed(() => {
      if (kept.buffer.active.length >= kept.rows + SCREEN_SCROLLBACK) trimmed++;
    });
    const switched = kept.buffer.onBufferChange(() => {
      cache.clear();
    });
    let frame = 0;
    const redraw = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        const buffer = kept.buffer.active;
        if (buffer.length < lastLength) cache.clear();
        lastLength = buffer.length;
        const all = screenRows(buffer, buffer.getNullCell(), cache, trimmed);
        setRows(shell ? all : contentRows(all));
      });
    };
    const live = new TermConnection(sessionId, { cols: SCREEN_COLS, rows: SCREEN_ROWS }, {
      output: (data) => {
        kept.write(data, redraw);
      },
      attached: () => {
        kept.reset();
        cache.clear();
        redraw();
      },
      // Another viewer's size: the CLI draws for it, so the kept screen takes it too.
      hostText: (message) => {
        if (message.type === "resize" && message.cols > 0 && message.rows > 0 && (message.cols !== kept.cols || message.rows !== kept.rows)) {
          kept.resize(message.cols, message.rows);
          cache.clear();
          redraw();
        }
      },
      state: setState,
    });
    connection.current = live;
    screen.current = kept;
    return () => {
      live.close();
      fed.dispose();
      switched.dispose();
      cancelAnimationFrame(frame);
      kept.dispose();
      connection.current = undefined;
      screen.current = undefined;
    };
  }, [sessionId, shell]);

  // Whether the CLI's own window is open (M.ORCH-T4895), asked once per session.
  useEffect(() => {
    if (remote) return;
    void visibility.call({ tabId: sessionId }).then((now) => {
      setShown(now === true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, remote]);

  const toggleShown = async () => {
    const now = await visibility.call({ tabId: sessionId, visible: !shown });
    setShown(now === true);
    if (!shown && now !== true)
      toast({ kind: "warning", title: "CLI not shown", message: `${title}'s own window couldn't open; the log says why.` });
  };

  useLayoutEffect(() => {
    const element = output.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [rows]);

  // The CLI draws for as many cells as the output area holds in the terminal font (M.ORCH-T4928), so its boxes, columns and
  // wrapping land as they would in a terminal window of this size.
  useEffect(() => {
    const element = output.current;
    const probe = measure.current;
    if (!element || !probe) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fit = () => {
      const kept = screen.current;
      const box = probe.getBoundingClientRect();
      if (!kept || box.width <= 0 || box.height <= 0) return;
      const style = getComputedStyle(element);
      const width = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const height = element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      const cols = Math.max(MIN_COLS, Math.floor(width / (box.width / MEASURE_TEXT.length)));
      const rowsFit = Math.max(MIN_ROWS, Math.floor(height / box.height));
      if (cols === kept.cols && rowsFit === kept.rows) return;
      kept.resize(cols, rowsFit);
      rowCache.current.clear();
      connection.current?.sendResize(cols, rowsFit);
    };
    const resized = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(fit, RESIZE_SETTLE_MS);
    });
    resized.observe(element);
    void document.fonts.ready.then(fit);
    return () => {
      clearTimeout(timer);
      resized.disconnect();
    };
  }, [sessionId]);

  useEffect(() => {
    const element = page.current;
    if (!element || shell) return;
    const resized = new ResizeObserver(() => {
      setChartHeight(chartHeightFor(element.clientHeight));
    });
    resized.observe(element);
    return () => {
      resized.disconnect();
    };
  }, [shell]);

  const send = useCallback((data: string): boolean => {
    if (readOnlyNow.current) return false;
    following.current = true;
    return connection.current?.sendInput(data) ?? false;
  }, []);

  const bracketed = useCallback(() => screen.current?.modes.bracketedPasteMode ?? false, []);

  // The phone layout's touch keys and say row type into the CLI on screen (M.ORCH-T3730).
  useEffect(() => registerShownTerminal({ input: (data) => void send(data), bracketed }), [send, bracketed]);

  const paste = useCallback(
    async (pasted: string) => {
      if (!pasted) return;
      if (pasteNeedsConfirm(pasted, bracketed())) {
        const ok = await confirm({
          title: "Paste several lines?",
          message: `This CLI hasn't turned on bracketed paste, so each of the ${String(pastedLineCount(pasted))} lines is sent with its own Enter.`,
          confirmLabel: "Paste",
        });
        if (!ok) return;
      }
      send(pastePayload(pasted, bracketed()));
      input.current?.focus();
    },
    [send, bracketed],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const field = event.currentTarget;
    if (event.key === "c" && event.ctrlKey && !event.shiftKey && !event.altKey) {
      if (field.selectionStart !== field.selectionEnd || window.getSelection()?.toString()) return;
      event.preventDefault();
      send("\u0003");
      setLine("");
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (line === "") {
      const bytes = passthroughKey(event.key, event.shiftKey, screen.current?.modes.applicationCursorKeysMode ?? false);
      if (bytes !== undefined) {
        event.preventDefault();
        send(bytes);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (!send(line + "\r")) return;
      if (line.trim() !== "" && sent.current.at(-1) !== line) sent.current = [...sent.current, line].slice(-HISTORY);
      back.current = sent.current.length;
      setLine("");
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const next = Math.max(0, Math.min(sent.current.length, back.current + (event.key === "ArrowUp" ? -1 : 1)));
      back.current = next;
      setLine(sent.current[next] ?? "");
    } else if (event.key === "Escape") {
      event.preventDefault();
      setLine("");
    }
  };

  /** Puts `typed` at the end of the input line, a space before it when the line has text. */
  const typeIn = useCallback((typed: string) => {
    if (readOnlyNow.current) return;
    if (typed) setLine((current) => (current === "" || current.endsWith(" ") ? current : current + " ") + typed);
    input.current?.focus();
  }, []);

  /** Each image to UiHost, saved where the CLI can read it, its path typed on the line (M.ORCH-T4900). */
  const sendImages = useCallback(
    async (images: readonly File[]) => {
      const paths: (string | undefined)[] = [];
      for (const image of images) {
        const saved = await pasteImage.call({ sessionId, mediaType: image.type, dataBase64: await base64Of(image) });
        if (typeof saved === "string" && saved !== "") paths.push(saved);
        else toast({ kind: "warning", title: "Image not sent", message: `${image.name || "The image"} couldn't be saved for ${title}; png, jpeg, gif or webp.` });
      }
      typeIn(droppedPathsText(paths));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionId, title, typeIn],
  );

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const images = imagesOf(event.clipboardData.files);
    if (images.length > 0) {
      event.preventDefault();
      void sendImages(images);
      return;
    }
    const pasted = event.clipboardData.getData("text/plain");
    if (!/[\r\n]/.test(pasted)) return;
    // Several lines go to the CLI as one paste, after what is typed; one line just types into the box.
    event.preventDefault();
    const typed = line;
    setLine("");
    void paste(typed + pasted);
  };

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = platform.pathForFile || orchestratorNative()?.droppedPaths ? "copy" : "none";
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    const files = event.dataTransfer.files;
    if (files.length === 0 || readOnly) return;
    event.preventDefault();
    const typePaths = (paths: readonly (string | undefined)[]) => {
      typeIn(droppedPathsText(paths));
    };
    if (platform.pathForFile) {
      const paths = Array.from(files, (file) => platform.pathForFile?.(file));
      // An image with no file behind it (dragged from a browser) is saved first, as a pasted one is (M.ORCH-T4900).
      const unsaved = Array.from(files).filter((file, i) => !paths[i] && isImage(file));
      typePaths(paths);
      if (unsaved.length > 0) void sendImages(unsaved);
      return;
    }
    // M.ORCH-T4607: a WebView2 host gives a dropped file's path only through a round trip to it.
    void orchestratorNative()
      ?.droppedPaths?.(Array.from(files))
      .then(typePaths, () => undefined);
  };

  const openAsChat = async () => {
    const chatId = await toChat.call({ tabId: sessionId });
    if (typeof chatId === "string" && chatId !== "") openRoute({ kind: "cli", tabId: chatId });
    else toast({ kind: "warning", title: "Not opened as a chat", message: `${title} stays as it is; it must be an idle Claude CLI. The log says why.` });
  };

  const restartSession = async () => {
    const ok = await confirm({
      title: "Restart session?",
      message: `Restart ${title}? It ends at its next idle point and resumes the same session on the same login.`,
      confirmLabel: "Restart",
    });
    if (!ok) return;
    const asked = await restart.call({ tabId: sessionId });
    if (asked === false) toast({ kind: "warning", title: "Not restarted", message: `${title} couldn't be restarted; the log says why.` });
  };

  const status = describe(state);
  const exited = state.kind === "exited";
  return (
    <div ref={page} className="orch-shell-page" onDragOver={onDragOver} onDrop={onDrop}>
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
        <Button size="sm" title="Interrupt what the CLI is running (Ctrl+C)" disabled={state.kind !== "open" || readOnly} onClick={() => send("\u0003")}>
          Interrupt
        </Button>
        {!remote && (
          <Button size="sm" disabled={visibility.loading} title={SHOW_TIP} onClick={() => void toggleShown()}>
            {shown ? "Hide CLI" : "Show CLI"}
          </Button>
        )}
        {!shell && (
          <Button size="sm" disabled={toChat.loading} title={TO_CHAT_TIP} onClick={() => void openAsChat()}>
            Open as chat
          </Button>
        )}
        {!shell && (
          <Button size="sm" disabled={restart.loading} title={RESTART_TIP} onClick={() => void restartSession()}>
            Restart session
          </Button>
        )}
        {platform.capabilities.secondaryWindows && (
          <Button
            size="sm"
            title="Open this CLI in its own window, attached to the same session"
            onClick={() => {
              void platform.openWindow?.(routePath({ kind: "cli", tabId: sessionId })).catch(() => undefined);
            }}
          >
            Open in own window
          </Button>
        )}
      </div>
      <div
        ref={output}
        className="orch-shell-page__output orch-cli-screen"
        role="log"
        aria-label={`${title} output`}
        onScroll={(event) => {
          const element = event.currentTarget;
          following.current = element.scrollHeight - element.scrollTop - element.clientHeight < FOLLOW_PX;
        }}
      >
        <span ref={measure} className="orch-cli-screen__measure" aria-hidden>
          {MEASURE_TEXT}
        </span>
        {rows.map(({ key, row }) => (
          <Row key={key} row={row} />
        ))}
      </div>
      <input
        ref={input}
        className="orch-shell-page__input"
        aria-label={`${title} input`}
        placeholder={
          exited
            ? "The CLI has exited."
            : readOnly
              ? "Watching: its own window has the keyboard. Type there, or Hide CLI to type here."
              : "Type and press Enter; with nothing typed, arrows, Esc, Tab and Enter go to the CLI"
        }
        spellCheck={false}
        autoComplete="off"
        autoFocus
        disabled={exited || readOnly}
        value={line}
        onChange={(event) => {
          back.current = sent.current.length;
          setLine(event.target.value);
        }}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      />
      {!shell && login !== "" && <UsageStrip login={login} height={chartHeight} />}
    </div>
  );
}

const imageTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

const isImage = (file: File): boolean => imageTypes.has(file.type);

/** The images among `files` (a paste's or a drop's). */
function imagesOf(files: FileList): File[] {
  return Array.from(files).filter(isImage);
}

/** `file`'s bytes as base64. */
function base64Of(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === "string" ? reader.result : "";
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error("The image couldn't be read."));
    };
    reader.readAsDataURL(file);
  });
}

/** The status line the page shows for `state`; none while open. */
export function describe(state: TermState): { kind: BadgeKind; text: string } | undefined {
  switch (state.kind) {
    case "open":
      return undefined;
    case "connecting":
      return { kind: "busy", text: state.attempt === 0 ? "Connecting..." : "Reconnecting..." };
    case "waiting":
      return state.retryMs < 0
        ? { kind: "bad", text: `Disconnected (${String(state.code)})${state.reason ? `: ${state.reason}` : ""}` }
        : {
            kind: "warn",
            text: `${waitingText(state.code)} Trying again in ${String(Math.round(state.retryMs / 1000) || 1)}s.`,
          };
    case "exited":
      return { kind: "idle", text: `The CLI exited with code ${String(state.code)}.` };
    case "unavailable":
      return { kind: "bad", text: "CLIs open in the desktop app." };
  }
}

function waitingText(code: number): string {
  switch (code) {
    case TermCloseCode.notFound:
      return "No running host serves this CLI.";
    case TermCloseCode.backendDown:
      return "The backend isn't running yet.";
    default:
      return "The CLI's connection dropped.";
  }
}
