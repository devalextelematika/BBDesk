import type { ProgressContent, StagesContent } from "../results-contract";
import { progressModel, stagesModel } from "../results-display";
import type { Translator } from "../i18n";
import { Icon } from "./ui/icon";

function formatters(tr: Translator) {
  const locale = tr("numberLocale");
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const full = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });
  const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  return {
    number: (value: number) => number.format(value),
    time: (value: string | number) => full.format(new Date(value)),
    // Same-day estimates only need the clock time.
    eta: (value: string) => {
      const date = new Date(value);
      return date.toDateString() === new Date().toDateString() ? clock.format(date) : full.format(date);
    },
  };
}

function Bar({ fraction, label }: { fraction: number; label: string }) {
  return <div className="db-indicator-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)} aria-valuetext={label}>
    <span style={{ inlineSize: Math.round(fraction * 10_000) / 100 + "%" }}/>
  </div>;
}

export function ProgressView({ content, updatedAt, tr }: { content: ProgressContent; updatedAt: number; tr: Translator }) {
  const format = formatters(tr);
  const { fraction, percent } = progressModel(content);
  const value = tr("resultsProgressValue", { current: format.number(content.current), target: format.number(content.target), unit: content.unit, percent });
  return <div className="db-indicator" data-kind="progress">
    <Bar fraction={fraction} label={value}/>
    <p className="db-indicator-label"><strong>{value}</strong>
      {content.operation && <span> · {content.operation}</span>}
      {content.estimatedEndAt && <span className="db-indicator-muted"> · {tr("resultsProgressEta", { time: format.eta(content.estimatedEndAt) })}</span>}
    </p>
    <details className="db-indicator-details">
      <summary>{tr("resultsDetails")}</summary>
      <ul>
        {content.start !== 0 && <li>{tr("resultsProgressStart", { value: format.number(content.start) + " " + content.unit })}</li>}
        {content.startedAt && <li>{tr("resultsStartedAt", { time: format.time(content.startedAt) })}</li>}
        <li>{tr("resultsUpdatedAt", { time: format.time(updatedAt) })}</li>
      </ul>
    </details>
  </div>;
}

export function StagesView({ content, updatedAt, tr }: { content: StagesContent; updatedAt: number; tr: Translator }) {
  const format = formatters(tr);
  const model = stagesModel(content);
  const summary = tr("resultsStagesComplete", { done: model.done, total: model.total }) + (model.current ? " · " + model.current.title : "");
  const stateLabel = { done: tr("resultsStageDone"), current: tr("resultsStageCurrent"), pending: tr("resultsStagePending") };
  return <div className="db-indicator" data-kind="stages" data-mode={model.mode}>
    {model.mode === "scale"
      ? <ol className="db-stage-scale" role="img" aria-label={tr("resultsStagesLabel") + ": " + summary}>
        {content.stages.map((stage, index) => <li key={index} data-state={stage.state} title={(index + 1) + ". " + stage.title + " · " + stateLabel[stage.state]}>
          <span className="db-stage-marker">{stage.state === "done" && <Icon name="Check"/>}</span>
        </li>)}
      </ol>
      : <Bar fraction={model.fraction} label={summary}/>}
    <p className="db-indicator-label">{tr("resultsStagesComplete", { done: model.done, total: model.total })}
      {model.current && <> · <strong>{model.current.title}</strong></>}
    </p>
    <details className="db-indicator-details">
      <summary>{tr("resultsDetails")}</summary>
      <ol className="db-stage-list">
        {content.stages.map((stage, index) => <li key={index} data-state={stage.state}>{stage.title} <span className="db-indicator-muted">· {stateLabel[stage.state]}</span></li>)}
      </ol>
      <p>{tr("resultsUpdatedAt", { time: format.time(updatedAt) })}</p>
    </details>
  </div>;
}
