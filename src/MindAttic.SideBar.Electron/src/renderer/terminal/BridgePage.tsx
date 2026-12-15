import { Badge, Button, confirm, toast, usePlatform, type BadgeKind } from "@mindattic/electron-react";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal as Screen, type ITheme } from "@xterm/xterm";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type CompositionEvent, type DragEvent, type KeyboardEvent } from "react";
import { routePath } from "../../shared/deeplink";
import { CAMPBELL, schemeFor, type TerminalScheme } from "../../shared/terminalScheme";
import { TermCloseCode } from "../../shared/termWire";
import { openRoute } from "../app/routes";
import { host } from "../host";
import { orchestratorNative } from "../native";
import { registerShownTerminal } from "../shell/shownTerminal";
import { TermConnection, type TermState } from "./termConnection";
import { copyChord, droppedPathsText, isCtrlInsert, isKeptChord, isShiftInsert, keyBytes, pastedLineCount, pasteNeedsConfirm, pastePayload } from "./termRules";
import { chartHeightFor } from "./usageChart";
import { UsageStrip } from "./UsageStrip";
import "./terminal.css";
import "./shell.css";

/** The size the session's screen starts at, until the page has measured how many cells it holds. */
const SCREEN_COLS = 160;
const SCREEN_ROWS = 40;
/** The smallest size the page asks the CLI for, however narrow the window. */
const MIN_COLS = 40;
const MIN_ROWS = 10;
/** How long the page's size must hold before the CLI is told it changed, so dragging a window edge doesn't flood it. */
const RESIZE_SETTLE_MS = 150;
/** Windows Terminal's default historySize. */
const SCREEN_SCROLLBACK = 9001;
/** Windows Terminal's default font: Cascadia Mono at 12pt (16px), Consolas where it isn't installed. */
const FONT_FAMILY = '"Cascadia Mono", Consolas, monospace';
const FONT_PX = 16;
/** Windows Terminal's default cell height: 1.2 times the font's. */
const LINE_HEIGHT = 1.2;
/** How opaque Windows Terminal lays a scheme's selectionBackground over selected cells. */
const SELECTION_ALPHA = "80";
/** Windows Terminal's default wordDelimiters: what a double click's word stops at. */
const WORD_DELIMITERS = " /\\()\"'-.,:;<>~!@#$%^&*|+=[]{}~?│";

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
  /** The repo the CLI works in: its MindAttic-<repo> Windows Terminal scheme colours the screen. */
  readonly repo?: string | null;
  /** A raw command line (M.ORCH-T4889): no session to open as a chat or restart, no login's usage. */
  readonly shell?: boolean;
  /** Another machine's CLI seen here: its own UI shows its window, so there is no Show CLI. */
  readonly remote?: boolean;
}

/** What Show CLI does (cmd.cli.visible, M.ORCH-T4895). */
const SHOW_TIP = "Open the CLI itself in its own window; it keeps running headless, and Hide CLI closes the window again";

/** `scheme` as xterm's theme, the way Windows Terminal draws it. */
export function screenTheme(scheme: TerminalScheme): ITheme {
  const selection = scheme.selectionBackground + SELECTION_ALPHA;
  return {
    background: scheme.background,
    foreground: scheme.foreground,
    cursor: scheme.cursorColor,
    cursorAccent: scheme.background,
    selectionBackground: selection,
    selectionInactiveBackground: selection,
    black: scheme.black,
    red: scheme.red,
    green: scheme.green,
    yellow: scheme.yellow,
    blue: scheme.blue,
    magenta: scheme.purple,
    cyan: scheme.cyan,
    white: scheme.white,
    brightBlack: scheme.brightBlack,
    brightRed: scheme.brightRed,
    brightGreen: scheme.brightGreen,
    brightYellow: scheme.brightYellow,
    brightBlue: scheme.brightBlue,
    brightMagenta: scheme.brightPurple,
    brightCyan: scheme.brightCyan,
    brightWhite: scheme.brightWhite,
  };
}

