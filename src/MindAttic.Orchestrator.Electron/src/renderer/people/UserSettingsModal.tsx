import { Button, FormRow, Modal, Select, Textbox } from "@mindattic/electron-react";
import { useState } from "react";
import { host } from "../host";
import { cliWindowsChoice, cliWindowsShow, type CliWindowsChoice, DEFAULT_FIVE_HOUR_PERCENT, DEFAULT_WEEKLY_PERCENT, limitParams } from "./people";
import "./people.css";

export interface UserSettingsModalProps {
  /** The login being edited; the modal is closed while undefined. */
  readonly email: string | undefined;
  readonly onClose: () => void;
}

/**
 * WPF's User Settings modal: the account's email (its ID, never edited), its name, and its own 5-hour and weekly cutoffs as
 * /org limit sets them. Defaults fills in the default cutoffs; Save renames the login when its name changed (cmd.users.rename,
 * run by Core, M.ORCH-T4036) and sends cmd.orgs.limit. Show CLI windows (M.ORCH-T4926) is the login's own choice, which wins over
 * the global one in Settings > Dashboard: follow it, always show the CLI's own window, or always run headless
 * (cmd.login.setCliWindows, sent only when it changed).
 */
export function UserSettingsModal({ email, onClose }: UserSettingsModalProps) {
  return email ? <UserSettingsForm key={email} email={email} onClose={onClose} /> : null;
}

function UserSettingsForm({ email, onClose }: { readonly email: string; readonly onClose: () => void }) {
  const user = host.useHostState("users")?.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  const chart = host.useHostState("charts")?.charts.find((c) => c.email.toLowerCase() === email.toLowerCase());
  const [fiveHour, setFiveHour] = useState(chart ? String(chart.fiveHourCutoffPercent) : "");
  const [weekly, setWeekly] = useState(chart ? String(chart.weeklyCutoffPercent) : "");
  const [name, setName] = useState(user?.title ?? "");
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const preferences = host.useHostState("preferences");
  const heldWindows = cliWindowsChoice(preferences?.cliWindowsByLogin, email);
  const [windows, setWindows] = useState<CliWindowsChoice>(heldWindows);
  const setCliWindows = host.useHostCall("cmd.login.setCliWindows");
  const limit = host.useHostCall("cmd.orgs.limit");
  const rename = host.useHostCall("cmd.users.rename");

  const save = async () => {
    const { params, problem: issue } = limitParams(email, weekly, fiveHour);
    setProblem(issue);
    if (!params) return;
    const newName = name.trim();
    if (newName !== "" && newName !== user?.title && !(await rename.call({ email, newName }))) return;
    if (windows !== heldWindows && !(await setCliWindows.call({ login: email, show: cliWindowsShow(windows) }))) return;
    if ((await limit.call(params)) !== undefined) onClose();
  };
  const error = problem ?? rename.error?.message ?? setCliWindows.error?.message ?? limit.error?.message;
  const globalWord = preferences?.showCliWindows ? "shown" : "headless";
  const footer = (
    <>
      <Button
        title="Fill in the default cutoffs, 98% of the 5-hour window and 90% of the week; Save keeps them"
        onClick={() => {
          setFiveHour(String(DEFAULT_FIVE_HOUR_PERCENT));
          setWeekly(String(DEFAULT_WEEKLY_PERCENT));
        }}
      >
        Defaults
      </Button>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" busy={limit.loading || rename.loading || setCliWindows.loading} onClick={() => void save()}>
        Save
      </Button>
    </>
  );
  return (
    <Modal open onClose={onClose} title="User Settings" footer={footer}>
      <div className="orch-people" data-testid="user-settings">
        <FormRow label="Email" layout="vertical" hint="The account's ID: it can't be changed">
          <Textbox value={email} readOnly />
        </FormRow>
        <FormRow label="Name" layout="vertical" hint="What the Orchestrator calls this login, on its tab.">
          <Textbox value={name} onValueChange={setName} aria-label="Name" />
        </FormRow>
        <FormRow label="5-hour cutoff (% of the 5-hour window)" layout="vertical">
          <Textbox value={fiveHour} onValueChange={setFiveHour} aria-label="5-hour cutoff percent" />
        </FormRow>
        <FormRow label="Weekly cutoff (% of the week)" layout="vertical">
          <Textbox value={weekly} onValueChange={setWeekly} aria-label="Weekly cutoff percent" />
        </FormRow>
        <FormRow
          label="Show CLI windows"
          layout="vertical"
          hint="Whether this login's CLIs also open in their own window. Its choice wins over Settings > Dashboard's."
        >
          <Select
            aria-label="Show CLI windows"
            options={[
              { value: "global", label: `Follow Settings (now ${globalWord})` },
              { value: "show", label: "Show: open each CLI's own window" },
              { value: "hide", label: "Hide: run headless, shown only here" },
            ]}
            value={windows}
            onValueChange={(value) => {
              setWindows(value as CliWindowsChoice);
            }}
          />
        </FormRow>
        {error ? (
          <p className="orch-people__error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
