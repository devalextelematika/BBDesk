import { useEffect, useId, useMemo, useRef, useState } from "react";
import { experimental_ProviderIcon as ProviderIcon, useSdk } from "@get-bb/plugin-sdk/app";
import { readStored, writeStored } from "../browser-storage";
import type { Language, MessageKey, Translator } from "../i18n";
import { groupProviderUsage, hasPartialUsage, minute, quotaLevel, quotaWindowKind, resetTimestamp, retainFailedUsage, summaryWindows,
  usageRefreshInterval, usageRequest, usedPercent, type UsageProvider, type UsageSnapshot } from "../provider-usage";
import { Icon } from "./ui/icon";
import { useHarnessUsage } from "../hooks/use-harness-usage";
import { harnessGroupId } from "../harness-usage-view";
import { HarnessChip, HarnessDetails, HarnessIcon, HarnessSummaryRow, harnessDescription } from "./harness-usage";

const openKey = "bb-dashboard:provider-usage-open:v1";
const windowLabels = new Map<string, MessageKey>([
  ["five-hour limit", "quotaFiveHours"],
  ["five-hour", "quotaFiveHours"],
  ["daily limit", "quotaDaily"],
  ["daily", "quotaDaily"],
  ["weekly limit", "quotaWeekly"],
  ["weekly", "quotaWeekly"],
  ["monthly limit", "quotaMonthly"],
  ["monthly", "quotaMonthly"],
  ["plan usage", "quotaPlanUsage"],
  ["chat messages", "quotaChatMessages"],
  ["code completions", "quotaCodeCompletions"],
]);
const compactWindowLabels = new Map<MessageKey, MessageKey>([
  ["quotaFiveHours", "quotaShortFiveHours"], ["quotaDaily", "quotaShortDaily"],
  ["quotaWeekly", "quotaShortWeekly"], ["quotaMonthly", "quotaShortMonthly"],
  ["quotaPlanUsage", "quotaShortPlan"], ["quotaChatMessages", "quotaShortChat"],
  ["quotaCodeCompletions", "quotaShortCompletions"],
]);

function windowLabel(label: string, tr: Translator) {
  const [, ...suffix] = label.split("·");
  const key = windowLabels.get(quotaWindowKind(label));
  return key ? [tr(key), ...suffix.map(part => part.trim())].join(" · ") : label;
}

function useProviderUsage(visible: boolean) {
  const sdk = useSdk();
  const latestSnapshot = useRef<UsageSnapshot | null>(null);
  const [result, setResult] = useState<{
    snapshot: UsageSnapshot | null; state: "loading" | "ready" | "partial" | "error"; lastSuccess: number | null;
  }>({ snapshot: null, state: "loading", lastSuccess: null });
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!visible) return;
    let pending: AbortController | null = null;
    let refreshTimer: number | undefined;
    let clockTimer: number | undefined;
    const refresh = async () => {
      if (pending || document.visibilityState !== "visible") return;
      const request = new AbortController();
      pending = request;
      try {
        const rpc = { ...usageRequest, signal: request.signal };
        const input = { ...rpc.input, maxAgeMs: usageRefreshInterval(latestSnapshot.current) };
        // An empty provider list reads the inventory and cache without collecting quotas.
        const inventory = await sdk.plugins.callRpc({ ...rpc, input: { ...input, providerIds: [] } });
        if (request.signal.aborted) return;
        const providerIds = [...new Set(inventory.machines
          .filter(machine => machine.status === "connected")
          .flatMap(machine => machine.providers.map(provider => provider.providerId)))];
        const data = providerIds.length > 0
          ? await sdk.plugins.callRpc({ ...rpc, input: { ...input, providerIds } })
          : inventory;
        if (request.signal.aborted) return;
        const partial = hasPartialUsage(data);
        const snapshot = partial ? retainFailedUsage(latestSnapshot.current, data) : data;
        latestSnapshot.current = snapshot;
        const receivedAt = Date.now();
        setResult(previous => partial
          ? { ...previous, snapshot, state: "partial" }
          : { snapshot, state: "ready", lastSuccess: receivedAt });
      } catch {
        if (!request.signal.aborted) setResult(previous => ({ ...previous, state: "error" }));
      } finally {
        if (pending === request) {
          pending = null;
          refreshTimer = window.setTimeout(refresh, usageRefreshInterval(latestSnapshot.current));
        }
      }
    };
    const stop = () => {
      pending?.abort();
      pending = null;
      window.clearTimeout(refreshTimer);
      window.clearInterval(clockTimer);
    };
    const visibilityChanged = () => {
      stop();
      if (document.visibilityState !== "visible") return;
      const tick = () => setNow(Date.now());
      tick();
      void refresh();
      clockTimer = window.setInterval(tick, minute);
    };
    visibilityChanged();
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [sdk, visible]);
  return { ...result, now };
}

