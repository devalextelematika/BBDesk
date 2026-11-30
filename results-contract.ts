import { z } from "zod";

const id = z.string().min(1).max(200);
const text = z.string().max(120_000);
export const resourceUrl = z.string().max(8000).refine(value => {
  try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password; }
  catch { return false; }
}, "Use an absolute HTTP(S) resource URL, not a local file path");
const timestamp = z.iso.datetime({ offset: true });
const label = (max: number) => z.string().trim().min(1).max(max);
// Display thresholds live in results-display.ts; the stored plan keeps every stage.
export const stageStates = ["done", "current", "pending"] as const;
export const maxStages = 200;
export const progressContentSchema = z.object({
  type: z.literal("progress"), start: z.number().finite(), current: z.number().finite(), target: z.number().finite(), unit: label(60),
  operation: label(200).optional(), startedAt: timestamp.optional(), estimatedEndAt: timestamp.optional(),
}).refine(value => value.start !== value.target, "start and target must differ");
export const stagesContentSchema = z.object({
  type: z.literal("stages"), stages: z.array(z.object({ title: label(200), state: z.enum(stageStates) })).min(1).max(maxStages),
}).refine(value => value.stages.filter(stage => stage.state === "current").length <= 1, "At most one stage can be current");
export const resultContentSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("markdown"), text: text.min(1) }),
  z.object({ type: z.literal("mermaid"), text: text.min(1) }),
  z.object({ type: z.literal("table"), columns: z.array(z.string().max(200)).min(1).max(50), rows: z.array(z.array(z.union([z.string().max(8000), z.number().finite(), z.boolean(), z.null()])).max(50)).max(1000) }).refine(value => value.rows.every(row => row.length === value.columns.length), "Rows must match columns"),
  z.object({ type: z.literal("image"), url: resourceUrl, alt: z.string().min(1).max(1000) }),
  z.object({ type: z.literal("artifact"), url: resourceUrl, description: z.string().max(2000).optional() }),
  z.object({ type: z.literal("webview"), html: text.min(1) }),
  progressContentSchema,
  stagesContentSchema,
]);
export const resultTypes = ["markdown", "mermaid", "table", "image", "artifact", "webview", "progress", "stages"] as const;
export const resultPublishSchema = z.object({
  key: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/),
  title: z.string().trim().min(1).max(200), content: resultContentSchema,
  expectedVersion: z.number().int().nonnegative().optional(),
});
export const resultSourceSchema = z.object({ kind: z.enum(["thread", "plugin"]), id, label: z.string().max(300) });
export const resultSummarySchema = z.object({ id, projectId: id, source: resultSourceSchema, key: id, title: id,
  type: z.enum(resultTypes),
  version: z.number().int().positive(), createdAt: z.number(), updatedAt: z.number() });
export const resultRecordSchema = resultSummarySchema.extend({ content: resultContentSchema });
export const resultScopeSchema = z.object({ projectId: id });
export const resultListSchema = resultScopeSchema.extend({ offset: z.number().int().nonnegative().default(0), limit: z.number().int().min(1).max(100).default(100) });
export const resultPageSchema = z.object({ items: z.array(resultSummarySchema), total: z.number(), nextOffset: z.number().nullable() });
export const resultCapabilities = { version: 1, types: resultTypes, maxPublicationBytes: 131072, maxProjectPublications: 200, maxPageSize: 100 } as const;
export type ResultRecord = z.infer<typeof resultRecordSchema>;
export type ResultSummary = z.infer<typeof resultSummarySchema>;
export type ResultPublish = z.infer<typeof resultPublishSchema>;
export type ProgressContent = z.infer<typeof progressContentSchema>;
export type StagesContent = z.infer<typeof stagesContentSchema>;
