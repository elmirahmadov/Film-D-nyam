const NAME = 'bi:name';
const SID = 'bi:sid';
const TOKENS = 'bi:tokens';
const VOLUME = 'bi:volume';

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}');
  } catch {
    return {};
  }
}

export function getSessionId() {
  let id = localStorage.getItem(SID) || '';
  if (!/^[\w-]{8,64}$/.test(id)) {
    id = crypto.randomUUID();
    localStorage.setItem(SID, id);
  }
  return id;
}

export function getName() {
  return localStorage.getItem(NAME) || '';
}

export function setName(name) {
  localStorage.setItem(NAME, name);
}

export function getToken(code) {
  return readJson(TOKENS)[code] || '';
}

export function setToken(code, token) {
  const all = readJson(TOKENS);
  all[code] = token;
  localStorage.setItem(TOKENS, JSON.stringify(all));
}

export function clearToken(code) {
  const all = readJson(TOKENS);
  delete all[code];
  localStorage.setItem(TOKENS, JSON.stringify(all));
}

export function getVolume() {
  const raw = localStorage.getItem(VOLUME);
  if (raw == null || raw === '') return 1;
  const value = Number(raw);
  if (!Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0, value));
}

export function setVolume(value) {
  localStorage.setItem(VOLUME, String(value));
}
