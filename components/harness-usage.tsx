import { experimental_ProviderIcon as ProviderIcon } from "@get-bb/plugin-sdk/app";
import type { Language, Translator } from "../i18n";
import type { HarnessProviderUsage, HarnessUsage } from "../harness-usage";
import { cacheShare, compactTokens, harnessPeriodDays, harnessProviderName, harnessTopModel, harnessTotals,
  type HarnessView } from "../harness-usage-view";

type ProviderRecord = { id: string; logoUrl?: string | null; icon?: { glyph: string } | null };
const days = harnessPeriodDays;

export function HarnessIcon({ provider }: { provider: ProviderRecord }) {
  return <ProviderIcon providerKind="agent" provider={provider} fallback="Layers" className="db-quota-icon" aria-hidden/>;
}

function formats(language: Language) {
  const number = new Intl.NumberFormat(language);
  return {
    tokens: (value: number) => number.format(value),
    cost: (value: number) => new Intl.NumberFormat(language, {
      style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: value > 0 && value < 1 ? 3 : 2,
    }).format(value),
    percent: (value: number) => new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 0 }).format(value),
    date: (value: number) => new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(value),
    time: (value: number) => new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(value),
  };
}

function costText(costUsd: number | null, estimated: boolean, language: Language, tr: Translator) {
  if (costUsd === null) return tr("harnessNoData");
  const value = formats(language).cost(costUsd);
  return estimated ? tr("harnessEstimated", { value }) : value;
}

/** Text of a non-data state, or null when there is data to show. */
export function harnessStatusText(view: HarnessView, tr: Translator) {
  switch (view.kind) {
    case "loading": return tr("loading");
    case "noDatabase": return tr("harnessNoDatabase");
    case "unsupported": return tr("harnessUnsupported");
    case "error": return tr("harnessError");
    default: return null;
  }
}

/** Accessible description of the collapsed chip. */
export function harnessDescription(view: HarnessView, language: Language, tr: Translator) {
  if (view.kind !== "data") return [tr("harnessName"), harnessStatusText(view, tr)].filter(Boolean).join(": ");
  const total = harnessTotals(view.usage).totalTokens;
  return tr("harnessChipLabel", { tokens: formats(language).tokens(total), days });
}

export function HarnessChip({ view, provider, language, tr }: {
  view: HarnessView; provider: ProviderRecord; language: Language; tr: Translator;
}) {
  const value = view.kind === "data" ? compactTokens(harnessTotals(view.usage).totalTokens, language) : "—";
  return <span className="db-harness-chip" title={harnessDescription(view, language, tr)}>
    <HarnessIcon provider={provider}/>
    <span>{value}</span>
  </span>;
}

export function HarnessSummaryRow({ view, provider, language, tr, onOpen }: {
  view: HarnessView; provider: ProviderRecord; language: Language; tr: Translator; onOpen(): void;
}) {
  const format = formats(language);
  let main: string, detail: string | null = null;
  if (view.kind === "data") {
    const totals = harnessTotals(view.usage);
    const top = harnessTopModel(view.usage);
    main = format.tokens(totals.totalTokens);
    detail = view.empty ? tr("harnessNoCalls", { days })
      : [costText(totals.costUsd, totals.costEstimated, language, tr), top && tr("harnessTopModel", { model: top })].filter(Boolean).join(" · ");
  } else {
    main = "—";
    detail = harnessStatusText(view, tr);
  }
  // A button: the Harness icon may scroll out of view in a crowded provider row.
  return <button type="button" className="db-quota-summary db-harness-summary" title={tr("harnessOpen")} onClick={onOpen}>
    <span className="db-quota-summary-icon"><HarnessIcon provider={provider}/></span>
    <span className="db-harness-summary-body">
      <span className="db-harness-headline"><span>{tr("harnessSummaryTitle", { days })}</span><strong>{main}</strong></span>
      {detail && <span className="db-quota-subtitle">{detail}</span>}
    </span>
  </button>;
}

function ProviderBlock({ provider, language, tr }: { provider: HarnessProviderUsage; language: Language; tr: Translator }) {
  const format = formats(language);
  const name = harnessProviderName(provider.providerId);
  return <div className="db-harness-provider">
    <div className="db-harness-provider-head">
      <span className="db-harness-badge" aria-hidden>{name.slice(0, 1).toUpperCase()}</span>
      <strong title={provider.providerId}>{name}</strong>
      <span>{format.tokens(provider.totalTokens)}</span>
    </div>
    {provider.models.map(model => <div className="db-harness-model" key={model.modelId}>
      <span title={model.modelId}>{model.modelId}</span>
      <span>{format.tokens(model.totalTokens)}</span>
      <span className="db-harness-cost">{costText(model.costUsd, model.costEstimated, language, tr)}</span>
    </div>)}
  </div>;
}

export function HarnessDetails({ view, lastSuccess, language, tr }: {
  view: HarnessView; lastSuccess: number | null; language: Language; tr: Translator;
}) {
  const format = formats(language);
  const status = harnessStatusText(view, tr);
  if (view.kind !== "data") {
    return <div className="db-quota-source" role="status">
      <div className="db-quota-subtitle">{tr("harnessPeriod", { days })}</div>
      <p className="db-harness-state" data-tone={view.kind === "loading" || view.kind === "noDatabase" ? "muted" : "error"}>{status}</p>
      {view.kind === "error" && lastSuccess !== null && <p className="db-quota-subtitle">{tr("quotaLastSuccess", { date: format.time(lastSuccess) })}</p>}
    </div>;
  }
  const usage: HarnessUsage = view.usage;
  const totals = harnessTotals(usage);
  return <div className="db-quota-source">
    <div className="db-quota-subtitle">{tr("harnessPeriod", { days })}</div>
    {view.historyStartsAt !== null && <p className="db-harness-state" data-tone="muted" data-history>
      {tr("harnessHistoryFrom", { date: format.date(view.historyStartsAt) })}</p>}
    {view.stale && <p className="db-harness-state" data-tone="error">{tr("harnessError")}</p>}
    <div className="db-harness-total">
      <strong>{format.tokens(totals.totalTokens)}</strong>
      <span className="db-quota-subtitle">{tr("harnessTokensCost", {
        count: totals.totalTokens, cost: costText(totals.costUsd, totals.costEstimated, language, tr) })}</span>
    </div>
    {view.empty ? <p className="db-harness-state" data-tone="muted">{tr("harnessNoCalls", { days })}</p>
      : usage.providers.map(provider => <ProviderBlock key={provider.providerId} provider={provider} language={language} tr={tr}/>)}
    {!view.empty && <div className="db-quota-subtitle">{[
      totals.cacheReadTokens > 0 ? tr("harnessCacheShare", { percent: format.percent(cacheShare(totals)) }) : null,
      lastSuccess !== null ? tr("harnessUpdated", { date: format.time(lastSuccess) }) : null,
    ].filter(Boolean).join(" · ")}</div>}
  </div>;
}
