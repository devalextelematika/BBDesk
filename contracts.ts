import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { progressInstructionSchema } from "./automatic-progress";
import { resultListSchema, resultPageSchema, resultPublishSchema, resultRecordSchema } from "./results-contract";
import { harnessUsageInputSchema, harnessUsageOutputSchema } from "./harness-usage";

const id = z.string().min(1).max(200);
const projectSchema = z.object({ id, enabled: z.boolean(), connectedAt: z.number().nonnegative() });
export const configSchema = z.object({
  projects: z.array(projectSchema).refine(projects => projects.filter(project => project.enabled).length <= 100, "At most 100 projects can be enabled"),
  launcher: z.array(z.object({ id, label: z.string().min(1).max(200) })).max(100),
  sharedPool: z.boolean().default(true),
  backgroundThreads: z.object({ enabled: z.boolean(), substrings: z.array(z.string().trim().min(1).max(200)).max(100), since: z.number().nonnegative() }).optional(),
});
export const trackedSchema = z.object({ id, projectId: id, visible: z.boolean(), pinned: z.boolean().optional(), latestAttentionAt: z.number(), hiddenAttentionAt: z.number(), backgroundMatched: z.boolean().optional(), backgroundExposed: z.boolean().optional() });
export type DashboardConfig = z.infer<typeof configSchema>;
export type DashboardSnapshot = { config: DashboardConfig; tracked: z.infer<typeof trackedSchema>[]; syncError: string | null; syncedAt: number | null };

const kind = z.enum(["project", "app"]);
export const catalogChangeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add"), kind, id, label: z.string().trim().min(1).max(200).optional() }),
  z.object({ type: z.literal("remove"), kind, id }),
  z.object({ type: z.literal("move"), kind, id, targetId: id, after: z.boolean().default(false) }),
  z.object({ type: z.literal("restore"), kind, id, label: z.string().trim().min(1).max(200).optional(), previousId: id.optional(), nextId: id.optional() }),
  z.object({ type: z.literal("rename"), id, label: z.string().trim().min(1).max(200) }),
  z.object({ type: z.literal("pool"), enabled: z.boolean() }),
  z.object({ type: z.literal("background"), enabled: z.boolean(), substrings: z.array(z.string().trim().min(1).max(200)).max(100) }),
]);
export type CatalogChange = z.infer<typeof catalogChangeSchema>;
export type CatalogKind = z.infer<typeof kind>;

export const rpcContract = defineRpcContract({
  automatic_progress_set: { input: z.object({ enabled: z.boolean() }), output: z.object({ enabled: z.boolean() }) },
  progress_instructions_set: { input: z.object({ text: progressInstructionSchema }), output: z.object({ text: progressInstructionSchema }) },
  results_v1_capabilities: { input: z.null(), output: z.object({ version: z.literal(1), types: z.array(z.string()), maxPublicationBytes: z.number(), maxProjectPublications: z.number(), maxPageSize: z.number() }) },
  results_v1_list: { input: resultListSchema, output: resultPageSchema },
  results_v1_feed: { input: z.object({ offset: z.number().int().nonnegative().default(0), limit: z.number().int().min(1).max(100).default(100) }), output: resultPageSchema },
  results_v1_get: { input: z.object({ projectId: id, id }), output: resultRecordSchema.nullable() },
  results_v1_publish: { input: resultPublishSchema.extend({ projectId: id }), output: resultRecordSchema },
  results_v1_remove: { input: z.object({ projectId: id, key: id, expectedVersion: z.number().int().positive().optional() }), output: z.object({ removed: z.boolean() }) },
  results_v1_dismiss: { input: z.object({ projectId: id, id, expectedVersion: z.number().int().positive() }), output: z.object({ removed: z.boolean() }) },
  harness_usage_v1: { input: harnessUsageInputSchema, output: harnessUsageOutputSchema },
  snapshot: { input: z.null(), output: z.object({ config: configSchema, tracked: z.array(trackedSchema), syncError: z.string().nullable(), syncedAt: z.number().nullable() }) },
  projects_set: { input: z.object({ ids: z.array(id).max(100), sharedPool: z.boolean().optional() }), output: configSchema },
  launcher_set: { input: z.object({ items: configSchema.shape.launcher }), output: configSchema },
  catalog_change: { input: catalogChangeSchema, output: configSchema },
  thread_pin: { input: z.object({ threadId: id, pinned: z.boolean() }), output: z.object({ pinned: z.boolean() }) },
  thread_hide: { input: z.object({ threadId: id }), output: z.object({ hidden: z.boolean(), undoToken: z.string().optional() }) },
  thread_restore: { input: z.object({ threadId: id, undoToken: z.string().min(1).max(200) }), output: z.object({ restored: z.boolean() }) },
});
