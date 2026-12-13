import { toast } from "@mindattic/electron-react";
import { setThemeChoice, themeChoice, useSetting, useThemeChoice } from "@mindattic/electron-shell";
import { useCallback, useEffect, useRef } from "react";
import { host } from "../host";
import { FONT_KEY, fontChoice, fontStack, SHOW_CLI_WINDOWS_KEY, themeSetting, themeToFollow } from "./preferences";

/** Runs `send` when `value` changes, never for the value this window opened with, so opening the app overwrites nothing. */
function useOnChange(value: string | undefined, send: (value: string) => void) {
  const last = useRef(value);
  useEffect(() => {
    if (value === undefined || value === last.current) return;
    last.current = value;
    send(value);
  }, [value, send]);
}

/**
 * The dashboard's preferences (M.ORCH-T3748): applies the font to the page and sends a font or theme change to Core
 * (cmd.settings.set), which saves it and shares it through the mesh UI replica as WPF's switches do. It follows the
 * preferences slice too (M.ORCH-T4086), so a theme or font changed in WPF, the Vault or on another mesh node shows here;
 * a value the settings already hold isn't sent back. Renders nothing.
 */
export function PreferencesSync() {
  const [font, setFont] = useSetting<string>(FONT_KEY);
  const [showClis, setShowClis] = useSetting<boolean>(SHOW_CLI_WINDOWS_KEY);
  const theme = useThemeChoice();
  const held = host.useHostState("preferences");
  const heldTheme = held?.theme;
  const heldFont = held?.font;
  const heldShowClis = held?.showCliWindows;
  const set = host.useHostCall("cmd.settings.set");
  const now = useRef({ heldTheme, heldFont, font, heldShowClis });
  useEffect(() => {
    now.current = { heldTheme, heldFont, font, heldShowClis };
  }, [heldTheme, heldFont, font, heldShowClis]);
  // Show CLI windows follows the settings, which WPF, the Vault or `orchestrator settings` may change too (M.ORCH-T4926).
  useEffect(() => {
    if (heldShowClis !== undefined && heldShowClis !== showClis) void setShowClis(heldShowClis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldShowClis, setShowClis]);
  useEffect(() => {
    document.documentElement.style.setProperty("--ma-font-family", fontStack(font));
  }, [font]);
  const followed = useRef(false);
  useEffect(() => {
    if (heldTheme === undefined) return;
    const next = themeToFollow(heldTheme, themeChoice(), !followed.current);
    followed.current = true;
    if (next) setThemeChoice(next);
  }, [heldTheme]);
  useEffect(() => {
    if (heldFont === undefined) return;
    const next = fontChoice(heldFont);
    if (next !== fontChoice(now.current.font)) void setFont(next);
  }, [heldFont, setFont]);
  const save = useCallback(
    (setting: "Font" | "Theme" | "ShowCliWindows", value: string) => {
      void set.call({ setting, value }).then((saved) => {
        if (saved === false)
          toast({
            kind: "warning",
            title: "Not saved",
            message: `${setting === "ShowCliWindows" ? "Show CLI windows" : `The ${setting.toLowerCase()}`} wasn't saved to the settings.`,
          });
      });
    },
    [set],
  );
  const saveFont = useCallback(
    (value: string) => {
      const settings = now.current.heldFont;
      if (settings === undefined || fontChoice(settings) !== fontChoice(value)) save("Font", value);
    },
    [save],
  );
  const saveTheme = useCallback(
    (value: string) => {
      const settings = now.current.heldTheme;
      if (settings === undefined || (settings === "Light" ? "Light" : "Dark") !== value) save("Theme", value);
    },
    [save],
  );
  const saveShowClis = useCallback(
    (value: string) => {
      if (String(now.current.heldShowClis ?? false) !== value) save("ShowCliWindows", value);
    },
    [save],
  );
  useOnChange(font, saveFont);
  useOnChange(String(showClis), saveShowClis);
  useOnChange(themeSetting(theme), saveTheme);
  return null;
}
