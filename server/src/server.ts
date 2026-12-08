import { createServer } from 'http';
import { Server } from 'socket.io';
import { createClient } from 'redis';
import { createAdapter } from '@socket.io/redis-adapter';
import dotenv from 'dotenv';
dotenv.config();
import { 
  ClientToServerEvents, 
  ServerToClientEvents, 
  InterServerEvents, 
  SocketData,
  DrawingData,
  UserData,
  Point,
  JoinPayload
} from './types/events';
import { cleanName, isPoint, parseJoin, pickColor } from './validate';

const httpServer = createServer((req, res) => {
  if (req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('OK');
  } else {
    res.writeHead(404);
    res.end();
  }
});

const io = new Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>(httpServer, {
  cors: {
    origin: process.env.CORS_ORIGIN || "*",
    methods: ["GET", "POST"]
  }
});

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const pubClient = createClient({ url: REDIS_URL });
const subClient = pubClient.duplicate();
const stateClient = createClient({ url: REDIS_URL });

Promise.all([
  pubClient.connect(),
  subClient.connect(),
  stateClient.connect()
]).then(() => {
  io.adapter(createAdapter(pubClient, subClient));
  console.log('Connected to Redis and initialized adapter');
}).catch(err => {
  console.error('Failed to connect to Redis', err);
});

// Presence: one profile per user in a Redis hash; who is online comes from live sockets.
const usersKey = (roomId: string) => `room:${roomId}:users`;
const PRESENCE_TTL_SECONDS = 24 * 60 * 60;
const boardKey = (roomId: string) => `room:${roomId}:state`;
// A board nobody draws on for this long is deleted by Redis.
const BOARD_TTL_SECONDS = 7 * 24 * 60 * 60;
// Wait before announcing a leave, so a page refresh does not flash the user out of the list.
const LEAVE_GRACE_MS = 3000;
// Refresh lastActive from cursor movement at most this often.
const PRESENCE_REFRESH_MS = 15000;

async function getRoomUsers(roomId: string): Promise<UserData[]> {
  const [sockets, profiles] = await Promise.all([
    io.in(roomId).fetchSockets(),
    stateClient.hGetAll(usersKey(roomId)),
  ]);
  const live = new Set(sockets.map(s => s.data.userId));
  const stale = Object.keys(profiles).filter(id => !live.has(id));
  if (stale.length) await stateClient.hDel(usersKey(roomId), stale);
  return Object.entries(profiles)
    .filter(([id]) => live.has(id))
    .map(([, json]) => JSON.parse(json) as UserData);
}

async function broadcastUsers(roomId: string) {
  try {
    io.to(roomId).emit('users-updated', await getRoomUsers(roomId));
  } catch (err) {
    console.error('Error broadcasting users', err);
  }
}

async function updateProfile(roomId: string, userId: string, update: (user: UserData) => void) {
  try {
    const json = await stateClient.hGet(usersKey(roomId), userId);
    if (!json) return;
    const user = JSON.parse(json) as UserData;
    update(user);
    await stateClient.hSet(usersKey(roomId), userId, JSON.stringify(user));
  } catch (err) {
    console.error('Error updating profile', err);
  }
  await broadcastUsers(roomId);
}

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  socket.on('join-room', async (payload: JoinPayload) => {
    const join = parseJoin(payload);
    if (!join) return;
    const { roomId, userId } = join;
    const prevRoom = socket.data.roomId;
    if (prevRoom && prevRoom !== roomId) {
      socket.leave(prevRoom);
      broadcastUsers(prevRoom);
    }
    socket.data.userId = userId;
    socket.data.roomId = roomId;
    socket.join(roomId);

    try {
      const prevJson = await stateClient.hGet(usersKey(roomId), userId);
      const prev = prevJson ? JSON.parse(prevJson) as UserData : null;
      const others = (await getRoomUsers(roomId)).filter(u => u.id !== userId);
      const user: UserData = {
        id: userId,
        name: join.name ?? prev?.name ?? `User ${Math.floor(Math.random() * 1000)}`,
        color: pickColor(new Set(others.map(u => u.color.toLowerCase())), prev?.color, join.color),
        isDrawing: false,
        lastActive: Date.now(),
      };
      await stateClient.hSet(usersKey(roomId), userId, JSON.stringify(user));
      await stateClient.expire(usersKey(roomId), PRESENCE_TTL_SECONDS);
      socket.emit('client-ready', user);
    } catch (err) {
      console.error('Error joining room', err);
    }
    await broadcastUsers(roomId);

    try {
      // Always send, even empty: a client switching rooms must drop the previous board.
      const stateStr = await stateClient.get(boardKey(roomId));
      socket.emit('room-state', stateStr ? JSON.parse(stateStr) : []);
    } catch (err) {
      console.error('Error fetching state', err);
    }
  });

  socket.on('cursor-move', (position: Point) => {
    const { roomId, userId } = socket.data;
    if (!roomId || !isPoint(position)) return;
    socket.to(roomId).emit('cursor-updated', { userId, position });
    const now = Date.now();
    if (now - (socket.data.lastSeen ?? 0) > PRESENCE_REFRESH_MS) {
      socket.data.lastSeen = now;
      updateProfile(roomId, userId, u => { u.lastActive = now; });
    }
  });

  socket.on('draw', (data: DrawingData) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    socket.to(roomId).emit('drawing', data);
  });

  socket.on('save-path', async (data: DrawingData) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    try {
      const stateStr = await stateClient.get(boardKey(roomId));
      const paths = stateStr ? JSON.parse(stateStr) : [];
      paths.push(data);
      await stateClient.set(boardKey(roomId), JSON.stringify(paths));
      await stateClient.expire(boardKey(roomId), BOARD_TTL_SECONDS);
    } catch (err) {
      console.error('Error saving path', err);
    }
  });

  socket.on('start-drawing', () => {
    const { roomId, userId } = socket.data;
    if (!roomId) return;
    updateProfile(roomId, userId, u => { u.isDrawing = true; u.lastActive = Date.now(); });
  });

  socket.on('stop-drawing', () => {
    const { roomId, userId } = socket.data;
    if (!roomId) return;
    updateProfile(roomId, userId, u => { u.isDrawing = false; u.lastActive = Date.now(); });
  });

  socket.on('set-name', (rawName: string) => {
    const { roomId, userId } = socket.data;
    const name = cleanName(rawName);
    if (!roomId || !name) return;
    updateProfile(roomId, userId, u => { u.name = name; });
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
    const { roomId } = socket.data;
    if (roomId) setTimeout(() => broadcastUsers(roomId), LEAVE_GRACE_MS);
  });
});

const PORT = parseInt(process.env.PORT || '3001', 10);
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`WebSocket server running on port ${PORT}`);
});