function providerArtwork(provider: UsageProvider) {
  return <ProviderIcon providerKind="agent" provider={provider}
    fallback={provider.id === "acp-gh-copilot" ? "Github" : undefined} className="db-quota-icon" aria-hidden/>;
}

function durationLabel(minutes: number, language: Language, tr: Translator, compact = false) {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  const remainder = minutes % 60;
  if (compact) {
    const format = (value: number, unit: string) => new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "narrow" }).format(value);
    if (days) return [format(days, "day"), hours ? format(hours, "hour") : ""].filter(Boolean).join(" ");
    return [hours ? format(hours, "hour") : "", remainder || !hours ? format(remainder, "minute") : ""].filter(Boolean).join(" ");
  }
  const format = new Intl.NumberFormat(language);
  function unit(key: MessageKey, count: number) { return tr(key, { count, value: format.format(count) }); }
  return [days ? unit("quotaDays", days) : "", hours ? unit("quotaHours", hours) : "",
    remainder ? unit("quotaMinutes", remainder) : ""].filter(Boolean).join(" ");
}

function QuotaLine({ label, value, percent, tr }: {
  label: string; value: number; percent: Intl.NumberFormat; tr: Translator;
}) {
  const displayed = percent.format(value / 100);
  const level = quotaLevel(value);
  return <div className="db-quota-line" data-level={level}>
    <strong title={label}>{label}</strong>
    <span>{displayed}</span>
    <progress value={Math.min(100, value)} max={100} aria-label={tr("quotaUsed", { name: label, percent: displayed })}/>
  </div>;
}

type QuotaSummary = { key: string; label: string; value: number; description: string; countdown: string };

function QuotaSummaryRow({ provider, windows, tr, compact = false }: {
  provider: UsageProvider; windows: QuotaSummary[]; tr: Translator; compact?: boolean;
}) {
  const strongest = compact && windows.length > 2 ? [...windows].sort((a, b) => b.value - a.value).slice(0, 2) : windows;
  const visibleWindows = windows.filter(window => strongest.includes(window));
  const tooltip = windows.length > 0 ? provider.displayName : tr("quotaProviderUnavailable", { name: provider.displayName });
  return <span className="db-quota-summary">
    <span className="db-quota-summary-icon" title={tooltip}>{providerArtwork(provider)}</span>
    {visibleWindows.length > 0 ? <span className="db-quota-summary-windows" data-single={visibleWindows.length === 1}>
      {visibleWindows.map(({ key, label, value, description, countdown }) => <span key={key} className="db-quota-segment"
        data-level={quotaLevel(value)} title={description}>
        {!compact && <>
          <span className="db-quota-segment-label">{label}</span>
          <span className="db-quota-countdown">{countdown}</span>
        </>}
        <progress value={Math.min(100, value)} max={100} aria-label={description}/>
      </span>)}
    </span> : !compact && <span className="db-quota-subtitle" title={tooltip}>{tr("quotaUnavailableValue")}</span>}
  </span>;
}

