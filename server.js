// server.js
// Server WebSocket realtime per-room kanggo Tembalang Nyisi

import http from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 8080);
const STALE_MS = 12000;

// roomName -> Map(clientId -> { ws, state, lastSeen })
const rooms = new Map();

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Tembalang Nyisi WebSocket relay aktif.');
});

const wss = new WebSocketServer({ server });

function getRoom(roomName) {
  const key = String(roomName || 'semarang-tembalang-1').slice(0, 64);
  if (!rooms.has(key)) rooms.set(key, new Map());
  return rooms.get(key);
}

function broadcastRoom(roomMap, payload, excludeClientId = null) {
  const raw = JSON.stringify(payload);
  for (const [id, entry] of roomMap.entries()) {
    if (id === excludeClientId) continue;
    if (entry.ws.readyState === entry.ws.OPEN) {
      entry.ws.send(raw);
    }
  }
}

function removeClient(roomName, clientId) {
  const roomMap = rooms.get(roomName);
  if (!roomMap) return;
  const entry = roomMap.get(clientId);
  if (!entry) return;

  roomMap.delete(clientId);
  broadcastRoom(roomMap, { type: 'leave', clientId });

  if (roomMap.size === 0) {
    rooms.delete(roomName);
  }
}

wss.on('connection', (ws) => {
  let currentRoom = null;
  let currentId = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg.clientId !== 'string') return;

    const roomName = String(msg.room || 'semarang-tembalang-1').slice(0, 64);
    const clientId = msg.clientId.slice(0, 32);
    const roomMap = getRoom(roomName);
    const now = Date.now();

    if (msg.type === 'join') {
      currentRoom = roomName;
      currentId = clientId;

      const peers = [];
      for (const [id, entry] of roomMap.entries()) {
        if (id !== clientId && entry.state) peers.push(entry.state);
      }

      roomMap.set(clientId, {
        ws,
        lastSeen: now,
        state: {
          clientId,
          nickname: String(msg.nickname || 'Pembalap H').slice(0, 20),
          distance: 0,
          laneOffset: 0,
          speedKmh: 0,
          anger: 0,
        },
      });

      ws.send(JSON.stringify({ type: 'snapshot', peers }));
      return;
    }

    const entry = roomMap.get(clientId);
    if (!entry) return;
    entry.lastSeen = now;

    if (msg.type === 'state') {
      entry.state = {
        clientId,
        nickname: String(msg.nickname || entry.state?.nickname || 'Pembalap H').slice(0, 20),
        distance: Number(msg.distance) || 0,
        laneOffset: Math.max(-1.5, Math.min(1.5, Number(msg.laneOffset) || 0)),
        speedKmh: Math.max(0, Math.min(220, Number(msg.speedKmh) || 0)),
        anger: Math.max(0, Math.min(100, Number(msg.anger) || 0)),
      };
      broadcastRoom(roomMap, { type: 'state', ...entry.state }, clientId);
      return;
    }

    if (msg.type === 'shout') {
      broadcastRoom(
        roomMap,
        {
          type: 'shout',
          clientId,
          nickname: String(msg.nickname || entry.state?.nickname || 'Pembalap H').slice(0, 20),
          line: String(msg.line || '').slice(0, 160),
          anger: Number(msg.anger) || 0,
        },
        clientId
      );
    }
  });

  ws.on('close', () => {
    if (currentRoom && currentId) removeClient(currentRoom, currentId);
  });

  ws.on('error', () => {
    if (currentRoom && currentId) removeClient(currentRoom, currentId);
  });
});

// Bersihke pemain sing disconnect mendadak tanpa frame close
setInterval(() => {
  const now = Date.now();
  for (const [roomName, roomMap] of rooms.entries()) {
    for (const [clientId, entry] of roomMap.entries()) {
      if (now - entry.lastSeen > STALE_MS) {
        entry.ws.terminate();
        removeClient(roomName, clientId);
      }
    }
  }
}, 5000);

server.listen(PORT, () => {
  console.log(`Tembalang Nyisi WS listening on :${PORT}`);
});
