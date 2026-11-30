import '../../scripts/test-loader.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakePluginHost, makeThreadResponse } from '@get-bb/plugin-sdk/testing';
import plugin from '../../server.ts';
import { activityFixture, activityTest } from '../helpers/activity.mjs';
import { listRow } from '../helpers/backend.mjs';
const publication = { key: 'status', title: 'Build status', content: { type: 'markdown', text: '**Passed**' } };
const ctx = (threadId = 't1') => ({ threadId, projectId: 'p1', signal: new AbortController().signal });
const caller = pluginId => ({ experimental_caller: { kind: 'plugin', pluginId } });
async function host() {
  const host = createFakePluginHost({ pluginId: 'dashboard', sdk: {
    threads: { get: async ({ threadId }) => makeThreadResponse({ id: threadId, projectId: threadId === 'foreign' ? 'p2' : 'p1', title: threadId }) },
    projects: { get: async ({ projectId }) => ({ id: projectId }) },
  } });
  await plugin(host.bb); return host;
}
async function publish(host, threadId = 't1', input = publication) {
  const result = await host.harness.behavior.callAgentTool('dashboard_publish', input, ctx(threadId));
  return JSON.parse(typeof result === 'string' ? result : result.content[0].text);
}
test('thread keys are isolated; updates retain identity and reject stale versions', async () => {
  const h = await host();
  try {
    const first = await publish(h), second = await publish(h, 't2');
    assert.notEqual(first.id, second.id);
    const changed = await publish(h, 't1', { ...publication, expectedVersion: 1, title: 'Updated' });
    assert.equal(changed.id, first.id); assert.equal(changed.version, 2);
    await assert.rejects(publish(h, 't1', { ...publication, expectedVersion: 1 }), /RESULTS_VERSION_CONFLICT/);
    const page = await h.harness.behavior.callRpc('results_v1_list', { projectId: 'p1', limit: 1 });
    assert.equal(page.total, 2); assert.equal(page.nextOffset, 1); assert.equal('content' in page.items[0], false);
    assert.equal((await h.harness.behavior.callRpc('results_v1_list', { projectId: 'p2' })).total, 0);
    assert.equal(await h.harness.behavior.callRpc('results_v1_get', { projectId: 'p2', id: first.id }), null);
    await assert.rejects(publish(h, 'foreign'), /RESULTS_THREAD_PROJECT_MISMATCH/);
  } finally { await h.harness.lifecycle.dispose(); }
});
test('RPC attributes plugin identity and rejects client impersonation', async () => {
  const h = await host();
  try {
    await assert.rejects(h.harness.behavior.callRpc('results_v1_publish', { ...publication, projectId: 'p1' }), /RESULTS_PLUGIN_CALLER_REQUIRED/);
    const row = await h.harness.behavior.callRpc('results_v1_publish', { ...publication, projectId: 'p1' }, caller('graphs'));
    assert.deepEqual(row.source, { kind: 'plugin', id: 'graphs', label: 'graphs' });
    assert.deepEqual(await h.harness.behavior.callRpc('results_v1_remove', { projectId: 'p1', key: 'status' }, caller('other')), { removed: false });
    await assert.rejects(h.harness.behavior.callRpc('results_v1_dismiss', { projectId: 'p1', id: row.id, expectedVersion: 2 }), /RESULTS_VERSION_CONFLICT/);
    assert.deepEqual(await h.harness.behavior.callRpc('results_v1_remove', { projectId: 'p1', key: 'status' }, caller('graphs')), { removed: true });
  } finally { await h.harness.lifecycle.dispose(); }
});
test('publications survive plugin reload and explicit removal removes the final row', async () => {
  let h = await host();
  try {
    const first = await publish(h);
    h = await h.harness.lifecycle.reload(plugin);
    const row = await h.harness.behavior.callRpc('results_v1_get', { projectId: 'p1', id: first.id });
    assert.equal(row.content.text, '**Passed**');
    await h.harness.behavior.callRpc('results_v1_dismiss', { projectId: 'p1', id: first.id, expectedVersion: 1 });
    assert.equal((await h.harness.behavior.callRpc('results_v1_list', { projectId: 'p1' })).total, 0);
  } finally { await h.harness.lifecycle.dispose(); }
});
test('CLI shares the service; payload validation rejects unsafe URLs, table shape and UTF8 overflow', async () => {
  const h = await host();
  try {
    const result = await h.harness.behavior.runCli(['results', 'publish', '--data', JSON.stringify(publication)], ctx());
    assert.equal(result.exitCode, 0); const saved = JSON.parse(result.stdout);
    const updated = await publish(h); assert.equal(updated.id, saved.id); assert.equal(updated.version, 2);
    for (const content of [{ type: 'image', url: 'javascript:alert(1)', alt: 'bad' }, { type: 'table', columns: ['one'], rows: [[1, 2]] }, { type: 'markdown', text: 'я'.repeat(70000) }]) {
      await assert.rejects(publish(h, 't1', { ...publication, content }));
    }
  } finally { await h.harness.lifecycle.dispose(); }
});

