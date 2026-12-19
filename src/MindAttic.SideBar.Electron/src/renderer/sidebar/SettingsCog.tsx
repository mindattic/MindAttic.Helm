import { NumberBox, Range, Select, Textbox, Toggle, toast, useFocusTrap } from "@mindattic/electron-react";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { HOTKEY_CAPTURE_EVENT, type HotkeyName } from "../../shared/hotkeyTrouble";
import { DWELL_MS_SLIDER, LINGER_MS_SLIDER, SLIDE_MS_SLIDER, type SlideSettings } from "../../shared/slide";
import { host } from "../host";
import { orchestratorNative } from "../native";
import {
  DRAG_THRESHOLD_MAX,
  DRAG_THRESHOLD_MIN,
  setCliPrefs,
  STUCK_CHOICES,
  useCliPrefs,
  WARM_CHOICES,
} from "./cliPrefs";
import {
  draftProblem,
  filterSettings,
  groupSettings,
  isDefault,
  shownValue,
  type SettingRow,
  placesOf,
  sliderOf,
} from "./settingsList";
import { SlideSettingsPanel } from "./SlideSettingsPanel";

/** The cog: a rounded-box gear. */
function CogIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M6.9 1h2.2l.4 1.9c.4.1.8.3 1.1.5l1.7-1 1.5 1.5-1 1.7c.2.3.4.7.5 1.1l1.9.4v2.2l-1.9.4c-.1.4-.3.8-.5 1.1l1 1.7-1.5 1.5-1.7-1c-.3.2-.7.4-1.1.5L9.1 15H6.9l-.4-1.9c-.4-.1-.8-.3-1.1-.5l-1.7 1-1.5-1.5 1-1.7c-.2-.3-.4-.7-.5-1.1L1 9.1V6.9l1.9-.4c.1-.4.3-.8.5-1.1l-1-1.7 1.5-1.5 1.7 1c.3-.2.7-.4 1.1-.5L6.9 1Zm1.1 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z"
      />
    </svg>
  );
}

/** A slide-in slider: moves as it is dragged, saved when let go. */
function MsSlider({
  label,
  value,
  limits,
  onSave,
  unit = "ms",
  zeroLabel,
  bare = false,
}: {
  readonly label: string;
  /** Just the slider, for a row that shows its own label. */
  readonly bare?: boolean;
  readonly value: number;
  readonly limits: { readonly min: number; readonly max: number; readonly step: number };
  readonly onSave: (ms: number) => void;
  /** The value's unit as the slider shows it; ms when none. */
  readonly unit?: string;
  /** What 0 reads as, when it means something of its own ("Instant"). */
  readonly zeroLabel?: string;
}) {
  const [moving, setMoving] = useState(value);
  const [saved, setSaved] = useState(value);
  if (saved !== value) {
    setSaved(value);
    setMoving(value);
  }
  const release = () => {
    if (moving !== value) onSave(moving);
  };
  const range = (
    <Range
      aria-label={label}
      min={limits.min}
      max={limits.max}
      step={limits.step}
      value={moving}
      onValueChange={setMoving}
      onPointerUp={release}
      onKeyUp={release}
      onBlur={release}
      showValue
      formatValue={(amount) => (amount === 0 && zeroLabel ? zeroLabel : `${String(amount)} ${unit}`)}
    />
  );
  // Inside a setting row (M.ORCH-T5206) the row already shows the label.
  if (bare) return range;
  return (
    <label className="orch-settings-cog__row">
      <span className="orch-settings-cog__label">{label}</span>
      {range}
    </label>
  );
}

/** The Slide-in section (M.ORCH-T5139): slide.json's slide and fade lengths, through the native bridge; absent outside Electron. */
function SlideSection() {
  // Read once (bughunt M.ORCH-T5465): a new object every call re-ran the read below after every render, without end.
  const [native] = useState(orchestratorNative);
  const [settings, setSettings] = useState<SlideSettings | undefined>(undefined);
  useEffect(() => {
    void native?.slideSettings?.().then(setSettings);
  }, [native]);
  if (!native?.setSlideSettings || !settings) return null;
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
  return (
    <section className="orch-settings-cog__section">
      <h3 className="orch-settings-cog__heading">Slide-in</h3>
      {/* M.ORCH-T5147: one speed for the slide and the overlay's fade; 0 (the default) is instant. */}
      <MsSlider
        label="Slide & fade in"
        value={settings.slideMs}
        limits={SLIDE_MS_SLIDER}
        zeroLabel="Instant"
        onSave={(slideMs) => void save({ slideMs })}
      />
      {/* M.ORCH-T5427: how long the pointer rests on the edge before it slides in. */}
      <MsSlider
        label="Edge wait before sliding in"
        value={settings.dwellMs}
        limits={DWELL_MS_SLIDER}
        zeroLabel="At once"
        onSave={(dwellMs) => void save({ dwellMs })}
      />
      {/* M.ORCH-T5424: unpinned, how long it holds after the pointer leaves before it snaps shut; 0 shuts it at once. */}
      <MsSlider
        label="Linger before closing"
        value={settings.lingerMs}
        limits={LINGER_MS_SLIDER}
        zeroLabel="At once"
        onSave={(lingerMs) => void save({ lingerMs })}
      />
    </section>
  );
}

