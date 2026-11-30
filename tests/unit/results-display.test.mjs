import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressModel, stagesModel, stageScaleLimit } from '../../results-display.ts';

const plan = (count, done) => ({ type: 'stages', stages: Array.from({ length: count }, (_, index) => ({ title: 'S' + (index + 1), state: index < done ? 'done' : index === done ? 'current' : 'pending' })) });
test('progress fill is measured from start to target, including nonzero and decreasing ranges', () => {
  const base = { type: 'progress', unit: 'records' };
  assert.deepEqual(progressModel({ ...base, start: 0, current: 640, target: 1000 }), { fraction: 0.64, percent: 64 });
  assert.deepEqual(progressModel({ ...base, start: 200, current: 640, target: 1000 }), { fraction: 0.55, percent: 55 });
  assert.equal(progressModel({ ...base, start: 200, current: 200, target: 1000 }).percent, 0);
  assert.equal(progressModel({ ...base, start: 100, current: 25, target: 0 }).percent, 75);
  assert.equal(progressModel({ ...base, start: 0, current: 999.9, target: 1000 }).percent, 99);
  assert.deepEqual(progressModel({ ...base, start: 0, current: 1200, target: 1000 }), { fraction: 1, percent: 100 });
  assert.equal(progressModel({ ...base, start: 50, current: 10, target: 100 }).fraction, 0);
});
test('plans of 1 to 20 stages use the scale; 21 and more use a bar counting only completed stages', () => {
  assert.equal(stageScaleLimit, 20);
  assert.equal(stagesModel(plan(1, 0)).mode, 'scale');
  assert.equal(stagesModel(plan(20, 5)).mode, 'scale');
  const large = stagesModel(plan(25, 12));
  assert.equal(large.mode, 'bar');
  assert.deepEqual([large.done, large.total, large.percent, large.current], [12, 25, 48, { index: 12, title: 'S13' }]);
  assert.equal(stagesModel(plan(21, 0)).mode, 'bar');
  const finished = stagesModel(plan(3, 3));
  assert.deepEqual([finished.done, finished.percent, finished.current], [3, 100, null]);
});
