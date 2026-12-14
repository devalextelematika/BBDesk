import '../../scripts/test-loader.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createFakePluginHost } from '@get-bb/plugin-sdk/testing';
import plugin from '../../server.ts';
import { createHarnessUsageReader } from '../../harness-usage-source.ts';
import { append, assistant, createHarnessDataDir, day, now } from '../helpers/harness-fixture.mjs';

const week = { from: now - 7 * day, to: now };

async function withPlugin(options, run) {
  const fixture = createHarnessDataDir(options);
  const h = createFakePluginHost({ dataDir: fixture.dataDir });
  try {
    await plugin(h.bb);
    await run(range => h.harness.behavior.callRpc('harness_usage_v1', range), fixture, h);
  } finally {
    await h.harness.lifecycle.dispose();
    fixture.cleanup();
  }
}

test('harness_usage_v1 sums the two control calls to 18 608 and ignores calls outside the period', () => withPlugin({}, async call => {
  const usage = await call(week);
  assert.equal(usage.status, 'ok');
  assert.deepEqual(usage.providers.map(provider => [provider.providerId, provider.totalTokens]), [['openai', 18608]]);
  const [model] = usage.providers[0].models;
  assert.deepEqual([model.modelId, model.calls, model.totalTokens, model.costEstimated], ['gpt-6.2-sol', 2, 18608, true]);
  assert.ok(Math.abs(model.costUsd - 0.037344) < 1e-9);
  assert.equal(usage.historyStartsAt, now - 20 * day);
  assert.deepEqual(await call(week).then(again => again.providers), usage.providers);
}));

test('the response carries aggregates only, never message text', () => withPlugin({}, async call => {
  const usage = await call(week);
  assert.doesNotMatch(JSON.stringify(usage), /secret message text/);
}));

test('the period boundary is inclusive at from and exclusive at to', () => withPlugin({}, async call => {
  const usage = await call({ from: now - 2 * day, to: now - day });
  assert.equal(usage.providers[0].totalTokens, 9215);
}));

test('an empty period returns ok with no providers', () => withPlugin({}, async call => {
  const usage = await call({ from: now - 15 * day, to: now - 10 * day });
  assert.deepEqual([usage.status, usage.providers], ['ok', []]);
}));

test('statuses for a missing database, an unknown schema and an unreadable file', async () => {
  await withPlugin({ database: false }, async call => {
    assert.deepEqual(await call(week).then(usage => [usage.status, usage.providers, usage.historyStartsAt]), ['no_database', [], null]);
  });
  await withPlugin({ version: 4 }, async call => {
    assert.equal((await call(week)).status, 'unsupported_schema');
  });
  await withPlugin({}, async (call, fixture) => {
    const db = new DatabaseSync(fixture.path);
    db.exec('DROP TABLE durable_schema');
    db.close();
    assert.equal((await call(week)).status, 'unsupported_schema');
  });
  await withPlugin({ database: false }, async (call, fixture) => {
    const { mkdirSync } = await import('node:fs');
    const { dirname } = await import('node:path');
    mkdirSync(dirname(fixture.path), { recursive: true });
    writeFileSync(fixture.path, 'not a database');
    assert.equal((await call(week)).status, 'error');
  });
});

test('an invalid period is rejected by the contract', () => withPlugin({}, async call => {
  await assert.rejects(call({ from: now, to: now }));
  await assert.rejects(call({ from: now - 40 * day, to: now }));
}));

test('a Harness failure leaves the other RPC methods working', () => withPlugin({ version: 99 }, async (call, _fixture, h) => {
  assert.equal((await call(week)).status, 'unsupported_schema');
  assert.ok(await h.harness.behavior.callRpc('snapshot', null));
}));

test('new and removed records are picked up after a cached read', async () => {
  const fixture = createHarnessDataDir();
  const logs = [];
  const reader = createHarnessUsageReader({ path: () => fixture.path, log: message => logs.push(message), now: () => now });
  try {
    assert.equal((await reader.read(week)).providers[0].totalTokens, 18608);
    assert.match(logs.join('\n'), /skipped 1 records/);
    append(fixture.path, [assistant({ responseId: 'r3', provider: 'anthropic', model: 'claude-sonnet-5-5', timestamp: now - 1000 }, { totalTokens: 42310, cacheRead: 30000 })]);
    const grown = await reader.read(week);
    assert.deepEqual(grown.providers.map(provider => [provider.providerId, provider.totalTokens, provider.cacheReadTokens]),
      [['anthropic', 42310, 30000], ['openai', 18608, 0]]);
    const db = new DatabaseSync(fixture.path);
    db.exec("DELETE FROM entries WHERE json_extract(record, '$.model[0].responseId') = 'r0'");
    db.close();
    assert.equal((await reader.read(week)).historyStartsAt, now - 2 * day);
  } finally { fixture.cleanup(); }
});
