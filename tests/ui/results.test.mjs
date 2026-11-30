import { test, loadPluginApp, renderSlot, createElement, act, fireEvent, waitFor, within } from '../helpers/dom.mjs';
import { deferred } from '../helpers/deferred.mjs';
import assert from 'node:assert/strict';
import { definePluginApp } from '@get-bb/plugin-sdk/app';
import { DashboardResults } from '../../components/dashboard-results.tsx';
import { createTranslator } from '../../i18n.ts';
import { mount as mountDashboard, project, secondProject, thread } from '../helpers/dashboard.mjs';
const tr = createTranslator('en');
const material = (id, source = 't1', version = 1) => ({ id, projectId: 'p1', source: { kind: 'thread', id: source, label: source }, key: id, title: id, type: 'table', version, createdAt: id === 'one' ? 1 : 2, updatedAt: 200, content: { type: 'table', columns: ['Check'], rows: [[`${id} v${version}`]] } });
async function mount(initial = [], rpcOverrides = {}) {
  let rows = initial;
  const app = await loadPluginApp(() => Promise.resolve({ default: definePluginApp(builder => {
    builder.slots.navPanel({ id: 'results', path: 'results', title: 'Results', icon: 'File', component: () => createElement('div', null, createElement('textarea', { 'aria-label': 'Draft', defaultValue: 'keep me' }), createElement(DashboardResults, { projects: [{id:'p1',name:'Project One'},{id:'p2',name:'Project Two'}], tr })) });
  }) }));
  const slot = renderSlot(app.navPanels[0], { subPath: '' }, { pluginId: 'dashboard', rpc: {
    results_v1_feed: () => ({ items: rows.map(({ content, ...rest }) => rest), total: rows.length, nextOffset: null }),
    results_v1_get: ({ id }) => rows.find(row => row.id === id) ?? null,
    results_v1_dismiss: ({ id }) => { rows = rows.filter(row => row.id !== id); return { removed: true }; },
    ...rpcOverrides,
  } });
  return { slot, async update(next) { rows = next; await slot.behavior.emitRealtime('dashboard-results-changed', { projectId: 'p1' }); } };
}
test('panel appears only for publications, preserves selected material and draft on background updates', async () => {
  const p = await mount();
  await act(async () => {});
  assert.equal(p.slot.queryByRole('region', { name: 'Results' }), null);
  await p.update([material('one'), material('two', 't2')]);
  await p.slot.findByText('one v1');
  fireEvent.click(p.slot.getByRole('button', { name: 'Choose results' }));
  fireEvent.change(p.slot.getByRole('combobox', { name: 'Published material' }), { target: { value: 'two' } });
  await p.slot.findByText('two v1');
  fireEvent.click(p.slot.getByRole('button', { name: 'Close result selection' }));
  const draft = p.slot.getByRole('textbox', { name: 'Draft' }); draft.focus();
  await p.update([material('one', 't1', 2), material('two', 't2')]);
  assert.ok(p.slot.queryByText('two v1'));
  assert.equal(p.slot.getByRole('textbox', { name: 'Draft' }), draft);
  assert.equal(document.activeElement, draft); assert.equal(draft.value, 'keep me');
  fireEvent.click(p.slot.getByRole('button', { name: 'Choose results' }));
  fireEvent.click(p.slot.getByRole('button', { name: 'Collapse results' }));
  await p.update([material('one', 't1', 3), material('two', 't2', 2)]);
  assert.equal(p.slot.getByRole('region', {name:'Results'}).dataset.collapsed, 'true');
  assert.equal(p.slot.queryByRole('combobox'), null);
});
test('expanded view restores focus and blocks siblings; deleting the last publication removes the panel', async () => {
  const p = await mount([material('one')]);
  await p.slot.findByText('one v1');
  const settings = p.slot.getByRole('button', { name: 'Choose results' });
  fireEvent.click(settings);
  fireEvent.click(p.slot.getByRole('button', { name: 'Expand results' }));
  const dialog = p.slot.getByRole('dialog', { name: 'Results' });
  assert.equal(p.slot.getByRole('textbox', { name: 'Draft' }).inert, true);
  fireEvent.keyDown(dialog, { key: 'Escape' });
  assert.equal(document.activeElement, settings);
  assert.equal(p.slot.getByRole('textbox', { name: 'Draft' }).inert, undefined);
  fireEvent.click(settings);
  fireEvent.click(p.slot.getByRole('button', { name: 'Remove publication' }));
  await waitFor(() => assert.ok(!p.slot.queryByRole('region', { name: 'Results' })));
});

