import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanMessage,
  expectedPosition,
  freshPlayback,
  reduceControl,
  refreshAnchor,
  settleAfterRestart,
  tokensMatch,
  validateVideoUrl,
} from '../server/playback.js';

test('playing position follows the server clock', () => {
  const start = 1_000_000;
  const playback = { seq: 1, status: 'playing', position: 10, anchor: start };
  assert.equal(expectedPosition(playback, start + 5000), 15);
  assert.equal(expectedPosition({ ...playback, status: 'paused' }, start + 5000), 10);
});

test('anchor refresh keeps the same timeline', () => {
  const start = 1_000_000;
  const playback = { seq: 4, status: 'playing', position: 10, anchor: start };
  const later = start + 5000;
  const refreshed = refreshAnchor(playback, later);
  assert.equal(expectedPosition(playback, later), 15);
  assert.equal(expectedPosition(refreshed, later + 2000), 17);
  assert.equal(refreshed.seq, 4);
});

test('seek keeps the current play state and bumps the sequence', () => {
  const now = 5_000;
  const playing = reduceControl(freshPlayback(now), 'play', 3, now);
  const sought = reduceControl(playing, 'seek', 40, now + 1000);
  assert.equal(sought.status, 'playing');
  assert.equal(sought.position, 40);
  assert.equal(sought.seq, playing.seq + 1);
  const paused = reduceControl(sought, 'pause', 41, now + 2000);
  assert.equal(paused.status, 'paused');
  assert.equal(paused.position, 41);
});

test('restart does not skip the whole downtime', () => {
  const now = 100_000_000;
  const playing = { seq: 2, status: 'playing', position: 40, anchor: now - 60_000 };
  const settled = settleAfterRestart(playing, now);
  assert.equal(settled.status, 'paused');
  assert.equal(settled.position, 55);

  const paused = { seq: 2, status: 'paused', position: 40, anchor: now - 60_000 };
  assert.equal(settleAfterRestart(paused, now).position, 40);
});

test('bunny player pages are rejected and direct files are kept', () => {
  const iframe = validateVideoUrl('https://iframe.mediadelivery.net/embed/1/abc');
  assert.equal(iframe.ok, false);

  const hls = validateVideoUrl('https://vz-demo.b-cdn.net/guid/playlist.m3u8?token=abc&expires=99');
  assert.equal(hls.ok, true);
  assert.match(hls.url, /playlist\.m3u8/);

  const junk = validateVideoUrl('not a url');
  assert.equal(junk.ok, false);
});

test('admin tokens match only themselves and messages collapse whitespace', () => {
  assert.equal(tokensMatch('secret-key', 'secret-key'), true);
  assert.equal(tokensMatch('secret-key', 'secret-key-2'), false);
  assert.equal(tokensMatch('', ''), false);
  assert.equal(cleanMessage('  selam\n\nodada  '), 'selam odada');
});
