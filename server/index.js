// Chicken Scream server: serves the built game, stores records and runs multiplayer rooms.
// Works fully offline on a LAN. On Render (or any host with TLS in front) set PORT only.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const RECORDS_FILE = path.join(DATA_DIR, 'records.json');
const PORT = Number(process.env.PORT || 3000);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 3443);
const ON_RENDER = !!process.env.RENDER;
const ENABLE_HTTPS = !ON_RENDER && process.env.NO_HTTPS !== '1';
const MAX_PLAYERS = 8;

/* ------------------------------ records ------------------------------ */

fs.mkdirSync(DATA_DIR, { recursive: true });
let records = [];
try {
  records = JSON.parse(fs.readFileSync(RECORDS_FILE, 'utf8'));
  if (!Array.isArray(records)) records = [];
} catch {
  records = [];
}
function saveRecords() {
  fs.writeFile(RECORDS_FILE, JSON.stringify(records, null, 1), () => {});
}
function addRecord(name, distance, eggs) {
  const clean = String(name || 'Pollo').replace(/[<>]/g, '').slice(0, 16) || 'Pollo';
  const d = Math.max(0, Math.min(100000, Math.round(Number(distance) || 0)));
  const e = Math.max(0, Math.min(10000, Math.round(Number(eggs) || 0)));
  records.push({ name: clean, distance: d, eggs: e, date: Date.now() });
  records.sort((a, b) => b.distance - a.distance);
  records = records.slice(0, 50);
  saveRecords();
  return records.findIndex((r) => r.distance === d && r.name === clean) + 1;
}

/* ------------------------------ static ------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.map': 'application/json',
};

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/records' && req.method === 'GET') {
    return sendJson(res, 200, records.slice(0, 20));
  }
  if (url.pathname === '/api/records' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 2000) req.destroy();
    });
    req.on('end', () => {
      try {
        const { name, distance, eggs } = JSON.parse(body);
        const rank = addRecord(name, distance, eggs);
        sendJson(res, 200, { rank, records: records.slice(0, 20) });
      } catch {
        sendJson(res, 400, { error: 'bad request' });
      }
    });
    return;
  }
  if (url.pathname === '/api/info') {
    return sendJson(res, 200, {
      lan: lanAddresses(),
      port: PORT,
      httpsPort: ENABLE_HTTPS ? HTTPS_PORT : null,
      rooms: rooms.size,
    });
  }
  if (url.pathname === '/healthz') return sendJson(res, 200, { ok: true });

  let file = path.normalize(path.join(DIST, decodeURIComponent(url.pathname)));
  if (!file.startsWith(DIST)) {
    res.writeHead(403);
    return res.end();
  }
  fs.stat(file, (err, st) => {
    if (err || st.isDirectory()) file = path.join(DIST, 'index.html');
    fs.readFile(file, (err2, data) => {
      if (err2) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Falta la carpeta dist/. Ejecuta "npm run build" primero.');
      }
      const ext = path.extname(file);
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
      });
      res.end(data);
    });
  });
}

/* ------------------------------ rooms ------------------------------ */

const rooms = new Map(); // code -> room
const clients = new Map(); // id -> client

function code4() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
  while (rooms.has(c));
  return c;
}
let nextId = 1;

function send(c, msg) {
  if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
}
function broadcast(room, msg, exceptId) {
  const s = JSON.stringify(msg);
  for (const id of room.players.keys()) {
    if (id === exceptId) continue;
    const c = clients.get(id);
    if (c && c.ws.readyState === 1) c.ws.send(s);
  }
}
function roomInfo(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    mode: room.mode,
    level: room.level,
    seed: room.seed,
    state: room.state,
    players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, char: p.char })),
  };
}
function roomList() {
  return [...rooms.values()].map((r) => ({
    code: r.code,
    mode: r.mode,
    level: r.level,
    players: r.players.size,
    state: r.state,
    host: r.players.get(r.hostId)?.name || '?',
  }));
}
function pushRoomList() {
  const list = roomList();
  for (const c of clients.values()) if (!c.room) send(c, { type: 'rooms', rooms: list });
}
function pushRoom(room) {
  broadcast(room, { type: 'room', room: roomInfo(room) });
}

function leaveRoom(c) {
  const room = c.room && rooms.get(c.room);
  c.room = null;
  if (!room) return;
  room.players.delete(c.id);
  broadcast(room, { type: 'peerLeft', id: c.id });
  if (room.players.size === 0) {
    clearTimeout(room.timer);
    rooms.delete(room.code);
  } else {
    if (room.hostId === c.id) room.hostId = room.players.keys().next().value;
    pushRoom(room);
    if (room.state === 'playing') maybeFinish(room);
  }
  pushRoomList();
}