test('one global picker filters projects; Escape and outside clicks close it without losing the selected material', async () => {
  const p = await mount([material('one'), {...material('two','t2'),projectId:'p2'}]);
  await p.slot.findByText('one v1');
  const settings = p.slot.getByRole('button', {name:'Choose results'});
  assert.equal(p.slot.queryByRole('combobox'),null);
  fireEvent.click(settings);
  fireEvent.change(p.slot.getByRole('combobox',{name:'Project'}),{target:{value:'p2'}});
  await p.slot.findByText('two v1');
  assert.equal(p.slot.getByRole('combobox',{name:'Published material'}).options.length,1);
  fireEvent.keyDown(p.slot.getByRole('dialog',{name:'Choose results'}),{key:'Escape'});
  assert.equal(document.activeElement,settings);
  assert.equal(p.slot.queryByRole('combobox'),null);
  fireEvent.click(settings);
  fireEvent.pointerDown(p.slot.getByRole('textbox',{name:'Draft'}));
  assert.equal(p.slot.queryByRole('dialog',{name:'Choose results'}),null);
  assert.ok(p.slot.queryByText('two v1'));
});

test('the same global panel and selected material survive switching project chats', async () => {
  const rows=[material('one'),{...material('two','t2'),projectId:'p2'}];
  const slot=mountDashboard({connected:true,language:'en',projects:[project,secondProject],threads:[thread('t1','p1','First chat'),thread('t2','p2','Second chat')],rpcOverrides:{
    results_v1_feed:()=>({items:rows.map(({content,...rest})=>rest),total:2,nextOffset:null}),
    results_v1_get:({id})=>rows.find(row=>row.id===id),
  }});
  await slot.findByText('one v1');
  const region=slot.getByRole('region',{name:'Results'});
  fireEvent.click(slot.getByRole('button',{name:'Choose results'}));
  fireEvent.change(slot.getByRole('combobox',{name:'Published material'}),{target:{value:'two'}});
  await slot.findByText('two v1');
  fireEvent.click(slot.getByRole('button',{name:'Close result selection'}));
  await act(async()=>fireEvent.click(slot.getByRole('tab',{name:/^Второй проект,/})));
  assert.equal(slot.getByRole('region',{name:'Results'}),region);
  assert.ok(slot.queryByText('two v1'));
  assert.equal(slot.getAllByRole('region',{name:'Results'}).length,1);
});

test('sources render together and each column retains its chosen material when another source changes', async () => {
  const rows=[material('one'),material('third'),material('two','t2'),material('fourth','t2')];
  const p=await mount(rows);
  await p.slot.findByText('one v1'); await p.slot.findByText('two v1');
  const columns=[...p.slot.container.querySelectorAll('.db-result-column')];
  assert.equal(columns.length,2);
  fireEvent.click(p.slot.getByRole('button',{name:'Choose results'}));
  const choose=p.slot.getByRole('combobox',{name:'Published material'});
  fireEvent.change(choose,{target:{value:'third'}});
  await p.slot.findByText('third v1'); assert.ok(p.slot.queryByText('two v1'));
  fireEvent.change(choose,{target:{value:'fourth'}});
  await p.slot.findByText('fourth v1'); assert.ok(p.slot.queryByText('third v1'));
  fireEvent.click(p.slot.getByRole('button',{name:'Close result selection'}));
  await p.update([rows[0],material('third','t1',2),rows[2],rows[3],material('fifth','t3')]);
  await p.slot.findByText('third v2'); await p.slot.findByText('fifth v1');
  const next=p.slot.container.querySelectorAll('.db-result-column');
  assert.equal(next.length,3); assert.equal(next[0],columns[0]); assert.equal(next[1],columns[1]);
  assert.ok(p.slot.queryByText('fourth v1'));
});

test('a failed source does not hide other columns and can retry independently', async () => {
  const rows=[material('one'),material('two','t2')]; let fail=true;
  const p=await mount(rows,{results_v1_get:({id})=>{if(id==='one' && fail)throw new Error('offline');return rows.find(row=>row.id===id);}});
  await p.slot.findByText('two v1');
  await p.slot.findByRole('alert');
  const other=p.slot.container.querySelector('[data-result-id="two"]');
  fail=false;
  fireEvent.click(p.slot.getByRole('button',{name:'Retry'}));
  await p.slot.findByText('one v1');
  assert.equal(p.slot.container.querySelector('[data-result-id="two"]'),other);
  assert.ok(p.slot.queryByText('two v1'));
});

