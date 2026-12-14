import type { HarnessUsage, HarnessUsageRange } from "./harness-usage";

// Display model for the BB Harness group in the provider usage dock. Pure functions.

export const harnessGroupId = "bb-harness:usage";
export const harnessProviderId = "bb-harness";
export const harnessPeriodDays = 7;

/** The last seven calendar days including today, in the browser's time zone. */
export function harnessPeriod(now: number): HarnessUsageRange {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (harnessPeriodDays - 1));
  // The upper bound is exclusive; include a call recorded at this very millisecond.
  return { from: start.getTime(), to: now + 1 };
}

const providerNames = new Map([
  ["anthropic", "Anthropic"], ["openai", "OpenAI"], ["openai-codex", "OpenAI Codex"], ["google", "Google"],
  ["deepseek", "DeepSeek"], ["mistral", "Mistral"], ["xai", "xAI"], ["openrouter", "OpenRouter"], ["groq", "Groq"],
]);
export function harnessProviderName(providerId: string) {
  return providerNames.get(providerId) ?? providerId;
}

export function compactTokens(value: number, language: string) {
  return new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export type HarnessTotals = { totalTokens: number; cacheReadTokens: number; costUsd: number | null; costEstimated: boolean };

export function harnessTotals(usage: HarnessUsage): HarnessTotals {
  let costUsd: number | null = null;
  let totalTokens = 0, cacheReadTokens = 0, costEstimated = false;
  for (const provider of usage.providers) {
    totalTokens += provider.totalTokens;
    cacheReadTokens += provider.cacheReadTokens;
    if (provider.costUsd !== null) costUsd = (costUsd ?? 0) + provider.costUsd;
    costEstimated ||= provider.costEstimated;
  }
  return { totalTokens, cacheReadTokens, costUsd, costEstimated };
}

/** The model with the most tokens across providers, or null without calls. */
export function harnessTopModel(usage: HarnessUsage) {
  let top: { modelId: string; totalTokens: number } | null = null;
  for (const provider of usage.providers) {
    for (const model of provider.models) {
      if (!top || model.totalTokens > top.totalTokens) top = model;
    }
  }
  return top?.modelId ?? null;
}

export function cacheShare(totals: Pick<HarnessTotals, "totalTokens" | "cacheReadTokens">) {
  return totals.totalTokens > 0 ? totals.cacheReadTokens / totals.totalTokens : 0;
}

export type HarnessView =
  | { kind: "hidden" }
  | { kind: "loading" }
  | { kind: "noDatabase" | "unsupported" | "error" }
  | { kind: "data"; usage: HarnessUsage; empty: boolean; historyStartsAt: number | null; stale: boolean };

/**
 * Chooses what the Harness group shows. `latest` is the last response, `lastOk`
 * the last successful one. Without Harness installed and without its database
 * the group is hidden.
 */
export function harnessView(args: {
  installed: boolean; latest: HarnessUsage | null; lastOk: HarnessUsage | null; failed: boolean; range: HarnessUsageRange | null;
}): HarnessView {
  const { installed, latest, lastOk, failed, range } = args;
  if (!latest && !failed) return installed ? { kind: "loading" } : { kind: "hidden" };
  if (latest?.status === "no_database") return installed ? { kind: "noDatabase" } : { kind: "hidden" };
  if (latest?.status === "unsupported_schema") return { kind: "unsupported" };
  const usage = latest?.status === "ok" ? latest : lastOk;
  if (!usage) return installed || latest ? { kind: "error" } : { kind: "hidden" };
  const stale = usage !== latest;
  // History that begins inside the period may be missing older calls.
  const partial = usage.historyStartsAt !== null && range !== null && usage.historyStartsAt > range.from;
  return { kind: "data", usage, empty: usage.providers.length === 0, historyStartsAt: partial ? usage.historyStartsAt : null, stale };
}