/** One minutes choice of the sidebar's own preferences. */
function MinutesRow({
  label,
  value,
  choices,
  name,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly choices: readonly number[];
  readonly name: (minutes: number) => string;
  readonly onChange: (minutes: number) => void;
}) {
  return (
    <div className="orch-settings-cog__row">
      <span className="orch-settings-cog__label">{label}</span>
      <Select
        aria-label={label}
        options={choices.map((minutes) => ({ value: minutes, label: name(minutes) }))}
        value={value}
        onValueChange={onChange}
      />
    </div>
  );
}

/** The Sidebar section: this window's own tunables (cliPrefs, localStorage), not Vault settings. */
function SidebarSection() {
  const prefs = useCliPrefs();
  return (
    <section className="orch-settings-cog__section">
      <h3 className="orch-settings-cog__heading">Sidebar</h3>
      {/* M.ORCH-T5140: how far the pointer must move, button held, before a row drag starts; less is a click. */}
      <MsSlider
        label="Drag starts after"
        value={prefs.dragThreshold}
        limits={{ min: DRAG_THRESHOLD_MIN, max: DRAG_THRESHOLD_MAX, step: 1 }}
        unit="px"
        onSave={(dragThreshold) => {
          setCliPrefs({ dragThreshold });
        }}
      />
      <MinutesRow
        label="Warm after"
        value={prefs.warmMinutes}
        choices={WARM_CHOICES}
        name={(minutes) => `${String(minutes)} minutes waiting`}
        onChange={(warmMinutes) => {
          setCliPrefs({ warmMinutes });
        }}
      />
      <MinutesRow
        label="Stuck after"
        value={prefs.stuckMinutes}
        choices={STUCK_CHOICES}
        name={(minutes) => (minutes === 0 ? "Off (don't watch)" : `${String(minutes)} minutes unchanged`)}
        onChange={(stuckMinutes) => {
          setCliPrefs({ stuckMinutes });
        }}
      />
    </section>
  );
}

/** One setting's editor, fitted to its kind: a switch, a number in its range, its choices, or text. */
function SettingEditor({ row, onSave }: { readonly row: SettingRow; readonly onSave: (value: string) => void }) {
  const [draft, setDraft] = useState(row.value ?? "");
  const commit = () => {
    if (draft !== (row.value ?? "")) onSave(draft);
  };
  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") commit();
  };
  const name = row.label;
  if (row.kind === "bool")
    return (
      <Toggle
        aria-label={name}
        checked={row.value === "true"}
        disabled={row.readOnly}
        onCheckedChange={(on) => {
          onSave(on ? "true" : "false");
        }}
      />
    );
  if (row.choices)
    return (
      <Select
        aria-label={name}
        options={row.choices.map((choice) => ({ value: choice, label: choice === "" ? "(none)" : choice }))}
        value={row.value ?? ""}
        disabled={row.readOnly}
        onValueChange={onSave}
      />
    );
  const slider = sliderOf(row);
  if (slider && !row.readOnly)
    return (
      <MsSlider
        label={name}
        bare
        value={Number(row.value ?? row.defaultValue ?? slider.min)}
        limits={slider}
        unit={slider.unit}
        onSave={(value) => {
          onSave(String(value));
        }}
      />
    );
  if (row.kind === "int" || row.kind === "number") {
    const number = draft.trim() === "" ? null : Number(draft);
    return (
      <NumberBox
        aria-label={name}
        value={number !== null && Number.isFinite(number) ? number : null}
        min={row.min ?? undefined}
        max={row.max ?? undefined}
        step={row.kind === "int" ? 1 : 0.1}
        // As many places as the value or its default has (M.ORCH-T5148): 50 reads "50", not "50.000000".
        precision={row.kind === "int" ? 0 : placesOf(number, row.defaultValue)}
        disabled={row.readOnly}
        invalid={draftProblem(row, draft) !== undefined}
        onValueChange={(value) => {
          setDraft(value === null ? "" : String(value));
        }}
        onBlur={commit}
        onKeyDown={onEnter}
      />
    );
  }
  return (
    <Textbox
      aria-label={name}
      value={draft}
      disabled={row.readOnly}
      invalid={draftProblem(row, draft) !== undefined}
      onValueChange={setDraft}
      onBlur={commit}
      onKeyDown={onEnter}
    />
  );
}

/**
 * The settings cog (M.ORCH-T5131): a rounded-box gear in the sidebar's upper right that opens every Vault setting the engine
 * knows (cmd.settings.list), by section and searchable, each with its value, default, help and an editor fitted to its kind,
 * saved through cmd.settings.set with the engine's refusal shown under the row. The Slide-in section's sliders (M.ORCH-T5139)
 * write slide.json through the native bridge. Escape closes it (role="dialog", so the slide-in leaves the key to it); "Open in
 * Vault app" opens MindAttic.Vault.Desktop for the settings this panel doesn't edit.
 */
