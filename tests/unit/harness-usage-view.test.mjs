import '../../scripts/test-loader.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cacheShare, compactTokens, harnessPeriod, harnessTopModel, harnessTotals, harnessView } from '../../harness-usage-view.ts';

const usage = (providers = [], changes = {}) => ({ status: 'ok', generatedAt: 1, historyStartsAt: null, providers, ...changes });
const provider = (providerId, models) => ({
  providerId, models,
  totalTokens: models.reduce((sum, model) => sum + model.totalTokens, 0),
  cacheReadTokens: models.reduce((sum, model) => sum + model.cacheReadTokens, 0),
  costUsd: models.some(model => model.costUsd !== null) ? models.reduce((sum, model) => sum + (model.costUsd ?? 0), 0) : null,
  costEstimated: models.some(model => model.costEstimated),
});
const model = (modelId, totalTokens, changes = {}) => ({ modelId, calls: 1, totalTokens, cacheReadTokens: 0, costUsd: null, costEstimated: true, ...changes });

function inTimeZone(zone, run) {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  try { run(); } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
}

test('the period starts at local midnight six days ago and includes the current moment', () => {
  inTimeZone('Asia/Novosibirsk', () => {
    // 11 Dec 2026, 23:30 in Novosibirsk (UTC+7) is 16:30 UTC.
    const now = Date.UTC(2026, 11, 11, 16, 30);
    const { from, to } = harnessPeriod(now);
    assert.equal(from, Date.UTC(2026, 11, 4, 17, 0)); // 5 Dec 00:00 local
    assert.equal(to, now + 1);
    const lateCall = Date.UTC(2026, 11, 4, 16, 59); // 4 Dec 23:59 local: outside
    assert.ok(lateCall < from);
  });
  inTimeZone('UTC', () => {
    const now = Date.UTC(2026, 11, 11, 0, 5);
    assert.equal(harnessPeriod(now).from, Date.UTC(2026, 11, 5));
  });
});

test('compact token counts follow the interface language', () => {
  assert.equal(compactTokens(67058, 'en'), '67.1K');
  assert.equal(compactTokens(67058, 'ru').replace(/\s/g, ' '), '67,1 тыс.');
  assert.equal(compactTokens(0, 'en'), '0');
});

test('totals, top model and cache share across providers', () => {
  const data = usage([
    provider('anthropic', [model('claude-sonnet-5-5', 42310, { cacheReadTokens: 30000, costUsd: 0.13, costEstimated: false })]),
    provider('openai', [model('gpt-6.2-sol', 18608, { costUsd: 0.037 }), model('gpt-6.2-mini', 6140)]),
  ]);
  const totals = harnessTotals(data);
  assert.equal(totals.totalTokens, 67058);
  assert.ok(Math.abs(totals.costUsd - 0.167) < 1e-9);
  assert.equal(totals.costEstimated, true);
  assert.equal(harnessTopModel(data), 'claude-sonnet-5-5');
  assert.ok(Math.abs(cacheShare(totals) - 30000 / 67058) < 1e-9);
  assert.equal(harnessTopModel(usage()), null);
  assert.equal(cacheShare({ totalTokens: 0, cacheReadTokens: 0 }), 0);
});

test('the group state for every response and installation case', () => {
  const range = { from: 1000, to: 2000 };
  const view = changes => harnessView({ installed: true, latest: null, lastOk: null, failed: false, range, ...changes });
  assert.equal(view({}).kind, 'loading');
  assert.equal(view({ installed: false }).kind, 'hidden');
  assert.equal(view({ latest: usage([], { status: 'no_database' }) }).kind, 'noDatabase');
  assert.equal(view({ installed: false, latest: usage([], { status: 'no_database' }) }).kind, 'hidden');
  assert.equal(view({ installed: false, latest: usage([], { status: 'unsupported_schema' }) }).kind, 'unsupported');
  assert.equal(view({ failed: true }).kind, 'error');
  assert.equal(view({ installed: false, failed: true }).kind, 'hidden');
  assert.equal(view({ latest: usage([], { status: 'error' }), failed: true }).kind, 'error');

  const ok = usage([provider('openai', [model('gpt-6.2-sol', 10)])], { historyStartsAt: 500 });
  assert.deepEqual(view({ latest: ok, lastOk: ok }), { kind: 'data', usage: ok, empty: false, historyStartsAt: null, stale: false });
  const stale = view({ latest: usage([], { status: 'error' }), lastOk: ok, failed: true });
  assert.deepEqual([stale.kind, stale.stale], ['data', true]);
  const empty = usage([], { historyStartsAt: 1500 });
  assert.deepEqual(view({ latest: empty, lastOk: empty }), { kind: 'data', usage: empty, empty: true, historyStartsAt: 1500, stale: false });
});
