import { toast } from "@mindattic/electron-react";
import { useEffect, useState } from "react";
import {
  HOTKEY_CAPTURE_EVENT,
  HOTKEY_TROUBLE_EVENT,
  HOTKEY_TROUBLE_GLOBAL,
  hotkeyTroublesOf,
  hotkeyTroubleText,
  type HotkeyTrouble,
} from "../../shared/hotkeyTrouble";
import { hotkeyLabel } from "../../shared/slide";
import { orchestratorNative } from "../native";

const troublesNow = (): HotkeyTrouble[] =>
  hotkeyTroublesOf((globalThis as unknown as Record<string, unknown>)[HOTKEY_TROUBLE_GLOBAL]);

function UseButton({ free, onUse }: { readonly free: string; readonly onUse: (free: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => {
        onUse(free);
      }}
    >
      {`Use ${hotkeyLabel(free)}`}
    </button>
  );
}

/**
 * M.ORCH-T5220: one banner per hotkey Main couldn't bind, at the top of the sidebar, until a key binds. **Change** opens the
 * Slide-in settings capturing that hotkey; **Use <key>** saves the first free fallback Main found. Draws nothing while every
 * hotkey is bound, and outside Electron.
 */
export function HotkeyBanner() {
  const native = orchestratorNative();
  const [troubles, setTroubles] = useState(troublesNow);

  useEffect(() => {
    const changed = () => {
      setTroubles(troublesNow());
    };
    changed();
    globalThis.addEventListener(HOTKEY_TROUBLE_EVENT, changed);
    return () => {
      globalThis.removeEventListener(HOTKEY_TROUBLE_EVENT, changed);
    };
  }, []);

  if (troubles.length === 0) return null;
  const use = async (trouble: HotkeyTrouble, free: string) => {
    try {
      await native?.setSlideSettings?.({ [trouble.which]: free });
    } catch {
      toast({
        kind: "warning",
        title: "Slide-in settings",
        message: "The hotkey couldn't be saved; the log says why.",
      });
    }
  };
  return (
    <>
      {troubles.map((trouble) => (
        <div key={trouble.which} className="orch-hotkey-banner" role="status">
          <p className="orch-hotkey-banner__text">{hotkeyTroubleText(trouble)}</p>
          <div className="orch-hotkey-banner__actions">
            <button
              type="button"
              onClick={() => {
                globalThis.dispatchEvent(new CustomEvent(HOTKEY_CAPTURE_EVENT, { detail: trouble.which }));
              }}
            >
              Change
            </button>
            {trouble.free !== undefined && native?.setSlideSettings && (
              <UseButton free={trouble.free} onUse={(free) => void use(trouble, free)} />
            )}
          </div>
        </div>
      ))}
    </>
  );
}