function ProviderDetails({ provider, tr, language, now, percent }: {
  provider: UsageProvider; tr: Translator; language: Language; now: number; percent: Intl.NumberFormat;
}) {
  const dateFormat = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  const numberFormat = new Intl.NumberFormat(language);
  const currency = new Intl.NumberFormat(language, { style: "currency", currency: "USD" });
  return <>
    {provider.sources.map(source => {
      const usage = source.usage;
      const windows = usage?.windows ?? [];
      const canShowWindows = source.status === "connected" && usage?.status === "ok";
      const unavailable = source.status === "disconnected" ? "quotaDisconnected"
        : usage?.status === "unauthenticated" ? "quotaSignIn"
        : usage?.status === "expired" ? "quotaSessionExpired"
        : usage?.status === "not_installed" ? "quotaNotInstalled"
        : usage?.status === "error" ? "quotaLoadError" : "quotaNoWindows";
      return <div key={source.key} className="db-quota-source">
        {(source.account || provider.sources.length > 1) && <div className="db-quota-subtitle">
          {[source.machine, source.account].filter(Boolean).join(" · ")}
        </div>}
        {canShowWindows && usage.planLabel && <div className="db-quota-subtitle">{tr("quotaPlan", { plan: usage.planLabel })}</div>}
        {canShowWindows && usage.manualResetsAvailable != null && <div className="db-quota-manual">
          <span>{tr("quotaManualResets")}</span><strong>{tr("quotaManualAvailable", { value: numberFormat.format(usage.manualResetsAvailable) })}</strong>
        </div>}
        {canShowWindows && windows.map((window, index) => {
          const label = windowLabel(window.label, tr);
          const value = usedPercent(window);
          const timestamp = resetTimestamp(window);
          const minutes = Math.ceil((timestamp - now) / minute);
          return <div className="db-quota-window" key={index}>
            <QuotaLine label={label} value={value} percent={percent} tr={tr}/>
            <div className="db-quota-subtitle">{tr("quotaRemaining", { percent: percent.format(Math.max(0, 100 - value) / 100) })}</div>
            <div className="db-quota-subtitle">{!Number.isFinite(timestamp) ? tr("quotaResetUnknown")
              : minutes > 0 ? tr("quotaResetsIn", { duration: durationLabel(minutes, language, tr), date: dateFormat.format(timestamp) })
              : tr("quotaResetAt", { date: dateFormat.format(timestamp) })}</div>
            {window.cost && <div className="db-quota-subtitle">{tr("quotaCost", {
              used: currency.format(window.cost.usedUsdCents / 100), limit: currency.format(window.cost.limitUsdCents / 100),
            })}</div>}
          </div>;
        })}
        {(!canShowWindows || windows.length === 0) && <div className="db-quota-subtitle">{tr(unavailable)}</div>}
      </div>;
    })}
  </>;
}