test('offscreen source content is loaded only when its column approaches the horizontal viewport', async () => {
  const observers=[];
  globalThis.IntersectionObserver=class {constructor(callback){this.callback=callback;}observe(element){this.element=element;observers.push(this);}disconnect(){}};
  const p=await mount([material('one'),material('two','t2')]);
  await waitFor(()=>assert.equal(observers.length,2));
  assert.equal(p.slot.queryByText('one v1'),null); assert.equal(p.slot.queryByText('two v1'),null);
  await act(async()=>observers[0].callback([{isIntersecting:true}]));
  await p.slot.findByText('one v1'); assert.equal(p.slot.queryByText('two v1'),null);
  await act(async()=>observers[1].callback([{isIntersecting:true}]));
  await p.slot.findByText('two v1');
});

test('view controls follow normal, expanded and collapsed states and remain outside selection settings', async () => {
  const p=await mount([material('one')]); await p.slot.findByText('one v1');
  const button=name=>p.slot.getByRole('button',{name});
  assert.ok(button('Expand results'));assert.ok(button('Collapse results'));
  assert.equal(p.slot.queryByRole('button',{name:'Restore results panel'}),null);
  fireEvent.click(button('Choose results'));
  const picker=p.slot.getByRole('dialog',{name:'Choose results'});
  assert.equal(within(picker).getAllByRole('combobox').length,3);
  assert.equal(within(picker).getAllByRole('button').length,1);
  assert.equal(within(picker).queryByRole('button',{name:'Remove publication'}),null);
  fireEvent.click(button('Expand results'));
  assert.equal(p.slot.queryByRole('dialog',{name:'Choose results'}),null);
  assert.ok(button('Restore results panel'));assert.ok(button('Collapse results'));
  assert.equal(p.slot.queryByRole('button',{name:'Expand results'}),null);
  fireEvent.click(button('Collapse results'));
  assert.equal(p.slot.getByRole('region',{name:'Results'}).dataset.collapsed,'true');
  assert.ok(button('Expand results'));assert.ok(button('Restore results panel'));
  assert.equal(p.slot.queryByRole('button',{name:'Collapse results'}),null);
  fireEvent.click(button('Expand results'));
  assert.ok(p.slot.getByRole('dialog',{name:'Results'}));
  fireEvent.click(button('Restore results panel'));
  assert.equal(p.slot.getByRole('region',{name:'Results'}).dataset.collapsed,'false');
  fireEvent.click(button('Collapse results'));fireEvent.click(button('Restore results panel'));
  assert.equal(p.slot.getByRole('region',{name:'Results'}).dataset.collapsed,'false');
});

test('a column removes its own publication, disables only its action while saving and preserves siblings', async () => {
  const rows=[material('one'),material('two','t2')], pending=deferred(),calls=[];
  const p=await mount(rows,{results_v1_dismiss:async input=>{calls.push(input);await pending.promise;rows.splice(rows.findIndex(row=>row.id===input.id),1);return {removed:true};}});
  await p.slot.findByText('one v1');await p.slot.findByText('two v1');
  const first=p.slot.getByRole('group',{name:'Project One → t1 · one'}),second=p.slot.getByRole('group',{name:'Project One → t2 · two'});
  const remove=within(second).getByRole('button',{name:'Remove publication'});
  fireEvent.click(remove);fireEvent.click(remove);
  assert.equal(remove.disabled,true);
  assert.equal(within(first).getByRole('button',{name:'Remove publication'}).disabled,false);
  assert.deepEqual(calls,[{projectId:'p1',id:'two',expectedVersion:1}]);
  await act(async()=>pending.resolve());
  await waitFor(()=>assert.ok(!p.slot.queryByRole('group',{name:'Project One → t2 · two'})));
  assert.equal(p.slot.getByRole('group',{name:'Project One → t1 · one'}),first);
});