/**
 * A TermHost CLI through the bridge (M.ORCH-T4890), drawn as Windows Terminal draws it (M.ORCH-T5028): xterm on WebGL in
 * Cascadia Mono 12pt with a 1.2 line height and 8px padding, the repo's MindAttic-<repo> scheme, bold as bright colour,
 * box-drawing cells joined, wide characters two cells, the CLI's own input box and footer on its screen as it drew them.
 * The one difference is where the keyboard is: an input box under the screen, drawn as Claude Code's own prompt box in the
 * screen's font and scheme (a dim "❯", thin rules above and below, flush to the screen as one surface, M.ORCH-T5032), which
 * keeps nothing itself and sends every key the moment it's pressed, as Windows Terminal would. Clicking the screen hands the
 * keyboard back to the box; a selection copies with Ctrl+C or a right click, a right click with none pastes, and a paste goes bracketed when the CLI
 * asked for it. Serves every node's sessions, a shell's (M.ORCH-T4889) included.
 */
export function BridgePage({ sessionId, title, login, repo, shell = false, remote = false }: BridgePageProps) {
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
  const [state, setState] = useState<TermState>({ kind: "connecting", attempt: 0 });
  const [scheme, setScheme] = useState<TerminalScheme>(CAMPBELL);
  const [chartHeight, setChartHeight] = useState(0);
  const page = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const connection = useRef<TermConnection | undefined>(undefined);
  const screen = useRef<Screen | undefined>(undefined);
  const screenHost = useRef<HTMLDivElement>(null);
  const finder = useRef<SearchAddon | undefined>(undefined);
  const [finding, setFinding] = useState(false);
  const findBox = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const element = screenHost.current;
    if (!element) return;
    const drawn = new Screen({
      cols: SCREEN_COLS,
      rows: SCREEN_ROWS,
      scrollback: SCREEN_SCROLLBACK,
      allowProposedApi: true,
      fontFamily: FONT_FAMILY,
      fontSize: FONT_PX,
      lineHeight: LINE_HEIGHT,
      letterSpacing: 0,
      fontWeight: "normal",
      // Windows Terminal's intenseTextStyle "bright": bold shows as the bright colour, in the regular weight.
      fontWeightBold: "normal",
      drawBoldTextInBrightColors: true,
      minimumContrastRatio: 1,
      customGlyphs: true,
      rescaleOverlappingGlyphs: true,
      cursorStyle: "bar",
      cursorInactiveStyle: "bar",
      cursorBlink: true,
      wordSeparator: WORD_DELIMITERS,
      theme: screenTheme(CAMPBELL),
      ...(!remote && navigator.userAgent.includes("Windows") && { windowsPty: { backend: "conpty" } }),
    });
    const fit = new FitAddon();
    drawn.loadAddon(fit);
    const search = new SearchAddon();
    drawn.loadAddon(search);
    finder.current = search;
    drawn.loadAddon(new Unicode11Addon());
    drawn.unicode.activeVersion = "11";
    drawn.loadAddon(
      new WebLinksAddon((event, uri) => {
        event.preventDefault();
        window.open(uri, "_blank", "noopener,noreferrer");
      }),
    );
    drawn.open(element);
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => {
        webgl.dispose();
      });
      drawn.loadAddon(webgl);
    } catch {
      // No WebGL here: xterm's DOM renderer draws instead.
    }
    const textarea = drawn.textarea;
    const giveBack = (event: FocusEvent) => {
      if (event.isTrusted) input.current?.focus({ preventScroll: true });
    };
    textarea?.addEventListener("focus", giveBack);

    const live = new TermConnection(sessionId, { cols: SCREEN_COLS, rows: SCREEN_ROWS }, {
      output: (data) => {
        drawn.write(data);
      },
      attached: () => {
        drawn.reset();
      },
      // Another viewer's size: the CLI draws for it, so the screen takes it too.
      hostText: (message) => {
        if (message.type === "resize" && message.cols > 0 && message.rows > 0 && (message.cols !== drawn.cols || message.rows !== drawn.rows))
          drawn.resize(message.cols, message.rows);
      },
      state: setState,
    });
    // What xterm sends by itself: its replies to the CLI's queries (device attributes, cursor position, status), focus
    // reports and mouse reports. TermHost passes the replies from the viewer that owns the size only (AutoReplies).
    const replies = drawn.onData((data) => {
      if (!readOnlyNow.current) live.sendInput(data);
    });
    const binaryReplies = drawn.onBinary((data) => {
      if (!readOnlyNow.current) live.sendBytes(Uint8Array.from(data, (char) => char.charCodeAt(0) & 0xff));
    });
    connection.current = live;
    screen.current = drawn;
    if (document.activeElement === input.current) showFocus(drawn, true);

    // The CLI draws for exactly as many cells as the screen holds (M.ORCH-T4928), so its boxes, columns and wrapping land as
    // they would in a Windows Terminal window of this size.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const size = () => {
      const proposed = fit.proposeDimensions();
      if (!proposed || !Number.isFinite(proposed.cols) || !Number.isFinite(proposed.rows)) return;
      const cols = Math.max(MIN_COLS, proposed.cols);
      const rows = Math.max(MIN_ROWS, proposed.rows);
      if (cols === drawn.cols && rows === drawn.rows) return;
      drawn.resize(cols, rows);
      live.sendResize(cols, rows);
    };
    const resized = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(size, RESIZE_SETTLE_MS);
    });
    resized.observe(element);
    void document.fonts.ready.then(size);
    return () => {
      clearTimeout(timer);
      resized.disconnect();
      textarea?.removeEventListener("focus", giveBack);
      replies.dispose();
      binaryReplies.dispose();
      live.close();
      drawn.dispose();
      connection.current = undefined;
      screen.current = undefined;
      finder.current = undefined;
    };
  }, [sessionId, remote]);

  // The repo's MindAttic-<repo> scheme from Windows Terminal's settings (M.ORCH-T5028); Campbell until it's read, or with none.
  useEffect(() => {
    let current = true;
    void orchestratorNative()
      ?.terminalSchemes?.()
      .then((schemes) => {
        if (current) setScheme(schemeFor(schemes, repo));
      }, () => undefined);
    return () => {
      current = false;
    };
  }, [repo]);

  useEffect(() => {
    if (screen.current) screen.current.options.theme = screenTheme(scheme);
  }, [scheme]);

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
    if (readOnlyNow.current || data === "") return false;
    screen.current?.scrollToBottom();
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

  /** Copies the screen's selection and clears it, as Windows Terminal does; false when nothing is selected. */
  const copySelection = (): boolean => {
    const drawn = screen.current;
    if (!drawn?.hasSelection()) return false;
    void navigator.clipboard.writeText(drawn.getSelection());
    drawn.clearSelection();
    return true;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (readOnlyNow.current || event.nativeEvent.isComposing || event.key === "Process" || event.key === "Dead") return;
    if (isKeptChord(event)) return;
    const ctrlShift = event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey;
    const copyKey = (ctrlShift && event.key.toLowerCase() === "c") || isCtrlInsert(event);
    if ((copyChord(event) === "copy" || copyKey) && copySelection()) {
      event.preventDefault();
      return;
    }
    if (copyKey) {
      event.preventDefault();
      return;
    }
    if (ctrlShift && event.key.toLowerCase() === "f") {
      event.preventDefault();
      openFind();
      return;
    }
    // Ctrl+V, Ctrl+Shift+V and Shift+Insert paste through the box's paste event.
    if (((event.ctrlKey && !event.altKey && !event.metaKey) || ctrlShift) && event.key.toLowerCase() === "v") return;
    if (isShiftInsert(event)) return;
    const bytes = keyBytes(event, screen.current?.modes.applicationCursorKeysMode ?? false, event.getModifierState("AltGraph"));
    if (bytes === undefined) return;
    event.preventDefault();
    screen.current?.clearSelection();
    send(bytes);
  };

  const focusFind = () => {
    findBox.current?.focus();
    findBox.current?.select();
  };

  const openFind = () => {
    setFinding(true);
    focusFind();
  };

  useEffect(() => {
    if (finding) focusFind();
  }, [finding]);

  const closeFind = () => {
    setFinding(false);
    finder.current?.clearDecorations();
    input.current?.focus();
  };

  /** The find box's keys, as Windows Terminal's search box takes them: Enter finds up the scrollback, Shift+Enter down, Esc closes. */
  const onFindKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeFind();
      return;
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    const term = event.currentTarget.value;
    if (term === "") return;
    if (event.shiftKey) finder.current?.findNext(term);
    else finder.current?.findPrevious(term);
  };

  /** Text the box took without a key the page handled (a dead key's or AltGr's character) goes on and leaves it empty. */
  const onInput = (event: { currentTarget: HTMLTextAreaElement; nativeEvent: Event }) => {
    if ((event.nativeEvent as InputEvent).isComposing) return;
    const field = event.currentTarget;
    send(field.value);
    field.value = "";
  };

  const onCompositionEnd = (event: CompositionEvent<HTMLTextAreaElement>) => {
    send(event.data);
    event.currentTarget.value = "";
  };

  /** Sends `typed` to the CLI as if typed, and hands the keyboard back to the box. */
  const typeIn = useCallback(
    (typed: string) => {
      if (readOnlyNow.current) return;
      send(typed);
      input.current?.focus();
    },
    [send],
  );

  /** Each image to UiHost, saved where the CLI can read it, its path typed into the CLI (M.ORCH-T4900). */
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

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    event.preventDefault();
    if (readOnlyNow.current) return;
    const images = imagesOf(event.clipboardData.files);
    if (images.length > 0) {
      void sendImages(images);
      return;
    }
    void paste(event.clipboardData.getData("text/plain"));
  };

  /** Windows Terminal's right click: copies a selection, or pastes when there's none, an image as Ctrl+V pastes one. */
  const onContextMenu = (event: { target: EventTarget; preventDefault: () => void }) => {
    if (event.target === findBox.current) return;
    event.preventDefault();
    if (copySelection() || readOnlyNow.current) return;
    void clipboardImages().then((images) =>
      images.length > 0 ? sendImages(images) : navigator.clipboard.readText().then((text) => paste(text), () => undefined),
    );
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
      <div className="orch-cli-term" style={{ background: scheme.background }} onContextMenu={onContextMenu}>
        <div ref={screenHost} className="orch-cli-term__screen" role="log" aria-label={`${title} output`} />
        {finding && (
          <input
            ref={findBox}
            className="orch-cli-term__find"
            style={composerStyle(scheme)}
            aria-label={`Find in ${title}`}
            placeholder="Find (Enter up, Shift+Enter down, Esc closes)"
            spellCheck={false}
            onKeyDown={onFindKeyDown}
            onChange={(event) => {
              const term = event.currentTarget.value;
              if (term === "") finder.current?.clearDecorations();
              else finder.current?.findPrevious(term);
            }}
          />
        )}
      </div>
      <div className="orch-cli-term__composer" style={composerStyle(scheme)}>
        <span className="orch-cli-term__prompt" aria-hidden>
          {"\u276F"}
        </span>
        <textarea
          ref={input}
          className="orch-cli-term__input"
          aria-label={`${title} input`}
          rows={1}
          placeholder={
            exited
              ? "The CLI has exited."
              : readOnly
                ? "Watching: its own window has the keyboard. Type there, or Hide CLI to type here."
                : "Type here: every key goes straight to the CLI"
          }
          spellCheck={false}
          autoComplete="off"
          autoFocus
          disabled={exited || readOnly}
          onKeyDown={onKeyDown}
          onInput={onInput}
          onCompositionEnd={onCompositionEnd}
          onPaste={onPaste}
          onFocus={() => {
            if (screen.current) showFocus(screen.current, true);
          }}
          onBlur={(event) => {
            const drawn = screen.current;
            if (drawn && event.relatedTarget !== drawn.textarea) showFocus(drawn, false);
          }}
        />
      </div>
      {!shell && login !== "" && <UsageStrip login={login} height={chartHeight} background={scheme.background} />}
    </div>
  );
}

