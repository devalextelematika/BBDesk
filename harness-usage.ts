import { z } from "zod";

// Usage of models called through BB Harness, aggregated from its local history.
// Pure module: no SDK or SQLite dependency, shared by the server and the app.

const day = 86_400_000;
export const harnessUsageMaxRange = 31 * day;

export const harnessUsageInputSchema = z.object({
  from: z.number().int().nonnegative(),
  to: z.number().int().positive(),
}).refine(range => range.to > range.from && range.to - range.from <= harnessUsageMaxRange, "Invalid Harness usage range");

const tokens = z.number().nonnegative();
const cost = z.number().nonnegative().nullable();
const modelUsageSchema = z.object({
  modelId: z.string(),
  calls: z.number().int().nonnegative(),
  totalTokens: tokens,
  cacheReadTokens: tokens,
  costUsd: cost,
  costEstimated: z.boolean(),
});
const providerUsageSchema = z.object({
  providerId: z.string(),
  totalTokens: tokens,
  cacheReadTokens: tokens,
  costUsd: cost,
  costEstimated: z.boolean(),
  models: z.array(modelUsageSchema),
});
export const harnessUsageOutputSchema = z.object({
  status: z.enum(["ok", "no_database", "unsupported_schema", "error"]),
  generatedAt: z.number(),
  historyStartsAt: z.number().nullable(),
  providers: z.array(providerUsageSchema),
});

export type HarnessUsageRange = z.infer<typeof harnessUsageInputSchema>;
export type HarnessUsage = z.infer<typeof harnessUsageOutputSchema>;
export type HarnessProviderUsage = z.infer<typeof providerUsageSchema>;
export type HarnessModelUsage = z.infer<typeof modelUsageSchema>;

export type HarnessCall = {
  responseId: string | null;
  provider: string;
  model: string;
  timestamp: number;
  totalTokens: number;
  cacheRead: number;
  cost: number | null;
  costFromProvider: boolean | null;
};

type Totals = { calls: number; totalTokens: number; cacheReadTokens: number; costUsd: number | null; costEstimated: boolean };

function emptyTotals(): Totals {
  return { calls: 0, totalTokens: 0, cacheReadTokens: 0, costUsd: null, costEstimated: false };
}

function add(totals: Totals, call: HarnessCall) {
  totals.calls += 1;
  totals.totalTokens += call.totalTokens;
  totals.cacheReadTokens += call.cacheRead;
  if (call.cost !== null) totals.costUsd = (totals.costUsd ?? 0) + call.cost;
  // A cost is exact only when the provider reported it; a missing cost leaves the sum incomplete.
  if (call.cost === null || call.costFromProvider !== true) totals.costEstimated = true;
}

const byTokens = <T extends { totalTokens: number }>(id: (item: T) => string) =>
  (a: T, b: T) => b.totalTokens - a.totalTokens || id(a).localeCompare(id(b));

export function aggregateHarnessUsage(calls: readonly HarnessCall[]): HarnessProviderUsage[] {
  const seen = new Set<string>();
  const providers = new Map<string, { totals: Totals; models: Map<string, Totals> }>();
  for (const call of calls) {
    if (call.responseId) {
      if (seen.has(call.responseId)) continue;
      seen.add(call.responseId);
    }
    let provider = providers.get(call.provider);
    if (!provider) providers.set(call.provider, provider = { totals: emptyTotals(), models: new Map() });
    let model = provider.models.get(call.model);
    if (!model) provider.models.set(call.model, model = emptyTotals());
    add(provider.totals, call);
    add(model, call);
  }
  return [...providers].map(([providerId, { totals, models }]) => ({
    providerId,
    totalTokens: totals.totalTokens,
    cacheReadTokens: totals.cacheReadTokens,
    costUsd: totals.costUsd,
    costEstimated: totals.costEstimated,
    models: [...models].map(([modelId, model]) => ({ modelId, ...model }))
      .sort(byTokens<HarnessModelUsage>(model => model.modelId)),
  })).sort(byTokens<HarnessProviderUsage>(provider => provider.providerId));
}