function results(room) {
  const rows = [...room.players.values()].map((p) => ({
    id: p.id,
    name: p.name,
    color: p.color,
    finished: p.finished,
    time: p.time,
    distance: Math.round(p.distance),
    eggs: p.eggs,
  }));
  if (room.mode === 'race') {
    rows.sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished) return a.time - b.time;
      return b.distance - a.distance;
    });
  } else {
    rows.sort((a, b) => b.distance - a.distance);
  }
  return rows;
}

function endGame(room) {
  if (room.state !== 'playing') return;
  clearTimeout(room.timer);
  room.state = 'results';
  const rows = results(room);
  broadcast(room, { type: 'results', rows });
  if (room.mode === 'endless') for (const r of rows) if (r.distance > 0) addRecord(r.name, r.distance, r.eggs);
  pushRoom(room);
  pushRoomList();
}

function maybeFinish(room) {
  const ps = [...room.players.values()];
  if (room.mode === 'race' && ps.every((p) => p.finished)) endGame(room);
  if (room.mode === 'endless' && ps.every((p) => p.out)) endGame(room);
}

function onMessage(c, msg) {
  switch (msg.type) {
    case 'hello':
      c.name = String(msg.name || 'Pollo').replace(/[<>]/g, '').slice(0, 16) || 'Pollo';
      c.color = /^#[0-9a-f]{6}$/i.test(msg.color) ? msg.color : '#2f8cff';
      c.char = /^[a-z]{2,12}$/.test(msg.char) ? msg.char : 'pollo';
      send(c, { type: 'rooms', rooms: roomList() });
      break;
    case 'listRooms':
      send(c, { type: 'rooms', rooms: roomList() });
      break;
    case 'createRoom': {
      leaveRoom(c);
      const room = {
        code: code4(),
        hostId: c.id,
        mode: msg.mode === 'endless' ? 'endless' : 'race',
        level: Math.max(1, Math.min(8, Number(msg.level) || 1)),
        seed: Math.floor(Math.random() * 1e9),
        state: 'lobby',
        players: new Map(),
        timer: null,
      };
      rooms.set(room.code, room);
      joinRoom(c, room);
      break;
    }
    case 'joinRoom': {
      const room = rooms.get(String(msg.code || '').toUpperCase());
      if (!room) return send(c, { type: 'error', message: 'Esa sala no existe.' });
      if (room.players.size >= MAX_PLAYERS) return send(c, { type: 'error', message: 'La sala está llena (máx. 8).' });
      if (room.state !== 'lobby' && room.state !== 'results')
        return send(c, { type: 'error', message: 'La partida ya empezó. Espera a que termine.' });
      leaveRoom(c);
      joinRoom(c, room);
      break;
    }
    case 'leaveRoom':
      leaveRoom(c);
      send(c, { type: 'rooms', rooms: roomList() });
      break;
    case 'config': {
      const room = rooms.get(c.room);
      if (!room || room.hostId !== c.id || room.state === 'playing' || room.state === 'countdown') return;
      if (msg.mode) room.mode = msg.mode === 'endless' ? 'endless' : 'race';
      if (msg.level) room.level = Math.max(1, Math.min(8, Number(msg.level) || 1));
      pushRoom(room);
      pushRoomList();
      break;
    }
    case 'start': {
      const room = rooms.get(c.room);
      if (!room || room.hostId !== c.id || room.state === 'playing' || room.state === 'countdown') return;
      room.seed = Math.floor(Math.random() * 1e9);
      room.state = 'countdown';
      for (const p of room.players.values()) Object.assign(p, { finished: false, out: false, time: null, distance: 0, eggs: 0 });
      broadcast(room, { type: 'start', room: roomInfo(room), countdown: 3 });
      pushRoomList();
      setTimeout(() => {
        if (room.state !== 'countdown') return;
        room.state = 'playing';
        room.startedAt = Date.now();
        pushRoom(room);
        room.timer = setTimeout(() => endGame(room), room.mode === 'race' ? 240000 : 600000);
      }, 3000);
      break;
    }
    case 'state': {
      const room = rooms.get(c.room);
      if (!room || room.state !== 'playing') return;
      const p = room.players.get(c.id);
      if (p) p.distance = Math.max(p.distance, Number(msg.dist) || 0);
      broadcast(room, { type: 'peer', s: { ...msg.s, id: c.id } }, c.id);
      break;
    }
    case 'finish': {
      const room = rooms.get(c.room);
      const p = room?.players.get(c.id);
      if (!room || !p || room.state !== 'playing' || p.finished) return;
      p.finished = true;
      p.time = Math.max(0, Number(msg.time) || (Date.now() - room.startedAt) / 1000);
      p.eggs = Number(msg.eggs) || 0;
      p.distance = Number(msg.distance) || p.distance;
      broadcast(room, { type: 'peerFinished', id: c.id, place: [...room.players.values()].filter((x) => x.finished).length });
      maybeFinish(room);
      break;
    }
    case 'out': {
      const room = rooms.get(c.room);
      const p = room?.players.get(c.id);
      if (!room || !p || room.state !== 'playing') return;
      p.out = true;
      p.distance = Number(msg.distance) || p.distance;
      p.eggs = Number(msg.eggs) || 0;
      broadcast(room, { type: 'peerOut', id: c.id });
      maybeFinish(room);
      break;
    }
    case 'progress': {
      const room = rooms.get(c.room);
      const p = room?.players.get(c.id);
      if (p) p.distance = Math.max(p.distance, Number(msg.distance) || 0);
      break;
    }
    case 'backToLobby': {
      const room = rooms.get(c.room);
      if (!room || room.hostId !== c.id || room.state !== 'results') return;
      room.state = 'lobby';
      pushRoom(room);
      pushRoomList();
      break;
    }
  }
}

