import { useEffect, useRef, useState } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../contracts";
import type { ResultRecord, ResultSummary } from "../results-contract";
import type { Translator } from "../i18n";
import { ResultContent } from "./result-content";
import { Icon } from "./ui/icon";

export function ResultColumn({ summary, projectName, active, onActivate, onSeen, onRemove, removing, tr }: {
  summary: ResultSummary; projectName: string; active: boolean;
  onActivate(): void; onSeen(id: string, version: number): void; tr: Translator;
  onRemove(): void; removing: boolean;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const column = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === "undefined");
  const [record, setRecord] = useState<ResultRecord | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || !column.current) { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => setVisible(entries.some(entry => entry.isIntersecting)), {
      root: column.current.parentElement, rootMargin: "0px 240px", threshold: 0,
    });
    observer.observe(column.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    let live = true;
    setFailed(false);
    void rpc.call("results_v1_get", { projectId: summary.projectId, id: summary.id }).then(row => {
      if (!live) return;
      if (!row) { setFailed(true); return; }
      setRecord(row); onSeen(row.id, row.version);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [summary.id, summary.projectId, summary.version, visible, retry, rpc, onSeen]);
  const caption = projectName + " → " + summary.source.label + " · " + summary.title;
  return <section ref={column} className="db-result-column" role="group" aria-label={caption} data-result-id={summary.id} data-active={active}
    onPointerDown={onActivate} onFocusCapture={onActivate}>
    <div className="db-result-column-toolbar">
      <button type="button" className="db-result-column-heading" title={caption + " · " + new Date(summary.updatedAt).toLocaleString()} aria-pressed={active} onClick={onActivate}>{caption}</button>
      <button type="button" className="db-icon-btn db-result-remove" aria-label={tr("resultsRemove")} title={tr("resultsRemove") + " · " + summary.title} disabled={removing}
        onClick={event => { event.stopPropagation(); onRemove(); }}><Icon name="Trash2"/></button>
    </div>
    {failed && <div className="db-results-error" role="alert">{tr("resultsError")} <button onClick={() => setRetry(p => p + 1)}>{tr("resultsRetry")}</button></div>}
    <div className="db-results-content" aria-busy={!failed && record?.id !== summary.id}>
      {record && record.id === summary.id ? <ResultContent row={record} tr={tr}/> : !failed ? <span role="status">{tr("resultsLoading")}</span> : null}
    </div>
  </section>;
}
