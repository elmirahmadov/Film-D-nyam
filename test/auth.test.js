import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { start } from '../server/index.js';

test('only the named admin can open a room, and Gül gets a welcome flag', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'birlikte-auth-'));
  const ctx = await start({ port: 0, dataFile: path.join(dir, 'rooms.json') });
  const base = `http://127.0.0.1:${ctx.port}`;

  try {
    const missing = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'whoiselmry' }),
    });
    const missingBody = await missing.json();
    assert.equal(missing.ok, false);
    assert.equal(missingBody.needsPassword, true);

    const wrong = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'whoiselmry', password: 'yanlis' }),
    });
    assert.equal(wrong.ok, false);

    const gul = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Gül' }),
    });
    const gulBody = await gul.json();
    assert.equal(gulBody.ok, true);
    assert.equal(gulBody.isAdmin, false);
    assert.equal(gulBody.welcome, 'gul');
  } finally {
    await ctx.close();
  }
});
