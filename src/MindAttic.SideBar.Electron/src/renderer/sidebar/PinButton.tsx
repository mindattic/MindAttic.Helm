import { useCallback, useEffect, useRef, useState } from "react";
import { host } from "../host";
import { orchestratorNative } from "../native";
import { SIDEBAR_MOVED_EVENT, SLIDE_IN_EVENT, SLIDE_WIDTH } from "../../shared/slide";
import { REARRANGE_EVENT } from "./ArrangeStrip";

/** How long after the slide-in lands the dock is asked for, so Windows' app bar has the window where the slide put it. */
const DOCK_AFTER_MS = 120;

/** How long the sidebar must sit still (no move or resize) before it counts as settled and the arrangement is re-tiled (M.ORCH-T5390). */
const SETTLE_MS = 600;

/**
 * The pin (M.ORCH-T5246), the top bar's right-most square, after the settings cog. Pinned, the sidebar comes in and stays: it is
 * docked as a Windows app bar on its screen's left edge, so the screen's work area starts at its right edge and every other
 * window (maximized, snapped, or arranged by SideBar) is sized from there. Unpinned, the strip is given back and it slides again.
 * The choice is kept in slide.json, so SideBar starts pinned when it closed pinned.
 */
export function PinButton() {
  // Both read once and kept: orchestratorNative() and the hook's object are new on every render (the hook's call isn't), and
  // depending on them re-ran the start-up dock after every dock (the call's loading state re-renders), so a pinned sidebar
  // docked over and over and jiggled (M.ORCH-T5272).
  const [native] = useState(orchestratorNative);
  const dock = host.useHostCall("cmd.sidebar.dock").call;
  const [pinned, setPinned] = useState(false);
  const ownMoves = useRef(0);

  const dockAs = useCallback(
    async (pin: boolean) => {
      const handle = await native?.windowHandle?.();
      if (!handle) return;
      // On the edge the settings name (M.ORCH-T5301), read now so a change of side docks there.
      const side = (await native?.slideSettings?.())?.side ?? "left";
      // The dock itself moves the window; those moves aren't the user's.
      ownMoves.current = Number.MAX_SAFE_INTEGER;
      await dock({ handle, pinned: pin, width: SLIDE_WIDTH, side });
      ownMoves.current = Date.now() + SETTLE_MS * 2;
    },
    [native, dock],
  );

  useEffect(() => {
    void native?.slideSettings?.().then((settings) => {
      setPinned(settings.pinned === true);
      if (settings.pinned) setTimeout(() => void dockAs(true), DOCK_AFTER_MS);
    });
  }, [native, dockAs]);

  // A slide-in while pinned (the tray's Open after a hide) puts the window back by the work area, which no longer has the
  // bar's strip in it: dock it again.
  useEffect(() => {
    if (!pinned) return undefined;
    const again = () => {
      setTimeout(() => void dockAs(true), DOCK_AFTER_MS);
    };
    globalThis.addEventListener(SLIDE_IN_EVENT, again);
    return () => {
      globalThis.removeEventListener(SLIDE_IN_EVENT, again);
    };
  }, [pinned, dockAs]);

  // Pinned, the arrangement's left edge is the sidebar's right edge once its position is fixed, not while it is moving: after a
  // move or resize settles it is docked again there and the last arrangement is laid out from it (M.ORCH-T5390).
  useEffect(() => {
    if (!pinned) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const moved = () => {
      if (Date.now() < ownMoves.current) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        void dockAs(true).then(() => globalThis.dispatchEvent(new Event(REARRANGE_EVENT)));
      }, SETTLE_MS);
    };
    globalThis.addEventListener(SIDEBAR_MOVED_EVENT, moved);
    return () => {
      clearTimeout(timer);
      globalThis.removeEventListener(SIDEBAR_MOVED_EVENT, moved);
    };
  }, [pinned, dockAs]);

  const toggle = async () => {
    const next = !pinned;
    setPinned(next);
    await native?.setSlideSettings?.({ pinned: next });
    // Once docked (or undocked) the work area has moved: the last arrangement is laid out again from the new edge (M.ORCH-T5304).
    // Unpinning gives the strip back at once, so the arrangement starts at the screen's 0 without waiting (M.ORCH-T5390).
    const retile = () => void dockAs(next).then(() => globalThis.dispatchEvent(new Event(REARRANGE_EVENT)));
    if (next) setTimeout(retile, DOCK_AFTER_MS);
    else retile();
  };

  const label = pinned
    ? "Unpin the sidebar: give its strip back and let it slide away again"
    : "Pin the sidebar: keep it on the left edge, with every other window sized to start at its right edge";
  return (
    <button
      type="button"
      className="orch-pin__button"
      title={label}
      aria-label={pinned ? "Unpin the sidebar" : "Pin the sidebar"}
      aria-pressed={pinned}
      onClick={() => void toggle()}
    >
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false">
        <g fill={pinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
          <path d="M5.5 1.5h5l-.8 1.2v3.4l2.3 2.4v1H4v-1l2.3-2.4V2.7z" />
        </g>
        <path d="M8 9.5v5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    </button>
  );
}
