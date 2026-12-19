import { getAuthToken } from './storage.js';

async function read(res) {
  return res.json().catch(() => ({}));
}

export async function login({ name, password }) {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, password }),
  });
  const data = await read(res);
  if (!res.ok || !data.ok) {
    const error = new Error(data.error || 'Giriş yapılamadı.');
    error.needsPassword = Boolean(data.needsPassword);
    throw error;
  }
  return data;
}

export async function logout() {
  const token = getAuthToken();
  if (!token) return;
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  }).catch(() => {});
}

export async function getMe() {
  const token = getAuthToken();
  if (!token) return null;
  const res = await fetch('/api/auth/me', {
    headers: { 'x-session': token },
  });
  const data = await read(res);
  if (!res.ok || !data.ok) return null;
  return data;
}

export async function createRoom(body) {
  const res = await fetch('/api/rooms', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-session': getAuthToken(),
    },
    body: JSON.stringify({ ...body, sessionToken: getAuthToken() }),
  });
  const data = await read(res);
  if (!res.ok || !data.ok) throw new Error(data.error || 'Oda oluşturulamadı.');
  return data;
}

export async function getRoom(code, signal) {
  const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`, { signal });
  const data = await read(res);
  if (!res.ok || !data.ok) throw new Error(data.error || 'Oda bulunamadı.');
  return data;
}