test('global feed includes only connected projects, paginates across them and retains disconnected publications', async () => {
  const h = await host();
  try {
    h.harness.sdk.stub('projects.list', async () => ['p1','p2','p3'].map(id => ({id})));
    for (const projectId of ['p1','p2','p3']) await h.harness.behavior.callRpc('results_v1_publish', {...publication,projectId},caller('source'));
    assert.equal((await h.harness.behavior.callRpc('results_v1_feed',{})).total,0);
    await h.harness.behavior.callRpc('projects_set',{ids:['p1','p2']});
    const first = await h.harness.behavior.callRpc('results_v1_feed',{limit:1});
    const second = await h.harness.behavior.callRpc('results_v1_feed',{offset:first.nextOffset,limit:1});
    assert.equal(first.total,2); assert.equal(second.nextOffset,null);
    assert.deepEqual(new Set([...first.items,...second.items].map(row=>row.projectId)),new Set(['p1','p2']));
    await h.harness.behavior.callRpc('projects_set',{ids:['p1']});
    assert.deepEqual((await h.harness.behavior.callRpc('results_v1_feed',{})).items.map(row=>row.projectId),['p1']);
    assert.equal((await h.harness.behavior.callRpc('results_v1_list',{projectId:'p2'})).total,1);
  } finally { await h.harness.lifecycle.dispose(); }
});

activityTest('thread progress disappears on completion and an old entry is cleaned on service start', async context => {
  let thread = listRow({ status: 'active' });
  const f = await activityFixture(context, { rows: [thread] });
  f.host.harness.sdk.stub('threads.get', async () => thread);
  f.host.harness.sdk.stub('projects.get', async ({ projectId }) => ({ id: projectId }));
  const progress = { ...publication, key: 'progress' };
  const first = await publish(f.host, 't1', progress);
  const report = await publish(f.host);
  const pluginProgress = await f.host.harness.behavior.callRpc('results_v1_publish', { ...progress, projectId: 'p1' }, caller('source'));
  const visibleIds = async () => new Set((await f.rpc('results_v1_feed', {})).items.map(row => row.id));
  const durableIds = new Set([report.id, pluginProgress.id]);
  async function observe(changes) {
    thread = { ...thread, ...changes };
    f.setRows([thread]);
    f.emit();
    await f.tick(750);
  }

  await f.tick();
  assert.ok((await visibleIds()).has(first.id));
  await observe({ status: 'idle', hasPendingInteraction: true });
  assert.ok((await visibleIds()).has(first.id));
  await observe({ hasPendingInteraction: false, queuedWork: 'waiting' });
  assert.ok((await visibleIds()).has(first.id));
  await observe({ queuedWork: 'none', activity: { ...thread.activity, activeBackgroundCommandCount: 1 } });
  assert.ok((await visibleIds()).has(first.id));

  await publish(f.host, 't1', { ...progress, title: 'Done' });
  const signalsBeforeCompletion = f.host.harness.realtimeSignals.length;
  await observe({ activity: { ...thread.activity, activeBackgroundCommandCount: 0 } });
  assert.deepEqual(await visibleIds(), durableIds);
  assert.equal(await f.rpc('results_v1_get', { projectId: 'p1', id: first.id }), null);
  assert.ok(f.host.harness.realtimeSignals.slice(signalsBeforeCompletion).some(signal => signal.channel === 'dashboard-results-changed'));

  await observe({ status: 'active' });
  assert.deepEqual(await visibleIds(), durableIds);
  const next = await publish(f.host, 't1', progress);
  assert.notEqual(next.id, first.id);
  await f.stop();
  f.setRows([{ ...thread, status: 'error' }]);
  f.start();
  await f.tick();
  assert.deepEqual(await visibleIds(), durableIds);
});

