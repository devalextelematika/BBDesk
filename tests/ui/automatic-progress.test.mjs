import { test, act, fireEvent, within, waitFor } from '../helpers/dom.mjs';
import { mount, showCatalog } from '../helpers/dashboard.mjs';
import assert from 'node:assert/strict';
import { deferred } from '../helpers/deferred.mjs';

test('global progress switch in More settings waits for confirmation, retains its value on failure and supports retry', async () => {
  const calls = [], pending = deferred(); let fail = false;
  const slot = mount({ language: 'en', rpcOverrides: { automatic_progress_set: async input => {
    calls.push(input); if (fail) throw new Error('offline');
    if (calls.length === 1) await pending.promise;
    return { enabled: input.enabled };
  } } });
  const dialog = await showCatalog(slot);
  fireEvent.click(within(dialog).getByRole('tab', { name: 'More settings' }));
  const toggle = within(dialog).getByRole('checkbox', { name: 'Let threads publish progress automatically' });
  assert.equal(toggle.checked, false);
  fireEvent.click(toggle);
  assert.equal(toggle.disabled, true); assert.equal(toggle.checked, false);
  await act(async () => pending.resolve());
  await waitFor(() => assert.equal(toggle.checked, true));
  assert.deepEqual(calls, [{ enabled: true }]);
  fail = true;
  await act(async () => fireEvent.click(toggle));
  assert.equal(toggle.checked, true);
  assert.ok(within(dialog).getByRole('alert'));
  fail = false;
  await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' })));
  await waitFor(() => assert.equal(toggle.checked, false));
  assert.deepEqual(calls, [{ enabled: true }, { enabled: false }, { enabled: false }]);
});

test('progress editor keeps a failed draft, saves the replacement, and restores the localized default', async () => {
  const calls = [];
  const slot = mount({ language: 'en', rpcOverrides: { progress_instructions_set: ({ text }) => {
    calls.push(text);
    if (calls.length === 1) throw new Error('offline');
    return { text };
  } } });
  const dialog = within(await showCatalog(slot));
  fireEvent.click(dialog.getByRole('tab', { name: 'More settings' }));
  const editor = dialog.getByRole('textbox', { name: 'Progress instructions for threads' });
  const save = dialog.getByRole('button', { name: 'Save instructions' });
  assert.match(editor.value, /long plan/);
  assert.equal(save.disabled, true);
  const custom = 'Показывай этапы плана.';
  fireEvent.change(editor, { target: { value: custom } });
  fireEvent.click(save);
  await dialog.findByRole('alert');
  assert.equal(editor.value, custom);
  fireEvent.click(save);
  await dialog.findByText('Instructions saved');
  assert.equal(save.disabled, true);
  await slot.setLanguage('ru');
  assert.equal(editor.value, custom);
  fireEvent.click(dialog.getByRole('button', { name: 'Восстановить стандартную инструкцию' }));
  await waitFor(() => assert.match(editor.value, /длинного плана/));
  assert.deepEqual(calls, [custom, custom, '']);
});