test('failed per-column removal leaves the publication available and allows another attempt', async () => {
  let fail=true,calls=0;
  const p=await mount([material('one')],{results_v1_dismiss:()=>{calls++;if(fail)throw new Error('offline');return {removed:false};}});
  await p.slot.findByText('one v1');
  await act(async()=>fireEvent.click(p.slot.getByRole('button',{name:'Remove publication'})));
  assert.ok(p.slot.getByRole('alert'));assert.ok(p.slot.queryByText('one v1'));
  assert.equal(p.slot.getByRole('button',{name:'Remove publication'}).disabled,false);
  fail=false;
  await act(async()=>fireEvent.click(p.slot.getByRole('button',{name:'Remove publication'})));
  assert.equal(calls,2);
});

const indicator = (id, content, version = 1) => ({ id, projectId: 'p1', source: { kind: 'thread', id: 't-' + id, label: 't-' + id }, key: 'progress', title: id, type: content.type, version, createdAt: 1, updatedAt: Date.UTC(2026, 10, 30, 9, 30), content });
const stages = (count, done) => ({ type: 'stages', stages: Array.from({ length: count }, (_, index) => ({ title: index === done ? 'Reconciliation' : 'Step ' + (index + 1), state: index < done ? 'done' : index === done ? 'current' : 'pending' })) });
const label = () => document.querySelector('.db-indicator-label').textContent;
test('progress renders a measured bar with compact operation and estimate, and times in details', async () => {
  const p = await mount([indicator('import', { type: 'progress', start: 200, current: 640, target: 1000, unit: 'records', operation: 'Checking addresses', startedAt: '2026-11-30T09:00:00Z', estimatedEndAt: '2026-11-30T23:00:00Z' })]);
  const bar = await p.slot.findByRole('progressbar');
  assert.equal(bar.getAttribute('aria-valuenow'), '55');
  assert.equal(bar.firstElementChild.style.inlineSize, '55%');
  assert.match(label(), /^640 of 1,000 records · 55% · Checking addresses · est\. finish \S/);
  const details = bar.closest('.db-indicator').querySelector('details').textContent;
  assert.match(details, /Start value: 200 records/); assert.match(details, /Started: \S/); assert.match(details, /Updated: \S/);
  assert.doesNotMatch(label(), /Started|Updated/);
});
test('stage plans of 1 and 20 use the scale, 21 switch to a bar, and a completed stage updates in place', async () => {
  const p = await mount([indicator('single', stages(1, 0))]);
  await p.slot.findByText('Reconciliation', { selector: 'strong' });
  let root = document.querySelector('.db-indicator');
  assert.equal(root.dataset.mode, 'scale'); assert.equal(root.querySelectorAll('.db-stage-scale > li').length, 1);
  assert.equal(p.slot.queryByRole('progressbar'), null);
  await p.update([indicator('single', stages(20, 4), 2)]);
  await waitFor(() => assert.equal(document.querySelectorAll('.db-stage-scale > li').length, 20));
  root = document.querySelector('.db-indicator');
  assert.equal(root.querySelectorAll('li[data-state="done"] svg').length, 4);
  assert.equal(root.querySelectorAll('.db-stage-scale > li[data-state="current"]').length, 1);
  assert.equal(label(), '4 of 20 complete · Reconciliation');
  await p.update([indicator('single', stages(20, 5), 3)]);
  await waitFor(() => assert.equal(document.querySelectorAll('.db-stage-scale li[data-state="done"] svg').length, 5));
  assert.equal(label(), '5 of 20 complete · Reconciliation');
  await p.update([indicator('single', stages(25, 12), 4)]);
  const bar = await p.slot.findByRole('progressbar');
  assert.equal(bar.getAttribute('aria-valuenow'), '48');
  assert.equal(document.querySelector('.db-indicator').dataset.mode, 'bar');
  assert.equal(label(), '12 of 25 complete · Reconciliation');
  assert.equal(document.querySelectorAll('.db-result-column').length, 1);
  await p.update([indicator('single', stages(21, 0), 5)]);
  await waitFor(() => assert.equal(label(), '0 of 21 complete · Reconciliation'));
});
test('existing free-form publications render next to the new indicators', async () => {
  const p = await mount([material('one'), indicator('plan', stages(3, 1)), { ...material('notes', 't9'), type: 'markdown', content: { type: 'markdown', text: 'Plain **notes**' } }]);
  await p.slot.findByText('one v1');
  await p.slot.findByText('Reconciliation', { selector: 'strong' });
  await waitFor(() => assert.match(document.querySelector('[data-result-id="notes"]').textContent, /Plain (?:\*\*)?notes/));
  assert.equal(document.querySelectorAll('.db-result-column').length, 3);
});
