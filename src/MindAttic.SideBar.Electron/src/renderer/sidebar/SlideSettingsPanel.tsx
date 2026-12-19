import { confirm, toast } from "@mindattic/electron-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { HOTKEY_CAPTURE_EVENT, HOTKEY_TROUBLE_EVENT, type HotkeyName } from "../../shared/hotkeyTrouble";
import { acceleratorOf, hotkeyLabel, type SlideSettings } from "../../shared/slide";
import { orchestratorNative } from "../native";
import { DEFAULT_PREFS, setCliPrefs, STUCK_CHOICES, useCliPrefs, WARM_CHOICES } from "./cliPrefs";

/** One hotkey's row: its keys, Change (then press the keys) and Off. */
function HotkeyRow({
  label,
  hotkey,
  onChange,
  captureAsked = 0,
}: {
  readonly label: string;
  readonly hotkey: string;
  readonly onChange: (hotkey: string) => void;
  /** Goes up each time the hotkey banner's Change asks this row to capture (M.ORCH-T5220). */
  readonly captureAsked?: number;
}) {
  const [capturing, setCapturing] = useState(false);
  const [seenAsk, setSeenAsk] = useState(captureAsked);
  if (seenAsk !== captureAsked) {
    setSeenAsk(captureAsked);
    if (captureAsked > 0) setCapturing(true);
  }
  const onCaptureKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      setCapturing(false);
      return;
    }
    const accelerator = acceleratorOf({
      key: event.key,
      code: event.code,
      ctrl: event.ctrlKey,
      alt: event.altKey,
      shift: event.shiftKey,
      meta: event.metaKey,
    });
    if (!accelerator) return;
    setCapturing(false);
    onChange(accelerator);
  };
  return (
    <div className="orch-slide-settings__row">
      <span className="orch-slide-settings__label">{label}</span>
      {capturing ? (
        <button
          type="button"
          className="orch-slide-settings__capture"
          // Takes the keyboard at once, so the next keys pressed are the hotkey.
          ref={(button) => button?.focus()}
          onKeyDown={onCaptureKey}
          onBlur={() => {
            setCapturing(false);
          }}
        >
          Press the keys… (Ctrl, Alt or Win with a key, or an F-key)
        </button>
      ) : (
        <>
          <kbd className="orch-slide-settings__key">{hotkeyLabel(hotkey)}</kbd>
          <button
            type="button"
            onClick={() => {
              setCapturing(true);
            }}
          >
            Change
          </button>
          {hotkey !== "" && (
            <button
              type="button"
              onClick={() => {
                onChange("");
              }}
            >
              Off
            </button>
          )}
        </>
      )}
    </div>
  );
}

/**
 * The sidebar's Slide-in settings (M.ORCH-T5128, the Legion panel's picks 15 and 17): the slide-in hotkey and the next-waiting
 * hotkey (press the keys you want, or turn one off), the cover behind the sidebar, and (M.ORCH-T5129) whether CLIs waiting on
 * you sort first and whether rows are dense. Main writes the hotkeys and the cover to slide.json, which the slide-in and the
 * tray pick up within a second; the other two are this window's own. Absent outside Electron.
 *
 * M.ORCH-T5260: it is the settings window's first section, no longer a fold at the sidebar's foot. `ask` is the hotkey the
 * banner's Change asked for while the window was shut, which this section captures as soon as it shows.
 */
