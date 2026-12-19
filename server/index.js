import express from 'express';
import { createServer } from 'http';
import os from 'os';
import path from 'path';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { createAuth } from './auth.js';
import { normalizeCode } from './playback.js';
import { createStore } from './rooms.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, '..', 'public');
const defaultDataFile = path.join(__dirname, '..', 'data', 'rooms.json');

function lanAddresses() {
  const addresses = [];
  for (const nets of Object.values(os.networkInterfaces())) {
    for (const net of nets || []) {
      if (net.family === 'IPv4' && !net.internal) addresses.push(net.address);
    }
  }
  return addresses;
}

function reply(ack, payload) {
  if (typeof ack === 'function') ack(payload);
}

export async function start({ port = 3000, dataFile = defaultDataFile } = {}) {
  const store = createStore(dataFile);
  store.load();
  const auth = createAuth();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/auth/login', (req, res) => {
    const result = auth.login(req.body || {}, req.ip || '');
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/auth/logout', (req, res) => {
    auth.logout(req.body?.token);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const session = auth.sessionOf(req.get('x-session') || req.query.token);
    if (!session) return res.status(401).json({ ok: false, error: 'Oturum bulunamadı.' });
    res.json({ ok: true, name: session.name, isAdmin: session.isAdmin });
  });

  app.post('/api/rooms', (req, res) => {
    const session = auth.sessionOf(req.body?.sessionToken || req.get('x-session'));
    if (!session?.isAdmin) {
      return res.status(403).json({ ok: false, error: 'Odayı yalnızca yönetici açabilir.' });
    }
    const result = store.createRoom({
      ...(req.body || {}),
      adminName: session.name,
    });
    res.status(result.ok ? 201 : 400).json(result);
  });

  app.get('/api/rooms/:code', (req, res) => {
    const info = store.getPublicInfo(req.params.code);
    if (!info) return res.status(404).json({ ok: false, error: 'Oda bulunamadı.' });
    res.json({ ok: true, ...info });
  });

  app.use(express.static(publicDir, {
    index: 'index.html',
    etag: true,
    maxAge: 0,
    setHeaders(res) {
      res.setHeader('Cache-Control', 'no-cache');
    },
  }));

  app.use((error, _req, res, next) => {
    if (error instanceof SyntaxError && 'body' in error) {
      return res.status(400).json({ ok: false, error: 'Geçersiz istek.' });
    }
    return next(error);
  });

  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    pingInterval: 10000,
    pingTimeout: 20000,
    maxHttpBufferSize: 100_000,
  });

  const expireUnsubscribe = store.onViewerExpired((payload) => {
    io.to(payload.code).emit('viewers', payload.viewers);
    io.to(payload.code).emit('chat', payload.message);
    if (payload.playback) io.to(payload.code).emit('playback', payload.playback);
  });

  function roomCodeOf(socket) {
    return socket.data.code || '';
  }

  function allowChat(socket) {
    const now = Date.now();
    const recent = (socket.data.chatTimes || []).filter((stamp) => now - stamp < 10_000);
    if (recent.length >= 8) {
      socket.data.chatTimes = recent;
      return false;
    }
    recent.push(now);
    socket.data.chatTimes = recent;
    return true;
  }

  io.on('connection', (socket) => {
    socket.on('clock', (_sent, ack) => {
      reply(ack, Date.now());
    });

    socket.on('join', (payload = {}, ack) => {
      try {
        const code = normalizeCode(payload.code);
        const room = store.get(code);
        if (!room) return reply(ack, { ok: false, error: 'Oda bulunamadı.' });

        const nextSession = String(payload.sessionId || '');
        const switching = socket.data.code
          && (socket.data.code !== code || socket.data.sessionId !== nextSession);
        if (switching) {
          const previousCode = socket.data.code;
          const previous = store.leaveNow(previousCode, socket.data.sessionId);
          socket.leave(previousCode);
          if (previous) {
            io.to(previousCode).emit('viewers', previous.viewers);
            io.to(previousCode).emit('chat', previous.message);
            if (previous.playback) io.to(previousCode).emit('playback', previous.playback);
          }
        }

        const session = auth.sessionOf(payload.sessionToken);
        if (!session) return reply(ack, { ok: false, error: 'Önce adınla giriş yap.' });
        const isAdmin = Boolean(session.isAdmin);
        const result = store.joinViewer(code, {
          sessionId: payload.sessionId,
          socketId: socket.id,
          name: session.name,
          isAdmin,
        });
        if (!result.ok) return reply(ack, result);

        socket.data.code = code;
        socket.data.sessionId = result.state.you.sessionId;
        socket.data.isAdmin = result.state.you.isAdmin;
        socket.join(code);

        reply(ack, { ok: true, state: result.state });
        io.to(code).emit('viewers', result.viewers);
        if (result.message) io.to(code).emit('chat', result.message);
      } catch (error) {
        console.error(error);
        reply(ack, { ok: false, error: 'Sunucu hatası.' });
      }
    });

    socket.on('control', (payload = {}, ack) => {
      if (!socket.data.isAdmin || !roomCodeOf(socket)) {
        return reply(ack, { ok: false, error: 'Sadece yönetici oynatabilir.' });
      }
      const position = Number(payload.position);
      if (!Number.isFinite(position)) {
        return reply(ack, { ok: false, error: 'Geçersiz süre.' });
      }
      const playback = store.control(roomCodeOf(socket), payload.action, position);
      if (!playback) return reply(ack, { ok: false, error: 'Geçersiz komut.' });
      io.to(roomCodeOf(socket)).emit('playback', playback);
      reply(ack, { ok: true, playback });
    });

    socket.on('chat', (payload = {}, ack) => {
      if (!roomCodeOf(socket)) return reply(ack, { ok: false, error: 'Önce odaya gir.' });
      if (!allowChat(socket)) {
        return reply(ack, { ok: false, error: 'Çok hızlı yazıyorsun. Biraz bekle.' });
      }
      const result = store.addChat(roomCodeOf(socket), socket.data.sessionId, payload.text);
      if (!result.ok) return reply(ack, result);
      io.to(roomCodeOf(socket)).emit('chat', result.message);
      reply(ack, { ok: true });
    });

    socket.on('set-video', (payload = {}, ack) => {
      if (!socket.data.isAdmin || !roomCodeOf(socket)) {
        return reply(ack, { ok: false, error: 'Sadece yönetici filmi değiştirebilir.' });
      }
      const result = store.setVideo(roomCodeOf(socket), payload);
      if (!result.ok) return reply(ack, result);
      io.to(roomCodeOf(socket)).emit('video', {
        title: result.title,
        videoUrl: result.videoUrl,
        playback: result.playback,
      });
      reply(ack, { ok: true });
    });

    socket.on('close-room', (_payload, ack) => {
      const code = roomCodeOf(socket);
      if (!socket.data.isAdmin || !code) {
        return reply(ack, { ok: false, error: 'Sadece yönetici odayı kapatabilir.' });
      }
      io.to(code).emit('room-closed', { message: 'Yönetici odayı kapattı.' });
      store.closeRoom(code);
      reply(ack, { ok: true });
    });

    socket.on('leave', (ack) => {
      const code = roomCodeOf(socket);
      const sessionId = socket.data.sessionId;
      if (!code || !sessionId) return reply(ack, { ok: true });
      const result = store.leaveNow(code, sessionId);
      socket.data.code = '';
      socket.leave(code);
      if (result) {
        io.to(code).emit('viewers', result.viewers);
        io.to(code).emit('chat', result.message);
        if (result.playback) io.to(code).emit('playback', result.playback);
      }
      reply(ack, { ok: true });
    });

    socket.on('disconnect', () => {
      const code = roomCodeOf(socket);
      const sessionId = socket.data.sessionId;
      if (!code || !sessionId) return;
      const result = store.disconnectViewer(code, sessionId, socket.id);
      if (result) io.to(code).emit('viewers', result.viewers);
    });
  });

  await new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, '0.0.0.0', resolve);
  });

  const actualPort = httpServer.address().port;
  const heartbeat = setInterval(() => {
    const nowRooms = store.roomsWithPeople();
    for (const room of nowRooms) {
      const playback = store.playbackSnapshot(room.code);
      if (playback) io.to(room.code).emit('playback', playback);
    }
  }, 2000);
  const snapshot = setInterval(() => store.checkpoint(), 5000);

  return {
    port: actualPort,
    async close() {
      clearInterval(heartbeat);
      clearInterval(snapshot);
      expireUnsubscribe();
      await new Promise((resolve) => io.close(() => resolve()));
      store.dispose();
      store.checkpoint();
      if (typeof httpServer.closeAllConnections === 'function') {
        httpServer.closeAllConnections();
      }
      await new Promise((resolve) => httpServer.close(() => resolve()));
    },
  };
}

const isMain = process.argv[1]
  && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  start({ port }).then((ctx) => {
    console.log('Birlikte İzle hazır');
    console.log(`  Bu bilgisayar: http://localhost:${ctx.port}`);
    for (const ip of lanAddresses()) {
      console.log(`  Aynı ağ:       http://${ip}:${ctx.port}`);
    }
    const shutdown = async () => {
      await ctx.close();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }).catch((error) => {
    if (error?.code === 'EADDRINUSE') {
      console.error(`Port ${port} kullanımda. Başka bir programı kapat veya PORT=3001 npm start dene.`);
    } else {
      console.error(error);
    }
    process.exit(1);
  });
}