/**
 * Tells xterm its keyboard is (or isn't) focused while the box under it has the real focus, so the cursor blinks and takes
 * the shape the CLI asks for (DECSCUSR), selections draw in the focused colour and a CLI that turned focus events on gets
 * them, as in a focused Windows Terminal. xterm reads focus from its own textarea's focus and blur events.
 */
function showFocus(drawn: Screen, focused: boolean): void {
  drawn.textarea?.dispatchEvent(new FocusEvent(focused ? "focus" : "blur"));
}

/** The prompt box in the screen's own font and scheme: its colours, and the scheme's bright black for its rules, glyph and placeholder. */
function composerStyle(scheme: TerminalScheme): CSSProperties {
  return {
    background: scheme.background,
    color: scheme.foreground,
    fontFamily: FONT_FAMILY,
    fontSize: FONT_PX,
    lineHeight: LINE_HEIGHT,
    ["--orch-composer-dim" as string]: scheme.brightBlack,
  };
}

const imageTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

const isImage = (file: File): boolean => imageTypes.has(file.type);

/** The images among `files` (a paste's or a drop's). */
function imagesOf(files: FileList): File[] {
  return Array.from(files).filter(isImage);
}

/** The images on the clipboard; none when it holds none or can't be read. */
async function clipboardImages(): Promise<File[]> {
  const items = await navigator.clipboard.read().catch(() => []);
  const images: File[] = [];
  for (const item of items) {
    const type = item.types.find((kind) => imageTypes.has(kind));
    if (type) images.push(new File([await item.getType(type)], "", { type }));
  }
  return images;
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
