import { useEffect, useRef, useState } from "react";
import { useRpc, useSettings } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../contracts";
import type { Translator } from "../i18n";
import { defaultProgressInstructions, progressInstructionLimit } from "../automatic-progress";

export function AutomaticProgressSetting({ tr }: { tr: Translator }) {
  const { values, isLoading } = useSettings();
  const rpc = useRpc<typeof rpcContract>();
  const [enabled, setEnabled] = useState(values?.automaticProgress === true);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<boolean | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => setEnabled(values?.automaticProgress === true), [values?.automaticProgress]);
  async function save(next: boolean) {
    if (busy.current) return;
    busy.current = true; setPending(true); setFailed(null);
    try {
      const saved = await rpc.call("automatic_progress_set", { enabled: next });
      if (mounted.current) setEnabled(saved.enabled);
    } catch { if (mounted.current) setFailed(next); }
    finally { busy.current = false; if (mounted.current) setPending(false); }
  }
  return <div className="db-background-settings">
    <label><input type="checkbox" checked={enabled} disabled={pending || isLoading || !values} aria-describedby="db-automatic-progress-description"
      onChange={event => void save(event.target.checked)}/>{tr("automaticProgressSetting")}</label>
    <p id="db-automatic-progress-description" className="db-muted">{tr("automaticProgressDescription")}</p>
    {failed !== null && <p role="alert">{tr("actionFailed")} <button type="button" className="db-button" disabled={pending} onClick={() => void save(failed)}>{tr("retry")}</button></p>}
    {values && <ProgressInstructionsEditor tr={tr} language={values.language} disabled={isLoading}
      storedText={typeof values.progressInstructions === "string" ? values.progressInstructions : ""}/>}
  </div>;
}

function ProgressInstructionsEditor({ tr, language, disabled, storedText }: {
  tr: Translator;
  language: unknown;
  disabled: boolean;
  storedText: string;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const [savedText, setSavedText] = useState(storedText);
  const [draft, setDraft] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  useEffect(() => setSavedText(storedText), [storedText]);

  const currentText = savedText || defaultProgressInstructions(language);
  const text = draft ?? currentText;
  const dirty = text !== currentText;
  const busy = status === "saving";
  async function save(next: string) {
    setStatus("saving");
    try {
      const saved = await rpc.call("progress_instructions_set", { text: next });
      setSavedText(saved.text);
      setDraft(null);
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  return <>
    <label className="db-background-label" htmlFor="db-progress-instructions">{tr("progressInstructionsLabel")}</label>
    <p id="db-progress-instructions-description" className="db-muted">{tr("progressInstructionsDescription")}</p>
    <textarea id="db-progress-instructions" className="db-input db-background-input" rows={8}
      aria-describedby="db-progress-instructions-description" disabled={disabled || busy} maxLength={progressInstructionLimit}
      value={text} onChange={event => { setDraft(event.target.value); setStatus("idle"); }}/>
    <div className="db-progress-instructions-actions">
      <button type="button" className="db-button" disabled={disabled || busy || !dirty || !text.trim()}
        onClick={() => void save(text)}>{tr("progressInstructionsSave")}</button>
      <button type="button" className="db-button" disabled={disabled || busy || (!savedText && !dirty)}
        onClick={() => void save("")}>{tr("progressInstructionsReset")}</button>
      <span role="status" className="db-muted">{busy ? tr("saving") : status === "saved" ? tr("progressInstructionsSaved") : ""}</span>
    </div>
    {status === "error" && <p role="alert">{tr("actionFailed")}</p>}
  </>;
}
