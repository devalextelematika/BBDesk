import '../../scripts/test-loader.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateHarnessUsage, harnessUsageInputSchema } from '../../harness-usage.ts';

const call = (changes = {}) => ({ responseId: null, provider: 'openai', model: 'gpt-6.2-sol', timestamp: 1,
  totalTokens: 0, cacheRead: 0, cost: null, costFromProvider: null, ...changes });

test('two OpenAI calls through Harness add up to 18 608 tokens with an estimated cost', () => {
  const [openai, ...rest] = aggregateHarnessUsage([
    call({ responseId: 'r1', totalTokens: 9215, cost: 0.01847, costFromProvider: false }),
    call({ responseId: 'r2', totalTokens: 9393, cost: 0.018874, costFromProvider: false }),
  ]);
  assert.equal(rest.length, 0);
  assert.equal(openai.providerId, 'openai');
  assert.equal(openai.totalTokens, 18608);
  assert.ok(Math.abs(openai.costUsd - 0.037344) < 1e-9);
  assert.equal(openai.costEstimated, true);
  assert.deepEqual(openai.models.map(model => [model.modelId, model.calls, model.totalTokens]), [['gpt-6.2-sol', 2, 18608]]);
});

test('a repeated responseId is counted once; calls without an id are all counted', () => {
  const [openai] = aggregateHarnessUsage([
    call({ responseId: 'r1', totalTokens: 100 }), call({ responseId: 'r1', totalTokens: 100 }),
    call({ totalTokens: 5 }), call({ totalTokens: 5 }),
  ]);
  assert.equal(openai.totalTokens, 110);
  assert.equal(openai.models[0].calls, 3);
});

test('cost is exact only when every call has a provider-reported cost', () => {
  const [exact] = aggregateHarnessUsage([call({ cost: 0.5, costFromProvider: true })]);
  assert.deepEqual([exact.costUsd, exact.costEstimated], [0.5, false]);
  const [mixed] = aggregateHarnessUsage([call({ cost: 0.5, costFromProvider: true }), call({ cost: 0.25, costFromProvider: false })]);
  assert.deepEqual([mixed.costUsd, mixed.costEstimated], [0.75, true]);
  const [partial] = aggregateHarnessUsage([call({ cost: 0.5, costFromProvider: true }), call({ cost: null })]);
  assert.deepEqual([partial.costUsd, partial.costEstimated], [0.5, true]);
  const [missing] = aggregateHarnessUsage([call({ cost: null })]);
  assert.equal(missing.costUsd, null);
});

test('cache-read tokens are summed separately as part of the total', () => {
  const [openai] = aggregateHarnessUsage([call({ totalTokens: 1000, cacheRead: 600 }), call({ totalTokens: 500, cacheRead: 0 })]);
  assert.deepEqual([openai.totalTokens, openai.cacheReadTokens], [1500, 600]);
});

test('providers and models are sorted by tokens, then by id', () => {
  const providers = aggregateHarnessUsage([
    call({ provider: 'openai', model: 'b', totalTokens: 10 }),
    call({ provider: 'openai', model: 'a', totalTokens: 10 }),
    call({ provider: 'openai', model: 'c', totalTokens: 30 }),
    call({ provider: 'anthropic', model: 'x', totalTokens: 100 }),
  ]);
  assert.deepEqual(providers.map(provider => provider.providerId), ['anthropic', 'openai']);
  assert.deepEqual(providers[1].models.map(model => model.modelId), ['c', 'a', 'b']);
});

test('no calls give no providers', () => {
  assert.deepEqual(aggregateHarnessUsage([]), []);
});

test('the range must be positive and at most 31 days', () => {
  assert.ok(harnessUsageInputSchema.safeParse({ from: 0, to: 7 * 86_400_000 }).success);
  assert.equal(harnessUsageInputSchema.safeParse({ from: 10, to: 10 }).success, false);
  assert.equal(harnessUsageInputSchema.safeParse({ from: 0, to: 32 * 86_400_000 }).success, false);
});
