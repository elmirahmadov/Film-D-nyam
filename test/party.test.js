import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { io as ioClient } from 'socket.io-client';
import { start } from '../server/index.js';

function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout ${event}`)), 4000);
    socket.emit(event, payload, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

function connected(socket) {
  if (socket.connected) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('connect timeout')), 4000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function waitFor(socket, event, predicate, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`timeout waiting for ${event}`));
    }, timeout);
    function onEvent(payload) {
      if (predicate && !predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, onEvent);
      resolve(payload);
    }
    socket.on(event, onEvent);
  });
}

test('watch party keeps playback with the admin and delivers chat', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'birlikte-'));
  const ctx = await start({ port: 0, dataFile: path.join(dir, 'rooms.json') });
  const options = { transports: ['polling'], forceNew: true };
  const admin = ioClient(`http://127.0.0.1:${ctx.port}`, options);
  const viewer = ioClient(`http://127.0.0.1:${ctx.port}`, options);
  const stranger = ioClient(`http://127.0.0.1:${ctx.port}`, options);

  try {
    const base = `http://127.0.0.1:${ctx.port}`;
    const guestLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ege' }),
    });
    const guest = await guestLogin.json();
    assert.equal(guest.ok, true);
    assert.equal(guest.isAdmin, false);

    const guestCreate = await fetch(`${base}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'İzinsiz',
        videoUrl: 'https://vz-test.b-cdn.net/abc/playlist.m3u8',
        sessionToken: guest.token,
      }),
    });
    assert.equal(guestCreate.status, 403);

    const adminLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'whoiselmry', password: 'Elmir123ase!' }),
    });
    const adminAuth = await adminLogin.json();
    assert.equal(adminAuth.ok, true);
    assert.equal(adminAuth.isAdmin, true);

    const rejected = await fetch(`${base}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Yanlış',
        videoUrl: 'https://iframe.mediadelivery.net/embed/9/abc',
        sessionToken: adminAuth.token,
      }),
    });
    assert.equal(rejected.status, 400);

    const createdResponse = await fetch(`${base}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Gece gösterimi',
        videoUrl: 'https://vz-test.b-cdn.net/abc/playlist.m3u8',
        sessionToken: adminAuth.token,
      }),
    });
    const created = await createdResponse.json();
    assert.equal(created.ok, true);

    const infoResponse = await fetch(`${base}/api/rooms/${created.code}`);
    const info = await infoResponse.json();
    assert.equal(info.title, 'Gece gösterimi');
    assert.equal(Object.hasOwn(info, 'videoUrl'), false);
    assert.equal(Object.hasOwn(info, 'adminToken'), false);

    await Promise.all([connected(admin), connected(viewer), connected(stranger)]);

    const strangerLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Deniz' }),
    });
    const strangerAuth = await strangerLogin.json();

    const adminJoin = await emitAck(admin, 'join', {
      code: created.code,
      name: 'whoiselmry',
      sessionId: 'admin-session-1',
      sessionToken: adminAuth.token,
      adminToken: created.adminToken,
    });
    assert.equal(adminJoin.ok, true);
    assert.equal(adminJoin.state.you.isAdmin, true);
    assert.match(adminJoin.state.videoUrl, /playlist\.m3u8/);

    const viewerJoin = await emitAck(viewer, 'join', {
      code: created.code,
      name: 'Ege',
      sessionId: 'viewer-session-1',
      sessionToken: guest.token,
      adminToken: '',
    });
    assert.equal(viewerJoin.state.you.isAdmin, false);

    const strangerJoin = await emitAck(stranger, 'join', {
      code: created.code,
      name: 'Deniz',
      sessionId: 'stranger-session-1',
      sessionToken: strangerAuth.token,
      adminToken: 'not-the-key',
    });
    assert.equal(strangerJoin.state.you.isAdmin, false);

    const playing = waitFor(viewer, 'playback', (payload) => payload.status === 'playing');
    const control = await emitAck(admin, 'control', { action: 'play', position: 12 });
    assert.equal(control.ok, true);
    const playState = await playing;
    assert.equal(playState.position, 12);
    assert.equal(playState.status, 'playing');

    const denied = await emitAck(viewer, 'control', { action: 'pause', position: 1 });
    assert.equal(denied.ok, false);

    const incoming = waitFor(admin, 'chat', (msg) => msg.type === 'user' && msg.text === 'Selam');
    const chat = await emitAck(viewer, 'chat', { text: '  Selam  ' });
    assert.equal(chat.ok, true);
    const message = await incoming;
    assert.equal(message.name, 'Ege');

    const paused = waitFor(
      viewer,
      'playback',
      (payload) => payload.status === 'paused' && payload.position === 20,
    );
    await emitAck(admin, 'control', { action: 'pause', position: 20 });
    const pauseState = await paused;
    assert.equal(pauseState.status, 'paused');
  } finally {
    admin.close();
    viewer.close();
    stranger.close();
    await ctx.close();
  }
});
