import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { harnessDatabasePath } from '../../harness-usage-source.ts';

// A BB data directory with a Harness database in the verified schema-3 shape.
export const day = 86_400_000;
export const now = Date.UTC(2026, 11, 11, 12);

export const assistant = (changes = {}, usage = {}) => ({
  kind: 'pi.assistant', conversationId: 1,
  model: [{ role: 'assistant', content: [{ type: 'text', text: 'secret message text' }], api: 'openai-responses',
    provider: 'openai', model: 'gpt-6.2-sol', responseId: null, timestamp: now - day, stopReason: 'stop',
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, totalFromProvider: false }, ...usage },
    ...changes }],
});

/** The two verified calls inside the period, one call outside it, and noise. */
export const controlRecords = () => [
  assistant({ responseId: 'r1', timestamp: now - 2 * day }, { input: 9210, output: 5, totalTokens: 9215, cost: { total: 0.01847, totalFromProvider: false } }),
  assistant({ responseId: 'r2', timestamp: now - day }, { input: 9382, output: 11, totalTokens: 9393, cost: { total: 0.018874, totalFromProvider: false } }),
  assistant({ responseId: 'r0', timestamp: now - 20 * day }, { totalTokens: 500, cost: { total: 0.001, totalFromProvider: false } }),
  assistant({ responseId: 'r2', timestamp: now - day }, { totalTokens: 9393 }),
  { kind: 'pi.user', model: [{ role: 'user', content: 'hello', timestamp: now - day }] },
  { kind: 'pi.assistant', model: [{ role: 'assistant', provider: 'openai', model: 'gpt-6.2-sol', timestamp: now - day }] },
  assistant({ responseId: 'bad' }, { totalTokens: 'many' }),
];

export function createHarnessDataDir({ version = 3, records = controlRecords(), database = true } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'bbdesk-harness-'));
  const path = harnessDatabasePath(dataDir);
  if (database) {
    mkdirSync(dirname(path), { recursive: true });
    const db = new DatabaseSync(path);
    db.exec(`PRAGMA journal_mode = WAL;
      CREATE TABLE durable_schema (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), version INTEGER NOT NULL) STRICT;
      CREATE TABLE entries (id INTEGER PRIMARY KEY, conversation_id INTEGER NOT NULL, head INTEGER, commit_seq INTEGER NOT NULL,
        record TEXT NOT NULL CHECK (json_valid(record))) STRICT;`);
    db.prepare('INSERT INTO durable_schema VALUES (1, ?)').run(version);
    db.close();
    append(path, records);
  }
  return { dataDir, path, cleanup: () => rmSync(dataDir, { recursive: true, force: true }) };
}

export function append(path, records) {
  const db = new DatabaseSync(path);
  const insert = db.prepare('INSERT INTO entries (conversation_id, commit_seq, record) VALUES (1, 1, ?)');
  for (const record of records) insert.run(JSON.stringify(record));
  db.close();
}
