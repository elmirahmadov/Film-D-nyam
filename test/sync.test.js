import test from 'node:test';
import assert from 'node:assert/strict';
import { planCorrection } from '../public/js/sync.js';

test('a one second gap does not seek during playback', () => {
  const plan = planCorrection({
    drift: 1,
    status: 'playing',
    canSeek: true,
    readyState: 4,
  });
  assert.equal(plan.seek, false);
  assert.equal(plan.rate, 0.995);
});

test('a real gap still seeks once', () => {
  const plan = planCorrection({
    drift: -20,
    status: 'playing',
    canSeek: true,
    seekable: true,
  });
  assert.equal(plan.seek, true);
  assert.equal(plan.rate, 1);
});

test('a file that cannot seek is not pulled back to the start', () => {
  const plan = planCorrection({
    drift: -20,
    status: 'playing',
    canSeek: true,
    seekable: false,
  });
  assert.equal(plan.seek, false);
});

test('giving up stops the restart loop', () => {
  const plan = planCorrection({
    drift: 30,
    status: 'playing',
    canSeek: true,
    seekable: true,
    giveUp: true,
  });
  assert.equal(plan.seek, false);
});

test('the error left by a previous seek is not corrected again', () => {
  const plan = planCorrection({
    drift: 1,
    status: 'playing',
    acceptedError: 1,
    canSeek: true,
    readyState: 4,
  });
  assert.equal(plan.seek, false);
  assert.equal(plan.rate, 1);
});