function joinRoom(c, room) {
  c.room = room.code;
  room.players.set(c.id, { id: c.id, name: c.name, color: c.color, char: c.char, finished: false, out: false, time: null, distance: 0, eggs: 0 });
  pushRoom(room);
  pushRoomList();
}

function attachWs(server) {
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (!req.url.startsWith('/ws')) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => {
      const c = { id: 'p' + nextId++, ws, name: 'Pollo', color: '#2f8cff', char: 'pollo', room: null, alive: true };
      clients.set(c.id, c);
      send(c, { type: 'welcome', id: c.id });
      ws.on('pong', () => (c.alive = true));
      ws.on('message', (data) => {
        if (data.length > 4096) return;
        try {
          onMessage(c, JSON.parse(data));
        } catch {
          /* ignore malformed */
        }
      });
      ws.on('close', () => {
        leaveRoom(c);
        clients.delete(c.id);
      });
    });
  });
}

setInterval(() => {
  for (const c of clients.values()) {
    if (!c.alive) {
      c.ws.terminate();
      continue;
    }
    c.alive = false;
    try {
      c.ws.ping();
    } catch {
      /* ignore */
    }
  }
}, 15000);

/* ------------------------------ boot ------------------------------ */

const httpServer = http.createServer(handler);
attachWs(httpServer);
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🐔  Chicken Scream listo`);
  console.log(`   Local:      http://localhost:${PORT}`);
  if (!ON_RENDER) for (const ip of lanAddresses()) console.log(`   Red local:  http://${ip}:${PORT}`);
});

async function startHttps() {
  const certDir = path.join(DATA_DIR, 'cert');
  const keyFile = path.join(certDir, 'key.pem');
  const certFile = path.join(certDir, 'cert.pem');
  let key;
  let cert;
  try {
    key = fs.readFileSync(keyFile);
    cert = fs.readFileSync(certFile);
  } catch {
    const selfsigned = (await import('selfsigned')).default;
    const ips = lanAddresses();
    const pems = selfsigned.generate([{ name: 'commonName', value: 'chicken-scream.local' }], {
      days: 3650,
      keySize: 2048,
      algorithm: 'sha256',
      extensions: [
        {
          name: 'subjectAltName',
          altNames: [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }, ...ips.map((ip) => ({ type: 7, ip }))],
        },
      ],
    });
    fs.mkdirSync(certDir, { recursive: true });
    fs.writeFileSync(keyFile, pems.private);
    fs.writeFileSync(certFile, pems.cert);
    key = pems.private;
    cert = pems.cert;
  }
  const httpsServer = https.createServer({ key, cert }, handler);
  attachWs(httpsServer);
  httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
    console.log(`\n   🎤 Para usar el MICRÓFONO desde otros dispositivos abre (acepta el aviso del certificado):`);
    for (const ip of lanAddresses()) console.log(`   https://${ip}:${HTTPS_PORT}`);
    console.log('');
  });
}
if (ENABLE_HTTPS) startHttps().catch((e) => console.warn('HTTPS desactivado:', e.message));
