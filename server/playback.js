import { createHash, randomBytes, timingSafeEqual } from 'crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_POSITION = 60 * 60 * 12;

const PLAYER_HOSTS = new Set([
  'iframe.mediadelivery.net',
  'player.mediadelivery.net',
  'video.bunnycdn.com',
]);

export function roundTime(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

function cleanText(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function cleanName(name) {
  return cleanText(name, 24);
}

export function cleanTitle(title) {
  return cleanText(title, 120) || 'Adsız film';
}

export function cleanMessage(text) {
  return cleanText(text, 500);
}

export function normalizeCode(code) {
  return String(code ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function validateVideoUrl(raw) {
  let url;
  try {
    url = new URL(String(raw ?? '').trim());
  } catch {
    return { ok: false, error: 'Geçerli bir video bağlantısı gir.' };
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, error: 'Bağlantı http veya https olmalı.' };
  }

  if (url.username || url.password) {
    return { ok: false, error: 'Bağlantıda kullanıcı adı veya parola olmasın.' };
  }

  if (PLAYER_HOSTS.has(url.hostname.toLowerCase())) {
    return {
      ok: false,
      error:
        'Bu bir oynatıcı sayfası. Bunny Stream’de videonun HLS adresini (playlist.m3u8) veya MP4 adresini (play_720p.mp4) yapıştır. iframe adresi herkesi aynı karede tutamaz.',
    };
  }

  const href = url.toString();
  if (href.length > 4000) {
    return { ok: false, error: 'Bağlantı çok uzun.' };
  }

  return { ok: true, url: href };
}

export function tokensMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const left = createHash('sha256').update(a).digest();
  const right = createHash('sha256').update(b).digest();
  return timingSafeEqual(left, right);
}

export function makeCode() {
  const bytes = randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i += 1) code += ALPHABET[bytes[i] % ALPHABET.length];
  return code;
}

export function makeToken() {
  return randomBytes(24).toString('hex');
}

export function makeId() {
  return randomBytes(8).toString('hex');
}

export function freshPlayback(now = Date.now(), seq = 1) {
  return {
    seq,
    status: 'paused',
    position: 0,
    anchor: now,
  };
}

export function expectedPosition(playback, now) {
  const position = Number(playback?.position) || 0;
  if (playback?.status !== 'playing') return roundTime(Math.max(0, position));
  const anchor = Number(playback.anchor) || now;
  const elapsed = Math.max(0, (now - anchor) / 1000);
  return roundTime(Math.min(MAX_POSITION, Math.max(0, position + elapsed)));
}

// A restarted server must not skip the film by the whole time it was closed.
// Only a few seconds after the last saved anchor are kept, then the film pauses.
export function settleAfterRestart(playback, now) {
  const status = playback?.status === 'playing' ? 'playing' : 'paused';
  const anchor = Number(playback?.anchor) || now;
  const position = Number(playback?.position) || 0;
  const gap = Math.max(0, now - anchor);
  const extra = status === 'playing' ? Math.min(gap, 15000) / 1000 : 0;
  return {
    seq: (Number(playback?.seq) || 0) + 1,
    status: 'paused',
    position: roundTime(Math.min(MAX_POSITION, Math.max(0, position + extra))),
    anchor: now,
  };
}

export function reduceControl(playback, action, position, now) {
  if (!['play', 'pause', 'seek'].includes(action)) return null;
  const raw = Number(position);
  const pos = roundTime(Math.min(MAX_POSITION, Math.max(0, Number.isFinite(raw) ? raw : 0)));
  const seq = (Number(playback?.seq) || 0) + 1;
  if (action === 'play') return { seq, status: 'playing', position: pos, anchor: now };
  if (action === 'pause') return { seq, status: 'paused', position: pos, anchor: now };
  return {
    seq,
    status: playback?.status === 'playing' ? 'playing' : 'paused',
    position: pos,
    anchor: now,
  };
}

export function refreshAnchor(playback, now) {
  if (playback?.status !== 'playing') return playback;
  return {
    ...playback,
    position: expectedPosition(playback, now),
    anchor: now,
  };
}

export function publicPlayback(playback, now = Date.now()) {
  return {
    seq: playback.seq,
    status: playback.status,
    position: roundTime(playback.position),
    anchor: playback.anchor,
    serverNow: now,
  };
}
