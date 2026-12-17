import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'fs';
import path from 'path';
import {
  cleanMessage,
  cleanName,
  cleanTitle,
  expectedPosition,
  freshPlayback,
  makeCode,
  makeId,
  makeToken,
  normalizeCode,
  publicPlayback,
  reduceControl,
  refreshAnchor,
  settleAfterRestart,
  validateVideoUrl,
} from './playback.js';

const MAX_ROOMS = 30;
const MAX_VIEWERS = 50;
const MAX_MESSAGES = 200;
const LEAVE_GRACE_MS = 12000;

export function createStore(filePath) {
  const rooms = new Map();
  let persistTimer = null;

  function persist() {
    const dir = path.dirname(filePath);
    mkdirSync(dir, { recursive: true });
    const data = {};
    for (const room of rooms.values()) {
      data[room.code] = {
        code: room.code,
        title: room.title,
        videoUrl: room.videoUrl,
        adminToken: room.adminToken,
        createdAt: room.createdAt,
        playback: room.playback,
      };
    }
    const tmp = `${filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2));
    try {
      unlinkSync(filePath);
    } catch {
      // The file may not exist yet.
    }
    renameSync(tmp, filePath);
  }

  function schedulePersist() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      checkpoint();
    }, 400);
  }

  function checkpoint() {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.playback.status === 'playing') {
        room.playback = refreshAnchor(room.playback, now);
      }
    }
    persist();
  }

  function load() {
    if (!existsSync(filePath)) return;
    let raw;
    try {
      raw = JSON.parse(readFileSync(filePath, 'utf8'));
    } catch {
      return;
    }
    const now = Date.now();
    for (const item of Object.values(raw || {})) {
      if (!item?.code || typeof item.adminToken !== 'string' || item.adminToken.length < 16) continue;
      const code = normalizeCode(item.code);
      if (code.length !== 6) continue;
      const checked = validateVideoUrl(item.videoUrl);
      if (!checked.ok) continue;
      rooms.set(code, {
        code,
        title: cleanTitle(item.title),
        videoUrl: checked.url,
        adminToken: item.adminToken,
        createdAt: Number(item.createdAt) || now,
        playback: settleAfterRestart(item.playback, now),
        viewers: new Map(),
        messages: [],
      });
    }
    if (rooms.size) persist();
  }

  function publicViewers(room) {
    return [...room.viewers.values()].map((viewer) => ({
      sessionId: viewer.sessionId,
      name: viewer.name,
      isAdmin: viewer.isAdmin,
      connected: viewer.connected,
    }));
  }

  function clientState(room, sessionId) {
    const you = room.viewers.get(sessionId);
    const now = Date.now();
    return {
      code: room.code,
      title: room.title,
      videoUrl: room.videoUrl,
      playback: publicPlayback(room.playback, now),
      viewers: publicViewers(room),
      messages: room.messages,
      you: {
        name: you?.name || '',
        isAdmin: Boolean(you?.isAdmin),
        sessionId,
      },
    };
  }

  function pushMessage(room, fields) {
    const message = { id: makeId(), at: Date.now(), ...fields };
    room.messages.push(message);
    if (room.messages.length > MAX_MESSAGES) {
      room.messages.splice(0, room.messages.length - MAX_MESSAGES);
    }
    return message;
  }

  function pauseIfEmpty(room) {
    const anyone = [...room.viewers.values()].some((viewer) => viewer.connected);
    if (anyone || room.playback.status !== 'playing') return null;
    const now = Date.now();
    room.playback = {
      seq: room.playback.seq + 1,
      status: 'paused',
      position: expectedPosition(room.playback, now),
      anchor: now,
    };
    schedulePersist();
    return publicPlayback(room.playback, now);
  }

  function createRoom({ title, videoUrl, adminName }) {
    if (rooms.size >= MAX_ROOMS) {
      return { ok: false, error: 'Açık oda sınırı doldu. Kullanılmayan bir odayı kapat.' };
    }
    const name = cleanName(adminName);
    if (!name) return { ok: false, error: 'Görünen adını yaz.' };
    const checked = validateVideoUrl(videoUrl);
    if (!checked.ok) return checked;

    let code = makeCode();
    while (rooms.has(code)) code = makeCode();
    const now = Date.now();
    const room = {
      code,
      title: cleanTitle(title),
      videoUrl: checked.url,
      adminToken: makeToken(),
      createdAt: now,
      playback: freshPlayback(now),
      viewers: new Map(),
      messages: [],
    };
    rooms.set(code, room);
    persist();
    return {
      ok: true,
      code: room.code,
      title: room.title,
      adminToken: room.adminToken,
    };
  }

  function get(code) {
    return rooms.get(normalizeCode(code)) || null;
  }

  function getPublicInfo(code) {
    const room = get(code);
    if (!room) return null;
    return { code: room.code, title: room.title };
  }

  function joinViewer(code, info) {
    const room = get(code);
    if (!room) return { ok: false, error: 'Oda bulunamadı.' };
    const name = cleanName(info.name);
    if (!name) return { ok: false, error: 'Görünen adını yaz.' };
    const sessionId = String(info.sessionId || '');
    if (!/^[\w-]{8,64}$/.test(sessionId)) {
      return { ok: false, error: 'Oturum geçersiz. Sayfayı yenile.' };
    }

    const existing = room.viewers.get(sessionId);
    const connected = [...room.viewers.values()].filter((viewer) => viewer.connected).length;
    if (!existing && connected >= MAX_VIEWERS) {
      return { ok: false, error: 'Oda dolu. En fazla 50 kişi girebilir.' };
    }

    if (existing?.timer) {
      clearTimeout(existing.timer);
      existing.timer = null;
    }

    const viewer = existing || { sessionId };
    viewer.socketId = info.socketId;
    viewer.name = name;
    viewer.isAdmin = Boolean(info.isAdmin);
    viewer.connected = true;
    room.viewers.set(sessionId, viewer);

    const rejoined = Boolean(existing);
    const message = rejoined
      ? null
      : pushMessage(room, { type: 'system', text: `${name} odaya katıldı` });

    return {
      ok: true,
      rejoined,
      message,
      state: clientState(room, sessionId),
      viewers: publicViewers(room),
    };
  }

  function disconnectViewer(code, sessionId, socketId) {
    const room = get(code);
    const viewer = room?.viewers.get(sessionId);
    if (!viewer || viewer.socketId !== socketId) return null;
    viewer.connected = false;
    viewer.timer = setTimeout(() => {
      expireViewer(code, sessionId, socketId);
    }, LEAVE_GRACE_MS);
    return { viewers: publicViewers(room) };
  }

  const expireHandlers = new Set();

  function onViewerExpired(handler) {
    expireHandlers.add(handler);
    return () => expireHandlers.delete(handler);
  }

  function expireViewer(code, sessionId, socketId) {
    const room = get(code);
    const viewer = room?.viewers.get(sessionId);
    if (!viewer || viewer.connected || viewer.socketId !== socketId) return null;
    room.viewers.delete(sessionId);
    const message = pushMessage(room, { type: 'system', text: `${viewer.name} ayrıldı` });
    const playback = pauseIfEmpty(room);
    const payload = {
      code: room.code,
      message,
      viewers: publicViewers(room),
      playback,
    };
    for (const handler of expireHandlers) handler(payload);
    return payload;
  }

  function leaveNow(code, sessionId) {
    const room = get(code);
    const viewer = room?.viewers.get(sessionId);
    if (!viewer) return null;
    if (viewer.timer) clearTimeout(viewer.timer);
    room.viewers.delete(sessionId);
    const message = pushMessage(room, { type: 'system', text: `${viewer.name} ayrıldı` });
    const playback = pauseIfEmpty(room);
    return {
      message,
      viewers: publicViewers(room),
      playback,
    };
  }

  function addChat(code, sessionId, text) {
    const room = get(code);
    if (!room) return { ok: false, error: 'Oda bulunamadı.' };
    const viewer = room.viewers.get(sessionId);
    if (!viewer?.connected) return { ok: false, error: 'Önce odaya gir.' };
    const clean = cleanMessage(text);
    if (!clean) return { ok: false, error: 'Boş mesaj gönderilemez.' };
    const message = pushMessage(room, {
      type: 'user',
      name: viewer.name,
      admin: viewer.isAdmin,
      text: clean,
    });
    return { ok: true, message };
  }

  function control(code, action, position) {
    const room = get(code);
    if (!room) return null;
    const now = Date.now();
    const next = reduceControl(room.playback, action, position, now);
    if (!next) return null;
    room.playback = next;
    schedulePersist();
    return publicPlayback(room.playback, now);
  }

  function setVideo(code, input) {
    const room = get(code);
    if (!room) return { ok: false, error: 'Oda bulunamadı.' };
    const checked = validateVideoUrl(input.videoUrl);
    if (!checked.ok) return checked;
    room.videoUrl = checked.url;
    if (String(input.title || '').trim()) room.title = cleanTitle(input.title);
    const now = Date.now();
    room.playback = freshPlayback(now, room.playback.seq + 1);
    schedulePersist();
    return {
      ok: true,
      title: room.title,
      videoUrl: room.videoUrl,
      playback: publicPlayback(room.playback, now),
    };
  }

  function closeRoom(code) {
    const room = get(code);
    if (!room) return false;
    for (const viewer of room.viewers.values()) {
      if (viewer.timer) clearTimeout(viewer.timer);
    }
    rooms.delete(room.code);
    persist();
    return true;
  }

  function playbackSnapshot(code) {
    const room = get(code);
    if (!room) return null;
    return publicPlayback(room.playback, Date.now());
  }

  function roomsWithPeople() {
    return [...rooms.values()].filter((room) => (
      [...room.viewers.values()].some((viewer) => viewer.connected)
    ));
  }

  function dispose() {
    clearTimeout(persistTimer);
    for (const room of rooms.values()) {
      for (const viewer of room.viewers.values()) {
        if (viewer.timer) clearTimeout(viewer.timer);
      }
    }
  }

  return {
    load,
    checkpoint,
    dispose,
    createRoom,
    get,
    getPublicInfo,
    joinViewer,
    disconnectViewer,
    onViewerExpired,
    leaveNow,
    addChat,
    control,
    setVideo,
    closeRoom,
    playbackSnapshot,
    roomsWithPeople,
    publicViewers,
    clientState,
  };
}