const stagePlan = (count, doneCount) => Array.from({ length: count }, (_, index) => ({
  title: 'Stage ' + (index + 1), state: index < doneCount ? 'done' : index === doneCount ? 'current' : 'pending',
}));
test('progress and stages publish through the agent tool, update by key and are advertised as capabilities', async () => {
  const h = await host();
  try {
    const progress = { key: 'progress', title: 'Import', content: { type: 'progress', start: 200, current: 640, target: 1000, unit: 'records', operation: 'Checking', startedAt: '2026-11-30T10:00:00+03:00', estimatedEndAt: '2026-11-30T12:00:00Z' } };
    const first = await publish(h, 't1', progress);
    const second = await publish(h, 't1', { ...progress, content: { ...progress.content, current: 800 } });
    assert.equal(second.id, first.id); assert.equal(second.version, 2);
    const row = await h.harness.behavior.callRpc('results_v1_get', { projectId: 'p1', id: first.id });
    assert.equal(row.type, 'progress'); assert.equal(row.content.current, 800); assert.equal(row.content.start, 200);
    for (const count of [1, 20, 21]) {
      const saved = await publish(h, 't2', { key: 'plan', title: 'Plan', content: { type: 'stages', stages: stagePlan(count, 0) } });
      const stored = await h.harness.behavior.callRpc('results_v1_get', { projectId: 'p1', id: saved.id });
      assert.equal(stored.type, 'stages'); assert.equal(stored.content.stages.length, count);
    }
    const capabilities = await h.harness.behavior.callRpc('results_v1_capabilities', null);
    assert.ok(['markdown', 'webview', 'progress', 'stages'].every(type => capabilities.types.includes(type)));
    const cli = await h.harness.behavior.runCli(['results', 'publish', '--data', JSON.stringify({ key: 'plan', title: 'Plan', content: { type: 'stages', stages: stagePlan(3, 1) } })], ctx('t2'));
    assert.equal(cli.exitCode, 0); assert.equal(JSON.parse(cli.stdout).version, 4);
  } finally { await h.harness.lifecycle.dispose(); }
});
test('progress and stages reject ambiguous payloads and leave the previous publication intact', async () => {
  const h = await host();
  try {
    const valid = { key: 'progress', title: 'Run', content: { type: 'progress', start: 0, current: 1, target: 10, unit: 'files' } };
    const saved = await publish(h, 't1', valid);
    for (const content of [
      { ...valid.content, target: 0 },
      { ...valid.content, unit: '' },
      { ...valid.content, current: Number.NaN },
      { ...valid.content, estimatedEndAt: 'soon' },
      { ...valid.content, startedAt: '2026-11-30T10:00:00' },
      { type: 'stages', stages: [] },
      { type: 'stages', stages: [{ title: 'A', state: 'current' }, { title: 'B', state: 'current' }] },
      { type: 'stages', stages: [{ title: 'A', state: 'blocked' }] },
      { type: 'stages', stages: stagePlan(201, 0) },
    ]) await assert.rejects(publish(h, 't1', { ...valid, content }));
    const row = await h.harness.behavior.callRpc('results_v1_get', { projectId: 'p1', id: saved.id });
    assert.equal(row.version, 1); assert.equal(row.content.current, 1);
  } finally { await h.harness.lifecycle.dispose(); }
});