export function SettingsCog() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // M.ORCH-T5260: the hotkey banner's Change opens this window on the Slide-in section, capturing that hotkey.
  const [ask, setAsk] = useState<HotkeyName | undefined>(undefined);
  useEffect(() => {
    const capture = (event: Event) => {
      if (open) return; // The section, already showing, takes it itself.
      setQuery("");
      setAsk((event as CustomEvent<unknown>).detail === "nextHotkey" ? "nextHotkey" : "hotkey");
      setOpen(true);
    };
    globalThis.addEventListener(HOTKEY_CAPTURE_EVENT, capture);
    return () => {
      globalThis.removeEventListener(HOTKEY_CAPTURE_EVENT, capture);
    };
  }, [open]);
  const [failed, setFailed] = useState<{ readonly name: string; readonly message?: string } | undefined>(undefined);
  const list = host.useHostCall("cmd.settings.list");
  const set = host.useHostCall("cmd.settings.set");
  const vault = host.useHostCall("cmd.settings.openVault");
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useFocusTrap(panel, open, { initialFocus: search });

  const { call: load } = list;
  const reload = useCallback(() => void load({}), [load]);
  useEffect(() => {
    if (open) reload();
  }, [open, reload]);

  const sections = useMemo(() => groupSettings(filterSettings(list.data ?? [], query)), [list.data, query]);

  const save = async (row: SettingRow, value: string) => {
    const problem = draftProblem(row, value);
    if (problem) {
      setFailed({ name: row.name, message: problem });
      return;
    }
    setFailed(undefined);
    const ok = await set.call({ setting: row.name, value: value.trim() === "" ? undefined : value.trim() });
    if (ok !== true)
      setFailed({ name: row.name, message: ok === false ? "The engine didn't take that value." : undefined });
    reload();
  };

  const close = () => {
    setOpen(false);
    setAsk(undefined);
    setFailed(undefined);
  };

  return (
    <>
      <button
        type="button"
        className="orch-settings-cog__button"
        aria-label="Settings"
        title="Settings: every Vault setting"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setOpen(true);
        }}
      >
        <CogIcon />
      </button>
      {open && (
        <div
          ref={panel}
          className="orch-settings-cog__panel"
          role="dialog"
          aria-modal="true"
          aria-label="Settings"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            event.stopPropagation();
            close();
          }}
        >
          <header className="orch-settings-cog__header">
            <h2 className="orch-settings-cog__title">Settings</h2>
            <button type="button" className="orch-settings-cog__close" aria-label="Close settings" onClick={close}>
              <span className="ma-icon" aria-hidden="true">
                {"\uE8BB"}
              </span>
            </button>
          </header>
          <Textbox ref={search} type="search" placeholder="Find a setting" value={query} onValueChange={setQuery} />
          <div className="orch-settings-cog__body">
            {query.trim() === "" && (
              <>
                <SlideSettingsPanel ask={ask} />
                <SlideSection />
                <SidebarSection />
              </>
            )}
            {list.error && (
              <p className="orch-settings-cog__error">{`The settings couldn't be read: ${list.error.message}`}</p>
            )}
            {list.data && sections.length === 0 && <p className="orch-settings-cog__muted">No setting matches.</p>}
            {sections.map((section) => (
              <section key={section.section} className="orch-settings-cog__section">
                <h3 className="orch-settings-cog__heading">{section.section}</h3>
                {section.rows.map((row) => (
                  <div key={row.name} className="orch-settings-cog__setting">
                    <div className="orch-settings-cog__row">
                      <span className="orch-settings-cog__label" title={row.name}>
                        {row.label}
                      </span>
                      <SettingEditor key={row.value ?? ""} row={row} onSave={(value) => void save(row, value)} />
                    </div>
                    {row.description && <p className="orch-settings-cog__muted">{row.description}</p>}
                    <p className="orch-settings-cog__muted">
                      {`Default: ${shownValue(row.defaultValue)}`}
                      {!isDefault(row) && !row.readOnly && (
                        <button
                          type="button"
                          className="orch-settings-cog__reset"
                          onClick={() => void save(row, row.defaultValue ?? "")}
                        >
                          Reset
                        </button>
                      )}
                    </p>
                    {failed?.name === row.name && (
                      <p className="orch-settings-cog__error" role="alert">
                        {failed.message ?? set.error?.message ?? "The engine refused that value."}
                      </p>
                    )}
                  </div>
                ))}
              </section>
            ))}
          </div>
          <footer className="orch-settings-cog__footer">
            <button
              type="button"
              className="orch-settings-cog__link"
              onClick={() =>
                void vault.call({}).then((opened) => {
                  if (opened !== true)
                    toast({
                      kind: "warning",
                      title: "Vault didn't open",
                      message: "MindAttic.Vault.Desktop isn't installed or couldn't be opened.",
                    });
                })
              }
            >
              Open in Vault app
            </button>
          </footer>
        </div>
      )}
    </>
  );
}
