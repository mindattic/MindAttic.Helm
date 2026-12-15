/**
 * Every plain `title` tooltip drawn as the kit's rounded callout (M.ORCH-T5236), after the dashboard's own delay instead of
 * Chromium's fixed second or so: 0 by default, so it opens at once. While the pointer is over an element with a title, the
 * title is set aside (so the browser's square native tip never opens) and put back as the pointer leaves, so the DOM, and
 * whatever reads titles, sees it as before. The callout takes no pointer, flips above when there's no room below, stays on
 * screen, and closes on leave, a press, a scroll, Escape or the window losing focus.
 */

const TIP_GAP = 6;
const EDGE = 4;

let delayMs = 0;
let started = false;

/** Sets how long a hover waits before the tip opens (the CliTooltipDelayMs setting, through the preferences slice). */
export function setTitleTipDelay(ms: number): void {
  delayMs = Number.isFinite(ms) ? Math.max(0, Math.min(2000, ms)) : 0;
}

/** Starts the layer for this window's document; a second call does nothing. */
export function startTitleTips(doc: Document = document): void {
  if (started) return;
  started = true;
  const tip = doc.createElement("div");
  tip.className = "ma-tooltip orch-title-tip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;

  let anchor: HTMLElement | null = null;
  let text = "";
  let timer: number | undefined;

  const restore = () => {
    if (anchor && text && !anchor.hasAttribute("title")) anchor.setAttribute("title", text);
  };
  const hide = () => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
    tip.hidden = true;
    restore();
    anchor = null;
    text = "";
  };
  const place = () => {
    if (!anchor) return;
    if (!tip.isConnected) doc.body.appendChild(tip);
    tip.textContent = text;
    tip.hidden = false;
    const at = anchor.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    const view = { width: doc.documentElement.clientWidth, height: doc.documentElement.clientHeight };
    const below = at.bottom + TIP_GAP;
    const top = below + size.height <= view.height - EDGE || at.top - TIP_GAP - size.height < EDGE ? below : at.top - TIP_GAP - size.height;
    const left = Math.min(Math.max(EDGE, at.left + at.width / 2 - size.width / 2), Math.max(EDGE, view.width - size.width - EDGE));
    tip.style.left = `${String(Math.round(left))}px`;
    tip.style.top = `${String(Math.round(Math.max(EDGE, top)))}px`;
  };
  /** Takes the element's title as the tip's text, leaving it untitled while hovered. */
  const adopt = (element: HTMLElement) => {
    const title = element.getAttribute("title");
    if (title === null) return;
    element.removeAttribute("title");
    if (title.trim().length === 0) return;
    text = title;
  };

  doc.addEventListener(
    "pointerover",
    (event) => {
      if (anchor && event.target instanceof Node && anchor.contains(event.target)) {
        // Still over it, or a child of it with no title of its own; React may have given it its title back meanwhile.
        const inner = event.target instanceof Element ? event.target.closest<HTMLElement>("[title]") : null;
        if (!inner || !anchor.contains(inner) || inner === anchor) {
          if (anchor.hasAttribute("title")) adopt(anchor);
          return;
        }
      }
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[title]") : null;
      if (!target) {
        hide();
        return;
      }
      hide();
      anchor = target;
      adopt(target);
      if (!text) return;
      if (delayMs <= 0) place();
      else timer = window.setTimeout(place, delayMs);
    },
    true,
  );
  doc.addEventListener(
    "pointerout",
    (event) => {
      if (!anchor) return;
      const to = event.relatedTarget;
      if (to instanceof Node && anchor.contains(to)) return;
      hide();
    },
    true,
  );
  doc.addEventListener("pointerdown", hide, true);
  doc.addEventListener("scroll", hide, true);
  doc.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hide();
  });
  window.addEventListener("blur", hide);
}