export function SlideSettingsPanel({ ask }: { readonly ask?: HotkeyName } = {}) {
  // Read once (bughunt M.ORCH-T5465): it is a new object every call, which re-ran the effect below after every render, each
  // run's settings read rendering again, an endless IPC loop while the panel was open.
  const [native] = useState(orchestratorNative);
  const prefs = useCliPrefs();
  const [settings, setSettings] = useState<SlideSettings | undefined>(undefined);
  const [asked, setAsked] = useState<{ readonly which: HotkeyName; readonly times: number }>({
    which: ask ?? "hotkey",
    times: ask ? 1 : 0,
  });
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    void native?.slideSettings?.().then(setSettings);
    // M.ORCH-T5220: Main re-reads the hotkeys after each change (the banner's Use too), and the banner's Change has this
    // section capture that hotkey.
    const reread = () => void native?.slideSettings?.().then(setSettings);
    const capture = (event: Event) => {
      const which = (event as CustomEvent<unknown>).detail === "nextHotkey" ? "nextHotkey" : "hotkey";
      section.current?.scrollIntoView({ block: "nearest" });
      setAsked((before) => ({ which, times: before.times + 1 }));
    };
    globalThis.addEventListener(HOTKEY_TROUBLE_EVENT, reread);
    globalThis.addEventListener(HOTKEY_CAPTURE_EVENT, capture);
    return () => {
      globalThis.removeEventListener(HOTKEY_TROUBLE_EVENT, reread);
      globalThis.removeEventListener(HOTKEY_CAPTURE_EVENT, capture);
    };
  }, [native]);
  const askedOf = (which: HotkeyName) => (asked.which === which ? asked.times : 0);

  if (!native?.slideSettings || !native.setSlideSettings || !settings) return null;
  const save = async (change: Partial<SlideSettings>) => {
    try {
      const next = await native.setSlideSettings?.(change);
      if (next) setSettings(next);
      // Main doesn't take a hotkey the other one holds (review fix, M.ORCH-T5129).
      const refused =
        (change.hotkey !== undefined && next?.hotkey !== change.hotkey) ||
        (change.nextHotkey !== undefined && next?.nextHotkey !== change.nextHotkey);
      if (refused)
        toast({
          kind: "warning",
          title: "Slide-in settings",
          message: "Those keys are the other hotkey's; pick different ones.",
        });
    } catch {
      toast({
        kind: "warning",
        title: "Slide-in settings",
        message: "The settings couldn't be saved; the log says why.",
      });
    }
  };

  return (
    <section ref={section} className="orch-settings-cog__section orch-slide-settings" aria-label="Slide-in settings">
      <h3 className="orch-settings-cog__heading">Slide-in settings</h3>
      <HotkeyRow
        label="Slide in"
        hotkey={settings.hotkey}
        onChange={(hotkey) => void save({ hotkey })}
        captureAsked={askedOf("hotkey")}
      />
      <HotkeyRow
        label="Next waiting"
        hotkey={settings.nextHotkey}
        onChange={(nextHotkey) => void save({ nextHotkey })}
        captureAsked={askedOf("nextHotkey")}
      />
      <label className="orch-slide-settings__row">
        <input
          type="checkbox"
          checked={settings.cover}
          onChange={(event) => void save({ cover: event.target.checked })}
        />
        Dim the desktop behind the sidebar
      </label>
      {/* M.ORCH-T5301: the edge it slides in from and pins to; arrangements start beside it. */}
      <label className="orch-slide-settings__row">
        <input
          type="checkbox"
          checked={settings.side === "right"}
          onChange={(event) => void save({ side: event.target.checked ? "right" : "left" })}
        />
        Dock on the right edge of the screen
      </label>
      <label className="orch-slide-settings__row">
        <input
          type="checkbox"
          checked={prefs.waitingFirst}
          onChange={(event) => {
            setCliPrefs({ waitingFirst: event.target.checked });
          }}
        />
        List CLIs waiting on you first
      </label>
      <label className="orch-slide-settings__row">
        <input
          type="checkbox"
          checked={prefs.dense}
          onChange={(event) => {
            setCliPrefs({ dense: event.target.checked });
          }}
        />
        Dense rows (fit more CLIs)
      </label>
      <label className="orch-slide-settings__row">
        <input
          type="checkbox"
          checked={prefs.byRepo}
          onChange={(event) => {
            setCliPrefs({ byRepo: event.target.checked });
          }}
        />
        Group CLIs by repo (who works on what)
      </label>
      <label className="orch-slide-settings__row">
        <span className="orch-slide-settings__label">Warm after</span>
        <select
          value={prefs.warmMinutes}
          onChange={(event) => {
            setCliPrefs({ warmMinutes: Number(event.target.value) });
          }}
        >
          {WARM_CHOICES.map((minutes) => (
            <option key={minutes} value={minutes}>
              {`${String(minutes)} minutes waiting`}
            </option>
          ))}
        </select>
      </label>
      <label className="orch-slide-settings__row">
        <span className="orch-slide-settings__label">Stuck after</span>
        <select
          value={prefs.stuckMinutes}
          onChange={(event) => {
            setCliPrefs({ stuckMinutes: Number(event.target.value) });
          }}
        >
          {STUCK_CHOICES.map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes === 0 ? "Off (don't watch)" : `${String(minutes)} minutes unchanged`}
            </option>
          ))}
        </select>
      </label>
      <div className="orch-slide-settings__row">
        <button
          type="button"
          onClick={() =>
            void (async () => {
              const ok = await confirm({
                title: "Reset sidebar preferences",
                message:
                  "Unpin, uncolour and wake every CLI, and set the switches and thresholds back? The hotkeys stay.",
                confirmLabel: "Reset",
              });
              if (ok) setCliPrefs(DEFAULT_PREFS);
            })()
          }
        >
          Reset sidebar preferences
        </button>
      </div>
      <div className="orch-slide-settings__note">
        {
          "If another app already holds a hotkey, SideBar can't take it; a banner at the top says so and offers a free one."
        }
      </div>
    </section>
  );
}
