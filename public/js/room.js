import { getRoom } from './api.js';
import { createPlayer, mediaErrorText } from './player.js';
import { createSync } from './sync.js';
import {
  clearToken,
  getName,
  getSessionId,
  getToken,
  getVolume,
  setName,
  setToken,
  setVolume,
} from './storage.js';
import { clockLabel, fmtTime, nameHue, toast } from './ui.js';

let generation = 0;
let cleanup = null;

export function destroyRoom() {
  generation += 1;
  const run = cleanup;
  cleanup = null;
  run?.();
}

export async function renderRoom(code) {
  destroyRoom();
  const gen = generation;
  const abort = new AbortController();
  const { signal } = abort;
  const alive = () => gen === generation;

  let socket = null;
  let sync = null;
  let player = null;
  let raf = 0;
  let pingTimer = 0;
  let scrubbing = false;
  let admin = false;
  let ready = false;
  let loadedUrl = '';
  let baseTitle = 'Birlikte İzle';
  let unread = 0;
  let mySession = '';
  let currentName = '';
  let lastAudible = getVolume() || 1;
  const seen = new Set();
  const pendingChats = [];

  const video = document.getElementById('video');
  const overlay = document.getElementById('screen-overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayText = document.getElementById('overlay-text');
  const overlayAction = document.getElementById('overlay-action');
  const roomTitle = document.getElementById('room-title');
  const roomCode = document.getElementById('room-code');
  const viewerCount = document.getElementById('viewer-count');
  const syncPill = document.getElementById('sync-pill');
  const nameGate = document.getElementById('name-gate');
  const chatLog = document.getElementById('chat-log');
  const seek = document.getElementById('seek');
  const played = document.getElementById('played');
  const buffered = document.getElementById('buffered');
  const timeCurrent = document.getElementById('time-current');
  const timeDuration = document.getElementById('time-duration');
  const play = document.getElementById('play');
  const volume = document.getElementById('volume');

  cleanup = () => {
    abort.abort();
    window.clearInterval(pingTimer);
    cancelAnimationFrame(raf);
    sync?.stop();
    player?.detach();
    if (socket) {
      socket.removeAllListeners();
      socket.close();
      socket = null;
    }
    document.title = 'Birlikte İzle';
  };

  video.disableRemotePlayback = true;
  video.preservesPitch = true;
  video.webkitPreservesPitch = true;
  applyVolume(getVolume());
  volume.value = String(video.muted ? 0 : video.volume);

  function showOverlay(mode, { title, text, action } = {}) {
    overlay.dataset.mode = mode;
    overlay.setAttribute('aria-hidden', 'false');
    if (title != null) overlayTitle.textContent = title;
    if (text != null) overlayText.textContent = text;
    overlayAction.hidden = !action;
    if (action) overlayAction.textContent = action;
  }

  function hideOverlay() {
    overlay.dataset.mode = 'hidden';
    overlay.setAttribute('aria-hidden', 'true');
    overlayAction.hidden = true;
  }

  function setSync(text, state) {
    syncPill.textContent = text;
    syncPill.dataset.state = state;
  }

  function paintTransport(status) {
    play.dataset.state = status === 'playing' ? 'playing' : 'paused';
    play.setAttribute('aria-label', status === 'playing' ? 'Durdur' : 'Oynat');
  }

  function applyRole() {
    play.disabled = !admin;
    seek.disabled = !admin;
    document.getElementById('admin-tools').hidden = !admin;
    document.getElementById('viewer-note').hidden = admin;
    const hit = document.getElementById('screen-hit');
    hit.dataset.admin = admin ? 'true' : 'false';
    hit.setAttribute('aria-label', admin ? 'Filmi başlat veya durdur' : 'Film');
  }

  function applyVolume(value) {
    const level = Math.min(1, Math.max(0, Number(value) || 0));
    video.volume = level;
    video.muted = level === 0;
    volume.value = String(level);
    setVolume(level);
    document.getElementById('mute').dataset.muted = level === 0 ? 'true' : 'false';
    document.getElementById('mute').setAttribute('aria-label', level === 0 ? 'Sesi aç' : 'Sesi kapat');
    if (level > 0) lastAudible = level;
  }

  function currentPosition() {
    return Number.isFinite(video.currentTime) ? video.currentTime : 0;
  }

  function emitAck(event, payload) {
    return new Promise((resolve) => {
      if (!socket?.connected) {
        resolve({ ok: false, error: 'Bağlantı yok.' });
        return;
      }
      socket.timeout(8000).emit(event, payload, (err, res) => {
        if (!alive()) {
          resolve({ ok: false, error: '' });
          return;
        }
        if (err) resolve({ ok: false, error: 'Sunucu yanıt vermedi.' });
        else resolve(res || { ok: false, error: 'Yanıt alınamadı.' });
      });
    });
  }

  function sendControl(action, position = currentPosition()) {
    if (!admin || !sync) return;
    sync.hold(1500);
    if (action === 'play') {
      paintTransport('playing');
      video.play().catch(() => {});
    } else if (action === 'pause') {
      paintTransport('paused');
      video.pause();
    } else if (Number.isFinite(position)) {
      try {
        video.currentTime = position;
      } catch {
        // The metadata may not be ready yet.
      }
    }
    emitAck('control', { action, position }).then((result) => {
      if (alive() && !result.ok && result.error) toast(result.error);
    });
  }

  function updateTimeline() {
    const duration = video.duration;
    const known = Number.isFinite(duration) && duration > 0;
    if (known) {
      seek.max = String(duration);
      timeDuration.textContent = fmtTime(duration);
    }
    if (scrubbing) {
      const value = Number(seek.value) || 0;
      timeCurrent.textContent = fmtTime(value);
      played.style.width = known ? `${(value / duration) * 100}%` : '0%';
      return;
    }
    const current = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    timeCurrent.textContent = fmtTime(current);
    if (!known) return;
    seek.value = String(Math.min(current, duration));
    played.style.width = `${(current / duration) * 100}%`;
    if (video.buffered.length) {
      const end = video.buffered.end(video.buffered.length - 1);
      buffered.style.width = `${Math.min(100, (end / duration) * 100)}%`;
    }
  }

  function renderViewers(list) {
    const people = list || [];
    const row = document.getElementById('viewer-row');
    row.replaceChildren();
    viewerCount.textContent = people.length === 1 ? '1 kişi' : `${people.length} kişi`;
    for (const person of people) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      if (!person.connected) chip.classList.add('is-away');
      if (person.sessionId === mySession) chip.classList.add('is-you');
      if (person.isAdmin) {
        chip.dataset.role = 'admin';
        chip.title = 'Yönetici';
      }
      chip.textContent = person.name;
      row.appendChild(chip);
    }
  }

  function addMessage(msg, { quiet = false } = {}) {
    if (!msg?.id || seen.has(msg.id)) return;
    seen.add(msg.id);
    chatLog.querySelector('.chat-empty')?.remove();
    const row = document.createElement('div');
    row.className = msg.type === 'system' ? 'msg system' : 'msg';
    if (msg.type === 'system') {
      const text = document.createElement('p');
      text.textContent = msg.text || '';
      row.appendChild(text);
    } else {
      const top = document.createElement('div');
      top.className = 'msg-top';
      const name = document.createElement('span');
      name.className = 'msg-name';
      name.textContent = msg.name || '';
      name.style.color = `hsl(${nameHue(msg.name)} 42% 74%)`;
      top.appendChild(name);
      if (msg.admin) {
        const badge = document.createElement('span');
        badge.className = 'msg-badge';
        badge.textContent = 'yönetici';
        top.appendChild(badge);
      }
      const time = document.createElement('time');
      time.dateTime = new Date(msg.at).toISOString();
      time.textContent = clockLabel(msg.at);
      top.appendChild(time);
      const body = document.createElement('p');
      body.textContent = msg.text || '';
      row.append(top, body);
    }
    const nearBottom = chatLog.scrollHeight - chatLog.scrollTop - chatLog.clientHeight < 90;
    chatLog.appendChild(row);
    if (nearBottom) chatLog.scrollTop = chatLog.scrollHeight;
    if (!quiet && msg.type === 'user' && document.visibilityState === 'hidden') {
      unread += 1;
      document.title = `(${unread}) ${baseTitle}`;
    }
  }

  function renderMessages(list) {
    seen.clear();
    chatLog.replaceChildren();
    if (!list?.length) {
      const empty = document.createElement('p');
      empty.className = 'chat-empty';
      empty.textContent = 'Sohbet burada başlar.';
      chatLog.appendChild(empty);
      return;
    }
    for (const msg of list) addMessage(msg, { quiet: true });
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  function loadVideo(url) {
    if (!url || url === loadedUrl) return;
    loadedUrl = url;
    showOverlay('loading', {
      title: roomTitle.textContent || 'Film',
      text: 'Film yükleniyor…',
    });
    sync?.setHls(player.load(url));
  }

  function applyState(state) {
    mySession = state.you.sessionId;
    admin = Boolean(state.you.isAdmin);
    applyRole();
    roomTitle.textContent = state.title;
    baseTitle = `${state.title} · Birlikte İzle`;
    if (document.visibilityState !== 'hidden') document.title = baseTitle;
    roomCode.textContent = state.code;
    renderViewers(state.viewers);
    renderMessages(state.messages);
    loadVideo(state.videoUrl);
    sync.setPlayback(state.playback);
    ready = true;
    for (const msg of pendingChats.splice(0)) addMessage(msg);
    const tried = sessionStorage.getItem('bi:triedToken');
    if (tried === code) {
      sessionStorage.removeItem('bi:triedToken');
      if (!admin) toast('Anahtar uyuşmadı. İzleyici olarak girildi.');
    }
    const rawKey = sessionStorage.getItem('bi:showKey');
    if (rawKey) {
      sessionStorage.removeItem('bi:showKey');
      try {
        const data = JSON.parse(rawKey);
        if (data.code === code) showKeyDialog();
      } catch {
        // Ignore a broken one-time prompt.
      }
    }
  }

  function showKeyDialog() {
    const token = getToken(code);
    if (!token) return;
    document.getElementById('key-code').textContent = code;
    document.getElementById('key-value').textContent = token;
    const dialog = document.getElementById('key-dialog');
    if (!dialog.open) dialog.showModal();
  }

  async function sendJoin() {
    const result = await emitAck('join', {
      code,
      name: currentName,
      sessionId: getSessionId(),
      adminToken: getToken(code),
    });
    if (!alive()) return;
    if (!result.ok) {
      showOverlay('error', { title: 'Giriş olmadı', text: result.error || 'Odaya girilemedi.' });
      return;
    }
    applyState(result.state);
  }

  function ping() {
    if (!socket?.connected || !sync) return;
    const sent = Date.now();
    socket.timeout(3000).emit('clock', sent, (err, serverNow) => {
      if (err || typeof serverNow !== 'number' || !alive()) return;
      const now = Date.now();
      const rtt = now - sent;
      if (rtt > 5000) return;
      sync.setClockOffset(serverNow - (sent + now) / 2);
    });
  }

  function startSession(name) {
    if (!window.io) {
      showOverlay('error', {
        title: 'Bağlantı kurulamadı',
        text: 'Oda servisi yüklenemedi. Sayfayı yenile.',
      });
      return;
    }
    currentName = name;
    nameGate.hidden = true;
    setSync('Bağlanıyor', 'wait');
    showOverlay('loading', { title: roomTitle.textContent || 'Film', text: 'Odaya bağlanılıyor…' });

    player = createPlayer(video, {
      onReady: () => sync?.tick(),
      onError: (text) => showOverlay('error', { title: 'Video açılmadı', text }),
    });
    sync = createSync(video);
    sync.setHooks({
      isScrubbing: () => scrubbing,
      onBlocked: () => {
        if (sync.getPlayback()?.status !== 'playing') return;
        showOverlay('blocked', {
          title: roomTitle.textContent || 'Film',
          text: 'Tarayıcı filmi kendiliğinden başlatmıyor.',
          action: 'İzlemeye başla',
        });
      },
      onPlaying: () => {
        const mode = overlay.dataset.mode;
        if (mode === 'blocked' || mode === 'loading') hideOverlay();
      },
      onEnded: (position) => {
        if (admin) sendControl('pause', position);
      },
      onState: (playback) => paintTransport(playback.status),
      onDrift: (drift) => {
        if (!socket?.connected) return;
        if (video.readyState < 2) return;
        const far = Math.abs(drift) > 8;
        if (far && syncPill.dataset.state !== 'wait') setSync('Eşitleniyor', 'wait');
        if (!far && syncPill.dataset.state !== 'ok') setSync('Eşitlendi', 'ok');
      },
    });
    sync.start();

    socket = window.io({
      autoConnect: false,
      reconnection: true,
      reconnectionDelay: 500,
      timeout: 8000,
    });
    socket.on('connect', () => {
      setSync('Eşitleniyor', 'wait');
      sendJoin();
      ping();
    });
    socket.on('disconnect', () => setSync('Bağlantı koptu', 'bad'));
    socket.on('connect_error', () => setSync('Bağlantı koptu', 'bad'));
    socket.on('playback', (playback) => sync.setPlayback(playback));
    socket.on('viewers', (list) => {
      if (ready) renderViewers(list);
    });
    socket.on('chat', (msg) => {
      if (!ready) pendingChats.push(msg);
      else addMessage(msg);
    });
    socket.on('video', (payload) => {
      if (!payload) return;
      roomTitle.textContent = payload.title;
      baseTitle = `${payload.title} · Birlikte İzle`;
      if (document.visibilityState !== 'hidden') document.title = baseTitle;
      loadedUrl = '';
      loadVideo(payload.videoUrl);
      sync.setPlayback(payload.playback);
    });
    socket.on('room-closed', (payload) => {
      toast(payload?.message || 'Oda kapatıldı.');
      location.hash = '#/';
    });
    socket.connect();
    pingTimer = window.setInterval(ping, 4000);
  }

  document.getElementById('gate-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = document.getElementById('gate-name').value.trim();
    const error = document.getElementById('gate-error');
    if (!name) {
      error.hidden = false;
      error.textContent = 'Görünen adını yaz.';
      return;
    }
    error.hidden = true;
    setName(name);
    const token = document.getElementById('gate-token').value.trim();
    if (token) {
      setToken(code, token);
      sessionStorage.setItem('bi:triedToken', code);
    }
    startSession(name);
  }, { signal });

  document.getElementById('leave-btn').addEventListener('click', () => {
    if (!socket?.connected) {
      location.hash = '#/';
      return;
    }
    socket.timeout(1500).emit('leave', () => {
      location.hash = '#/';
    });
  }, { signal });

  roomCode.addEventListener('click', async () => {
    const link = `${location.origin}${location.pathname}#/room/${code}`;
    try {
      await navigator.clipboard.writeText(link);
      toast('Davet linki kopyalandı');
    } catch {
      toast(link);
    }
  }, { signal });

  play.addEventListener('click', () => {
    const playing = sync?.getPlayback()?.status === 'playing';
    sendControl(playing ? 'pause' : 'play');
  }, { signal });

  document.getElementById('screen-hit').addEventListener('click', () => {
    if (overlay.dataset.mode !== 'hidden') return;
    if (!admin) return;
    const playing = sync?.getPlayback()?.status === 'playing';
    sendControl(playing ? 'pause' : 'play');
  }, { signal });

  document.getElementById('screen').addEventListener('contextmenu', (event) => {
    event.preventDefault();
  }, { signal });

  overlayAction.addEventListener('click', async () => {
    const ok = await sync?.unlock();
    if (ok) hideOverlay();
  }, { signal });

  let userAdjustedSeek = false;
  seek.addEventListener('pointerdown', () => {
    if (!admin) return;
    scrubbing = true;
    userAdjustedSeek = true;
  }, { signal });
  seek.addEventListener('input', () => {
    if (scrubbing) updateTimeline();
  }, { signal });
  seek.addEventListener('change', () => {
    if (!admin || !userAdjustedSeek) return;
    userAdjustedSeek = false;
    scrubbing = false;
    sendControl('seek', Number(seek.value));
  }, { signal });
  window.addEventListener('pointerup', () => {
    scrubbing = false;
  }, { signal });

  document.getElementById('mute').addEventListener('click', () => {
    if (video.muted || video.volume === 0) applyVolume(lastAudible || 1);
    else applyVolume(0);
  }, { signal });
  volume.addEventListener('input', () => applyVolume(volume.value), { signal });

  document.getElementById('fullscreen').addEventListener('click', () => {
    const stage = document.getElementById('stage');
    if (document.fullscreenElement) document.exitFullscreen();
    else stage.requestFullscreen().catch(() => toast('Tam ekran açılamadı.'));
  }, { signal });

  document.getElementById('change-video').addEventListener('click', () => {
    document.getElementById('next-title').value = roomTitle.textContent || '';
    document.getElementById('next-url').value = '';
    document.getElementById('video-error').hidden = true;
    const dialog = document.getElementById('video-dialog');
    if (!dialog.open) dialog.showModal();
  }, { signal });

  document.getElementById('video-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const error = document.getElementById('video-error');
    const result = await emitAck('set-video', {
      title: document.getElementById('next-title').value,
      videoUrl: document.getElementById('next-url').value,
    });
    if (!alive()) return;
    if (!result.ok) {
      error.hidden = false;
      error.textContent = result.error || 'Film değiştirilemedi.';
      return;
    }
    document.getElementById('video-dialog').close();
  }, { signal });

  document.getElementById('close-room').addEventListener('click', async () => {
    if (!confirm('Oda kapatılsın mı? İçerideki herkes çıkar.')) return;
    const result = await emitAck('close-room', {});
    if (alive() && !result.ok && result.error) toast(result.error);
  }, { signal });

  document.getElementById('show-key').addEventListener('click', showKeyDialog, { signal });
  document.getElementById('copy-key').addEventListener('click', async () => {
    const token = document.getElementById('key-value').textContent;
    try {
      await navigator.clipboard.writeText(token);
      toast('Yönetici anahtarı kopyalandı');
    } catch {
      toast('Anahtar kopyalanamadı.');
    }
  }, { signal });

  document.getElementById('forget-admin').addEventListener('click', () => {
    if (!confirm('Bu tarayıcıdaki yönetici anahtarı silinsin mi?')) return;
    clearToken(code);
    location.reload();
  }, { signal });

  document.getElementById('chat-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = document.getElementById('chat-input');
    const text = input.value;
    if (!text.trim()) return;
    input.value = '';
    const result = await emitAck('chat', { text });
    if (!alive()) return;
    if (!result.ok) {
      input.value = text;
      if (result.error) toast(result.error);
    }
  }, { signal });

  video.addEventListener('loadeddata', () => {
    if (overlay.dataset.mode === 'loading') hideOverlay();
    sync?.tick();
  }, { signal });
  video.addEventListener('error', () => {
    if (!loadedUrl) return;
    showOverlay('error', { title: 'Video açılmadı', text: mediaErrorText(loadedUrl) });
  }, { signal });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      unread = 0;
      document.title = baseTitle;
      sync?.tick();
    }
  }, { signal });

  document.addEventListener('keydown', (event) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;
    if (event.code === 'KeyM') {
      event.preventDefault();
      document.getElementById('mute').click();
      return;
    }
    if (event.code === 'Space' || event.code === 'KeyK') {
      if (tag === 'BUTTON' || tag === 'A') return;
      event.preventDefault();
      if (!admin) return;
      const playing = sync?.getPlayback()?.status === 'playing';
      sendControl(playing ? 'pause' : 'play');
      return;
    }
    if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
      event.preventDefault();
      if (!admin) return;
      const delta = event.code === 'ArrowLeft' ? -10 : 10;
      sendControl('seek', Math.max(0, currentPosition() + delta));
    }
  }, { signal });

  const loop = () => {
    updateTimeline();
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  try {
    const info = await getRoom(code, signal);
    if (!alive()) return;
    roomTitle.textContent = info.title;
    document.getElementById('gate-film').textContent = info.title;
    roomCode.textContent = code;
  } catch (error) {
    if (!alive() || error.name === 'AbortError') return;
    sessionStorage.setItem('bi:homeError', error.message || 'Oda bulunamadı.');
    location.hash = '#/';
    return;
  }

  const savedName = getName();
  if (savedName) startSession(savedName);
  else nameGate.hidden = false;
}
