import { existsSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { aggregateHarnessUsage, type HarnessCall, type HarnessUsage, type HarnessUsageRange } from "./harness-usage";

// Reads model usage from BB Harness's private database. Harness owns this file
// and may change it, so the reader is read-only, gated by schema version, and
// returns numbers and provider/model ids only, never message content.

export const supportedHarnessSchemaVersions: readonly number[] = [3];

export function harnessDatabasePath(dataDir: string) {
  return join(dataDir, "plugins", "bb--harness", "files", "harness.sqlite");
}

const callsQuery = `
SELECT json_extract(m.value, '$.responseId') AS responseId,
       json_extract(m.value, '$.provider') AS provider,
       json_extract(m.value, '$.model') AS model,
       json_extract(m.value, '$.timestamp') AS timestamp,
       json_extract(m.value, '$.usage.totalTokens') AS totalTokens,
       json_extract(m.value, '$.usage.cacheRead') AS cacheRead,
       json_extract(m.value, '$.usage.cost.total') AS cost,
       json_extract(m.value, '$.usage.cost.totalFromProvider') AS costFromProvider
FROM entries e, json_each(e.record, '$.model') m
WHERE json_extract(e.record, '$.kind') = 'pi.assistant'
  AND json_extract(m.value, '$.usage') IS NOT NULL`;

type Row = Record<string, unknown>;
const count = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const text = (value: unknown) => typeof value === "string" && value.length > 0;

/** A call from one row, or null when the row has unexpected types. */
export function harnessCallFromRow(row: Row): HarnessCall | null {
  const { responseId, provider, model, timestamp, totalTokens, cacheRead, cost, costFromProvider } = row;
  if (!text(provider) || !text(model) || !count(timestamp) || !count(totalTokens)) return null;
  if (cacheRead != null && !count(cacheRead)) return null;
  if (cost != null && !count(cost)) return null;
  return {
    responseId: text(responseId) ? responseId as string : null,
    provider: provider as string,
    model: model as string,
    timestamp: timestamp as number,
    totalTokens: totalTokens as number,
    cacheRead: (cacheRead as number | null) ?? 0,
    cost: (cost as number | null) ?? null,
    // SQLite returns JSON booleans as 1 and 0.
    costFromProvider: costFromProvider == null ? null : costFromProvider === 1 || costFromProvider === true,
  };
}

type Snapshot = { key: string; calls: HarnessCall[]; historyStartsAt: number | null };
type Loaded = { status: "ok"; snapshot: Snapshot } | { status: "no_database" | "unsupported_schema" | "error" };

let sqlite: Promise<typeof import("node:sqlite")> | undefined;
// Loaded on first use so a runtime without node:sqlite fails this RPC only.
const loadSqlite = () => sqlite ??= import("node:sqlite");

export function createHarnessUsageReader(options: { path: () => string; log: (message: string) => void; now?: () => number }) {
  const now = options.now ?? Date.now;
  let cached: Snapshot | null = null;

  function snapshot(db: DatabaseSync): Loaded {
    const schema = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('durable_schema', 'entries')").all();
    if (schema.length !== 2) return { status: "unsupported_schema" };
    const version = db.prepare("SELECT version FROM durable_schema").get()?.version;
    if (typeof version !== "number" || !supportedHarnessSchemaVersions.includes(version)) return { status: "unsupported_schema" };
    // New, rewritten or removed entries change this key; otherwise the last scan is reused.
    const marker = db.prepare("SELECT max(id) AS maxId, count(*) AS rows FROM entries").get();
    const key = `${version}:${marker?.maxId}:${marker?.rows}`;
    if (cached?.key === key) return { status: "ok", snapshot: cached };
    const calls: HarnessCall[] = [];
    let skipped = 0;
    let historyStartsAt: number | null = null;
    for (const row of db.prepare(callsQuery).all()) {
      const call = harnessCallFromRow(row);
      if (!call) { skipped += 1; continue; }
      calls.push(call);
      if (historyStartsAt === null || call.timestamp < historyStartsAt) historyStartsAt = call.timestamp;
    }
    if (skipped > 0) options.log(`Harness usage: skipped ${skipped} records with unexpected fields`);
    cached = { key, calls, historyStartsAt };
    return { status: "ok", snapshot: cached };
  }

  async function load(): Promise<Loaded> {
    const path = options.path();
    if (!existsSync(path)) return { status: "no_database" };
    let db: DatabaseSync | undefined;
    try {
      const { DatabaseSync } = await loadSqlite();
      db = new DatabaseSync(path, { readOnly: true });
      db.exec("PRAGMA busy_timeout = 200");
      return snapshot(db);
    } catch (error) {
      options.log(`Harness usage: ${error instanceof Error ? error.message : String(error)}`);
      return { status: "error" };
    } finally {
      try { db?.close(); } catch { /* already closed */ }
    }
  }

  return {
    async read(range: HarnessUsageRange): Promise<HarnessUsage> {
      const loaded = await load();
      const generatedAt = now();
      if (loaded.status !== "ok") return { status: loaded.status, generatedAt, historyStartsAt: null, providers: [] };
      const { calls, historyStartsAt } = loaded.snapshot;
      const inRange = calls.filter(call => call.timestamp >= range.from && call.timestamp < range.to);
      return { status: "ok", generatedAt, historyStartsAt, providers: aggregateHarnessUsage(inRange) };
    },
  };
}