export function ProviderUsageDock({ visible, tr, language }: { visible: boolean; tr: Translator; language: Language }) {
  const { snapshot, state, now, lastSuccess } = useProviderUsage(visible);
  const harness = useHarnessUsage(visible);
  const harnessShown = harness.view.kind !== "hidden";
  const [open, setOpen] = useState(() => readStored(openKey, raw => raw === true, false));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const selectors = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLSpanElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const focusAfterToggle = useRef(false);
  const panel = useId();
  const providers = useMemo(() => groupProviderUsage(snapshot), [snapshot]);
  const selected = providers.find(provider => provider.id === selectedId);
  const harnessSelected = harnessShown && selectedId === harnessGroupId;
  const percent = useMemo(() => new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 0 }), [language]);
  const resetDate = useMemo(() => new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }), [language]);
  const summaries = providers.map(provider => ({ provider, windows: summaryWindows(provider).map(([key, { source, window }]) => {
    const value = usedPercent(window);
    const displayed = percent.format(value / 100);
    const fullLabel = windowLabels.get(quotaWindowKind(window.label));
    const shortLabel = fullLabel && compactWindowLabels.get(fullLabel);
    const timestamp = resetTimestamp(window);
    const minutes = Math.ceil((timestamp - now) / minute);
    const knownReset = Number.isFinite(timestamp);
    const countdown = knownReset ? durationLabel(Math.max(0, minutes), language, tr, true) : tr("quotaUnavailableValue");
    const resetDescription = !knownReset ? tr("quotaResetUnknown")
      : minutes > 0 ? tr("quotaResetsIn", { duration: durationLabel(minutes, language, tr), date: resetDate.format(timestamp) })
      : tr("quotaResetAt", { date: resetDate.format(timestamp) });
    const usageDescription = tr("quotaSummarySource", {
      usage: tr("quotaUsed", { name: provider.displayName, percent: displayed }),
      window: windowLabel(window.label, tr),
      source: [source.machine, source.account].filter(Boolean).join(" · "),
    });
    return { key, label: shortLabel ? tr(shortLabel) : window.label, value, countdown,
      description: `${usageDescription} · ${resetDescription}` };
  }) }));
  const status = state === "loading" ? "loading" : state === "error" ? (snapshot ? "quotaStale" : "quotaLoadError")
    : state === "partial" ? "quotaPartial"
    : providers.length === 0 && !harnessShown ? "quotaNoProviders" : null;
  const warning = state === "error" || state === "partial";
  const lastSuccessMessage = warning && lastSuccess !== null ? tr("quotaLastSuccess", {
    date: new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(lastSuccess),
  }) : null;

  useEffect(() => {
    if (!focusAfterToggle.current) return;
    focusAfterToggle.current = false;
    if (open) selectors.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    else toggle.current?.focus();
  }, [open]);

  function changeOpen(next: boolean) {
    focusAfterToggle.current = true;
    setOpen(next);
    writeStored(openKey, next);
  }
  function select(id: string | null) {
    setSelectedId(id);
    if (content.current) content.current.scrollTop = 0;
  }

  const compactLabel = [tr("quotaExpand"), ...summaries.flatMap(({ provider, windows }) => windows.length > 0
    ? windows.map(window => window.description) : tr("quotaProviderUnavailable", { name: provider.displayName })),
    harnessShown && harnessDescription(harness.view, language, tr),
    status && tr(status), lastSuccessMessage].filter(Boolean).join(". ");

  return <section className="db-quota" aria-label={tr("quotaSection")} data-open={open}>
    {!open && <button type="button" ref={toggle} className="db-quota-toggle" aria-label={compactLabel}
      aria-expanded={false} aria-controls={panel} onClick={() => changeOpen(true)} onKeyDown={event => {
        const list = strip.current;
        if (!list || list.scrollWidth <= list.clientWidth || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        const edge = list.getBoundingClientRect().left;
        const limit = list.scrollWidth - list.clientWidth;
        const positions = Array.from(list.children, child => Math.min(limit, child.getBoundingClientRect().left - edge + list.scrollLeft));
        const next = event.key === "ArrowLeft"
          ? positions.reverse().find(left => left < list.scrollLeft - 1)
          : positions.find(left => left > list.scrollLeft + 1);
        if (next !== undefined) list.scrollLeft = next;
      }}>
      {providers.length === 0 && !harnessShown && <Icon name="ChartColumn" className="db-quota-icon"/>}
      <span ref={strip} className="db-quota-strip" aria-hidden="true">
        {summaries.map(({ provider, windows }) => <QuotaSummaryRow key={provider.id} provider={provider} windows={windows} tr={tr} compact/>)}
        {harnessShown && <HarnessChip view={harness.view} provider={harness.provider} language={language} tr={tr}/>}
      </span>
      {warning && status && <span className="db-quota-warning" title={[tr(status), lastSuccessMessage].filter(Boolean).join(" ")} aria-hidden>
        <Icon name="TriangleAlert" className="db-quota-icon"/>
      </span>}
    </button>}
    <div id={panel} className="db-quota-expanded" hidden={!open}>
      {open && <>
        <div className="db-quota-toolbar" ref={selectors}>
          <button type="button" className="db-quota-all" aria-pressed={!selected && !harnessSelected}
            onClick={() => select(null)}>{tr("quotaAll")}</button>
          <div className="db-quota-select" role="group" aria-label={tr("quotaProviders")}>
            {providers.map(provider => <button type="button" key={provider.id} aria-pressed={selected?.id === provider.id}
              aria-label={provider.displayName} title={provider.displayName} onClick={() => select(provider.id)}>
              {providerArtwork(provider)}
            </button>)}
            {harnessShown && <button type="button" aria-pressed={harnessSelected} aria-label={tr("harnessName")}
              title={tr("harnessName")} onClick={() => select(harnessGroupId)}>
              <HarnessIcon provider={harness.provider}/>
            </button>}
          </div>
          <button type="button" aria-expanded="true" aria-controls={panel} className="db-quota-collapse"
            aria-label={tr("quotaCollapse")} title={tr("quotaCollapse")} onClick={() => changeOpen(false)}>
            <Icon name="ChevronDown" className="db-quota-icon"/>
          </button>
        </div>
        <div ref={content} className="db-quota-content">
          {harnessSelected ? <HarnessDetails view={harness.view} lastSuccess={harness.lastSuccess} language={language} tr={tr}/>
            : selected ? <ProviderDetails provider={selected} tr={tr} language={language} now={now} percent={percent}/>
            : <>
              {summaries.map(({ provider, windows }) => <QuotaSummaryRow key={provider.id} provider={provider} windows={windows} tr={tr}/>)}
              {harnessShown && <HarnessSummaryRow view={harness.view} provider={harness.provider} language={language} tr={tr}
                onOpen={() => select(harnessGroupId)}/>}
            </>}
          {status && !harnessSelected && <div role="status">
            <p className="db-quota-subtitle">{tr(status)}</p>
            {lastSuccessMessage && <p className="db-quota-subtitle">{lastSuccessMessage}</p>}
          </div>}
        </div>
      </>}
    </div>
  </section>;
}
