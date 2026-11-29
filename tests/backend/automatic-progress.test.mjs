import '../../scripts/test-loader.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakePluginHost } from '@get-bb/plugin-sdk/testing';
import plugin from '../../server.ts';
import { defaultProgressInstructions, progressInstructionLimit } from '../../automatic-progress.ts';
const context = projectId => ({ threadId: 'thread-' + projectId, projectId });

test('automatic progress defaults off and injects no instructions while manual tools remain registered', async () => {
  const h = createFakePluginHost();
  try {
    await plugin(h.bb);
    const registrations = h.harness.registrations;
    assert.equal(registrations.settingsDescriptors.automaticProgress.default, false);
    for (const id of ['p1', 'p2']) assert.equal(registrations.instructionProvider(context(id)), null);
    assert.deepEqual(registrations.agentTools.map(tool => tool.name), ['dashboard_publish', 'dashboard_list', 'dashboard_remove']);
    assert.ok(registrations.agentTools.every(tool => !tool.instructions));
  } finally { await h.harness.lifecycle.dispose(); }
});

test('one persisted switch controls instructions for every project, including native settings changes and reload', async () => {
  let h = createFakePluginHost({ settings: { language: 'ru' } });
  try {
    await plugin(h.bb);
    assert.deepEqual(await h.harness.behavior.callRpc('automatic_progress_set', { enabled: true }), { enabled: true });
    for (const id of ['p1', 'p2']) assert.equal(h.harness.registrations.instructionProvider(context(id)), defaultProgressInstructions('ru'));
    h = await h.harness.lifecycle.reload(plugin);
    assert.equal(h.harness.registrations.instructionProvider(context('new-project')), defaultProgressInstructions('ru'));
    await h.harness.behavior.setSettings({ automaticProgress: false });
    assert.equal(h.harness.registrations.instructionProvider(context('p1')), null);
    await h.harness.behavior.setSettings({ automaticProgress: true });
    assert.equal(h.harness.registrations.instructionProvider(context('p2')), defaultProgressInstructions('ru'));
    await h.harness.behavior.callRpc('automatic_progress_set', { enabled: false });
    h = await h.harness.lifecycle.reload(plugin);
    assert.equal(h.harness.registrations.instructionProvider(context('p1')), null);
    await assert.rejects(h.harness.behavior.callRpc('automatic_progress_set', { enabled: 'yes' }));
    assert.equal(h.harness.registrations.instructionProvider(context('p2')), null);
  } finally { await h.harness.lifecycle.dispose(); }
});

test('custom instructions replace the localized default until reset and survive reload', async () => {
  let h = createFakePluginHost({ settings: { language: 'en', automaticProgress: true } });
  const instructions = () => h.harness.registrations.instructionProvider(context('p1'));
  const set = text => h.harness.behavior.callRpc('progress_instructions_set', { text });
  const custom = 'Показывай этапы.\nReport blockers.';
  try {
    await plugin(h.bb);
    assert.match(instructions(), /long plan/);
    assert.deepEqual(await set(custom), { text: custom });
    h = await h.harness.lifecycle.reload(plugin);
    assert.equal(instructions(), custom);
    await h.harness.behavior.setSettings({ language: 'ru' });
    assert.equal(instructions(), custom);
    await h.harness.behavior.setSettings({ automaticProgress: false });
    assert.equal(instructions(), null);
    await h.harness.behavior.setSettings({ automaticProgress: true });
    assert.equal(instructions(), custom);
    await assert.rejects(set(' '.repeat(2)));
    await assert.rejects(set('a'.repeat(progressInstructionLimit + 1)));
    assert.equal(instructions(), custom);
    assert.deepEqual(await set(''), { text: '' });
    h = await h.harness.lifecycle.reload(plugin);
    assert.match(instructions(), /длинного плана/);
    await h.harness.behavior.setSettings({ language: 'en' });
    assert.match(instructions(), /long plan/);
  } finally { await h.harness.lifecycle.dispose(); }
});
