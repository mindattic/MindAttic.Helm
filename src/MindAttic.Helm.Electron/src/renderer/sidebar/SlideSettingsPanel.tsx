import { toast } from "@mindattic/electron-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import { acceleratorOf, hotkeyLabel, type SlideSettings } from "../../shared/slide";
import { orchestratorNative } from "../native";

/**
 * The sidebar's Slide-in settings (M.ORCH-T5128, the Legion panel's picks 15 and 17): change the hotkey by pressing the keys
 * you want, turn it off, and switch the cover behind the sidebar, without editing slide.json. Main writes the file; the
 * slide-in and the tray pick the change up from it within a second. Closed until opened; absent outside Electron.
 */
export function SlideSettingsPanel() {
  const native = orchestratorNative();
  const [settings, setSettings] = useState<SlideSettings | undefined>(undefined);
  const [capturing, setCapturing] = useState(false);

  useEffect(() => {
    void native?.slideSettings?.().then(setSettings);
  }, [native]);

  if (!native?.slideSettings || !native.setSlideSettings || !settings) return null;
  const save = async (change: Partial<SlideSettings>) => {
    try {
      const next = await native.setSlideSettings?.(change);
      if (next) setSettings(next);
    } catch {
      toast({
        kind: "warning",
        title: "Slide-in settings",
        message: "The settings couldn't be saved; the log says why.",
      });
    }
  };

  const onCaptureKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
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
    void save({ hotkey: accelerator });
  };

  return (
    <details className="orch-slide-settings">
      <summary>Slide-in settings</summary>
      <div className="orch-slide-settings__row">
        <span className="orch-slide-settings__label">Hotkey</span>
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
            <kbd className="orch-slide-settings__key">{hotkeyLabel(settings.hotkey)}</kbd>
            <button
              type="button"
              onClick={() => {
                setCapturing(true);
              }}
            >
              Change
            </button>
            {settings.hotkey !== "" && (
              <button type="button" onClick={() => void save({ hotkey: "" })}>
                Off
              </button>
            )}
          </>
        )}
      </div>
      <label className="orch-slide-settings__row">
        <input
          type="checkbox"
          checked={settings.cover}
          onChange={(event) => void save({ cover: event.target.checked })}
        />
        Dim the desktop behind the sidebar
      </label>
      <div className="orch-slide-settings__note">
        {"If another app already holds a hotkey, Helm can't take it; slide.log says so. Pick another."}
      </div>
    </details>
  );
}
