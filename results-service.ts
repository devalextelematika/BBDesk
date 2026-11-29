import { randomUUID } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { resultCapabilities, resultRecordSchema, resultPublishSchema, type ResultRecord, type ResultPublish } from "./results-contract";
import { hasWork, serverActivity } from "./state";

export async function createResultsService(bb: BbPluginApi, requestProgressCheck: (threadId: string) => void) {
  const records = new Map<string, ResultRecord>();
  for (const key of await bb.storage.kv.list("result-v1:")) {
    const parsed = resultRecordSchema.safeParse(await bb.storage.kv.get(key));
    if (parsed.success) records.set(parsed.data.id, parsed.data);
  }
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T,>(work: () => Promise<T>): Promise<T> => {
    const next = chain.then(work); chain = next.catch(() => undefined); return next;
  };
  const notify = (projectId: string) => bb.realtime.publish("dashboard-results-changed", { projectId });
  const summary = ({ content, ...rest }: ResultRecord) => rest;
  const find = (projectId: string, source: ResultRecord["source"], key: string) => [...records.values()].find(row => row.projectId === projectId && row.source.kind === source.kind && row.source.id === source.id && row.key === key);
  const isThreadProgress = (row: Pick<ResultRecord, "source" | "key">) => row.source.kind === "thread" && row.key === "progress";
  async function removeRecord(row: ResultRecord) {
    await bb.storage.kv.delete("result-v1:" + row.id);
    records.delete(row.id);
    notify(row.projectId);
    return { removed: true };
  }
  async function threadSource(threadId: string, projectId?: string) {
    const thread = await bb.sdk.threads.get({ threadId });
    if (!thread || (projectId && thread.projectId !== projectId)) throw new Error("RESULTS_THREAD_PROJECT_MISMATCH");
    return { projectId: thread.projectId, source: { kind: "thread" as const, id: thread.id, label: thread.title || thread.id } };
  }
  return {
    threadSource,
    async cleanupProgress(threadIds: readonly string[] | undefined, signal: AbortSignal) {
      const requested = threadIds && new Set(threadIds);
      const candidates = [...records.values()].filter(row => isThreadProgress(row) && (!requested || requested.has(row.source.id)));
      for (let offset = 0; offset < candidates.length && !signal.aborted; offset += 200) {
        const batch = candidates.slice(offset, offset + 200);
        const threads = await bb.sdk.threads.list({
          threadIds: [...new Set(batch.map(row => row.source.id))], includeHidden: true, limit: 200, signal,
        });
        const byId = new Map(threads.map(thread => [thread.id, thread]));
        await serial(async () => {
          for (const row of batch) {
            if (signal.aborted) return;
            // A publish that raced the status read gets its own check.
            if (records.get(row.id) !== row) continue;
            const thread = byId.get(row.source.id);
            const finished = thread && (thread.status === "idle" || thread.status === "error") && !hasWork(serverActivity(thread));
            if (!thread || finished) await removeRecord(row);
          }
        });
      }
    },
    list({ projectId, projectIds, offset = 0, limit = 100 }: { projectId?: string; projectIds?: string[]; offset?: number; limit?: number }) {
      const allowed = new Set(projectIds ?? (projectId ? [projectId] : []));
      const rows = [...records.values()].filter(row => allowed.has(row.projectId)).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
      const end = offset + Math.min(100, Math.max(1, limit));
      return { items: rows.slice(offset, end).map(summary), total: rows.length, nextOffset: end < rows.length ? end : null };
    },
    get(projectId: string, id: string) { const row = records.get(id); return row?.projectId === projectId ? structuredClone(row) : null; },
    publish(projectId: string, source: ResultRecord["source"], raw: ResultPublish) { return serial(async () => {
      const input = resultPublishSchema.parse(raw);
      if (Buffer.byteLength(JSON.stringify(input), "utf8") > resultCapabilities.maxPublicationBytes) throw new Error("RESULTS_TOO_LARGE: maximum 128 KiB; use an artifact URL for larger content");
      if (!(await bb.sdk.projects.get({ projectId }))) throw new Error("RESULTS_PROJECT_UNAVAILABLE");
      const old = find(projectId, source, input.key);
      if (input.expectedVersion !== undefined && input.expectedVersion !== (old?.version ?? 0)) throw new Error("RESULTS_VERSION_CONFLICT");
      if (!old && [...records.values()].filter(row => row.projectId === projectId).length >= resultCapabilities.maxProjectPublications) throw new Error("RESULTS_PROJECT_FULL");
      const now = Date.now();
      const row: ResultRecord = { id: old?.id ?? randomUUID(), projectId, source, key: input.key, title: input.title, content: input.content, type: input.content.type,
        version: (old?.version ?? 0) + 1, createdAt: old?.createdAt ?? now, updatedAt: now };
      await bb.storage.kv.set("result-v1:" + row.id, row); records.set(row.id, row); notify(projectId);
      if (isThreadProgress(row)) requestProgressCheck(source.id);
      return structuredClone(row);
    }); },
    remove(projectId: string, source: ResultRecord["source"], key: string, expectedVersion?: number) { return serial(async () => {
      const row = find(projectId, source, key);
      if (!row) return { removed: false };
      if (expectedVersion !== undefined && row.version !== expectedVersion) throw new Error("RESULTS_VERSION_CONFLICT");
      return removeRecord(row);
    }); },
    dismiss(projectId: string, id: string, expectedVersion: number) { return serial(async () => {
      const row = records.get(id);
      if (!row || row.projectId !== projectId) return { removed: false };
      if (row.version !== expectedVersion) throw new Error("RESULTS_VERSION_CONFLICT");
      return removeRecord(row);
    }); },
  };
}
export type ResultsService = Awaited<ReturnType<typeof createResultsService>>;
