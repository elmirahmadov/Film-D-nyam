import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { cleanName } from './playback.js';

const ADMIN_NAME = String(process.env.ADMIN_NAME || 'whoiselmry').trim();
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || 'Elmir123ase!');
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14;

function fold(value) {
  return String(value || '').trim().toLocaleLowerCase('tr-TR');
}

function digest(value) {
  return createHash('sha256').update(String(value ?? '')).digest();
}

function secretsMatch(left, right) {
  return timingSafeEqual(digest(left), digest(right));
}

export function isAdminName(name) {
  return fold(name) === fold(ADMIN_NAME);
}

export function isGulName(name) {
  const folded = fold(name);
  return folded === 'gül' || folded === 'gul';
}

export function createAuth() {
  const sessions = new Map();
  const attempts = new Map();

  function prune() {
    const now = Date.now();
    for (const [token, session] of sessions) {
      if (now - session.createdAt > SESSION_TTL_MS) sessions.delete(token);
    }
  }

  function tooManyAttempts(key) {
    const now = Date.now();
    const recent = (attempts.get(key) || []).filter((stamp) => now - stamp < 10 * 60 * 1000);
    attempts.set(key, recent);
    return recent.length >= 8;
  }

  function noteAttempt(key) {
    const recent = attempts.get(key) || [];
    recent.push(Date.now());
    attempts.set(key, recent);
  }

  function login({ name, password } = {}, ip = '') {
    prune();
    const clean = cleanName(name);
    if (!clean) return { ok: false, error: 'Adını yaz.' };

    const admin = isAdminName(clean);
    if (admin) {
      const key = `${ip}|admin`;
      if (tooManyAttempts(key)) {
        return { ok: false, error: 'Çok fazla deneme. Biraz sonra tekrar dene.' };
      }
      if (!String(password || '')) {
        return { ok: false, error: 'Yönetici şifresi gerekli.', needsPassword: true };
      }
      if (!secretsMatch(password, ADMIN_PASSWORD)) {
        noteAttempt(key);
        return { ok: false, error: 'Şifre yanlış.', needsPassword: true };
      }
    }

    const token = randomBytes(24).toString('hex');
    const displayName = admin ? ADMIN_NAME : clean;
    sessions.set(token, {
      name: displayName,
      isAdmin: admin,
      createdAt: Date.now(),
    });

    return {
      ok: true,
      name: displayName,
      isAdmin: admin,
      token,
      welcome: isGulName(displayName) ? 'gul' : null,
    };
  }

  function sessionOf(token) {
    prune();
    const session = sessions.get(String(token || ''));
    if (!session) return null;
    if (Date.now() - session.createdAt > SESSION_TTL_MS) {
      sessions.delete(String(token));
      return null;
    }
    return session;
  }

  function logout(token) {
    sessions.delete(String(token || ''));
  }

  return { login, sessionOf, logout };
}
