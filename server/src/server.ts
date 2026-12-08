import { createServer } from 'http';
import { Server, Socket } from 'socket.io';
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
import { cleanName, isPoint, parseDrawing, parseJoin, pickColor } from './validate';

const httpServer = createServer((req, res) => {
  if (req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(`OK redis=${stateClient.isReady ? 'up' : 'down'}`);
  } else {
    res.writeHead(404);
    res.end();
  }
});

type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

const io = new Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>(httpServer, {
  cors: {
    origin: process.env.CORS_ORIGIN || "*",
    methods: ["GET", "POST"]
  }
});

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const pubClient = createClient({ url: REDIS_URL });
const subClient = pubClient.duplicate();
// No offline queue: while disconnected, commands fail at once instead of hanging the handler.
const stateClient = createClient({ url: REDIS_URL, disableOfflineQueue: true });
// Without Redis the board still works live; only persistence and cross-instance presence are lost.
const redisUp = () => stateClient.isReady;

// Log Redis errors (an unhandled 'error' event is otherwise silent or fatal), at most once a minute per message.
const lastLogged = new Map<string, number>();
for (const [name, client] of [['pub', pubClient], ['sub', subClient], ['state', stateClient]] as const) {
  client.on('error', (err: Error) => {
    const key = `${name}:${err.message}`;
    if (Date.now() - (lastLogged.get(key) ?? 0) < 60000) return;
    lastLogged.set(key, Date.now());
    console.error(`Redis ${name} client error:`, err.message);
  });
}
// The Redis adapter publishes broadcasts without awaiting them; during an outage those rejections
// must be logged, not crash the process.
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason instanceof Error ? `${reason.name} ${reason.message}` : reason);
});
console.log('Redis target:', REDIS_URL.replace(/\/\/[^@]*@/, '//***@'));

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
// Board = Redis list of path JSON, appended with RPUSH so concurrent saves never overwrite each other.
const boardKey = (roomId: string) => `room:${roomId}:paths`;
// Before the list, a board was one JSON string under this key; migrated on first join.
const legacyBoardKey = (roomId: string) => `room:${roomId}:state`;
// A board nobody draws on for this long is deleted by Redis.
const BOARD_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_PATHS_PER_BOARD = 5000;

async function migrateLegacyBoard(roomId: string, legacy: string) {
  const paths = JSON.parse(legacy) as unknown[];
  if (paths.length) await stateClient.rPush(boardKey(roomId), paths.map(p => JSON.stringify(p)));
  await stateClient.expire(boardKey(roomId), BOARD_TTL_SECONDS);
  await stateClient.del(legacyBoardKey(roomId));
}

async function loadBoard(roomId: string): Promise<DrawingData[]> {
  if (!redisUp()) return [];
  // One round trip: the board plus any legacy board still waiting to be migrated (rare).
  const [legacy, rows] = await stateClient.multi()
    .get(legacyBoardKey(roomId))
    .lRange(boardKey(roomId), 0, -1)
    .exec() as unknown as [string | null, string[]];
  if (legacy) {
    await migrateLegacyBoard(roomId, legacy);
    return loadBoard(roomId);
  }
  return rows.map(row => JSON.parse(row) as DrawingData);
}
// Wait before announcing a leave, so a page refresh does not flash the user out of the list.
const LEAVE_GRACE_MS = 3000;
// Refresh lastActive from cursor movement at most this often.
const PRESENCE_REFRESH_MS = 15000;

// With Redis down the adapter cannot reach other instances (requests time out), so ask only this one.
const roomSockets = (roomId: string) =>
  redisUp() ? io.in(roomId).fetchSockets() : io.in(roomId).local.fetchSockets();

async function getRoomUsers(roomId: string): Promise<UserData[]> {
  const [sockets, profiles] = await Promise.all([
    roomSockets(roomId),
    redisUp() ? stateClient.hGetAll(usersKey(roomId)) : null,
  ]);
  if (!profiles) {
    const byUser = new Map<string, UserData>();
    sockets.forEach(s => { if (s.data.profile) byUser.set(s.data.userId, s.data.profile); });
    return [...byUser.values()];
  }
  const live = new Set(sockets.map(s => s.data.userId));
  const stale = Object.keys(profiles).filter(id => !live.has(id));
  // Pruning is housekeeping; nobody waits on it.
  if (stale.length) stateClient.hDel(usersKey(roomId), stale).catch(err => console.error('Error pruning users', err));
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

// shortcut: writes this socket's copy of the profile, so a second tab of the same user can
// overwrite a rename made in the first until it rejoins; per-field HSET if that ever matters.
async function updateProfile(socket: AppSocket, update: (user: UserData) => void) {
  const { roomId, userId, profile } = socket.data;
  if (!profile) return;
  update(profile);
  if (redisUp()) {
    // Not awaited: commands on one connection run in order, so the read in broadcastUsers sees it.
    stateClient.hSet(usersKey(roomId), userId, JSON.stringify(profile))
      .catch(err => console.error('Error updating profile', err));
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

    // Start the board read now so it overlaps the presence work below.
    const board = loadBoard(roomId).catch(err => {
      console.error('Error fetching state', err);
      return null;
    });

    try {
      // This socket is already in the room, so the user's previous profile (if any) is in the list.
      const users = await getRoomUsers(roomId);
      const prev = users.find(u => u.id === userId);
      const others = users.filter(u => u.id !== userId);
      const user: UserData = {
        id: userId,
        name: join.name ?? prev?.name ?? `User ${Math.floor(Math.random() * 1000)}`,
        color: pickColor(new Set(others.map(u => u.color.toLowerCase())), prev?.color, join.color),
        isDrawing: false,
        lastActive: Date.now(),
      };
      socket.data.profile = user;
      socket.emit('client-ready', user);
      io.to(roomId).emit('users-updated', [...others, user]);
      if (redisUp()) {
        stateClient.multi()
          .hSet(usersKey(roomId), userId, JSON.stringify(user))
          .expire(usersKey(roomId), PRESENCE_TTL_SECONDS)
          .exec()
          .catch(err => console.error('Error saving profile', err));
      }
    } catch (err) {
      console.error('Error joining room', err);
    }

    // Always send, even empty: a client switching rooms must drop the previous board.
    const paths = await board;
    if (paths) socket.emit('room-state', paths);
  });

  socket.on('cursor-move', (position: Point) => {
    const { roomId, userId } = socket.data;
    if (!roomId || !isPoint(position)) return;
    socket.to(roomId).emit('cursor-updated', { userId, position });
    const now = Date.now();
    if (now - (socket.data.lastSeen ?? 0) > PRESENCE_REFRESH_MS) {
      socket.data.lastSeen = now;
      updateProfile(socket, u => { u.lastActive = now; });
    }
  });

  socket.on('draw', (raw: DrawingData) => {
    const { roomId, userId } = socket.data;
    const data = roomId ? parseDrawing(raw, userId) : null;
    if (!roomId || !data) return;
    socket.to(roomId).emit('drawing', data);
  });

  socket.on('save-path', async (raw: DrawingData) => {
    const { roomId, userId } = socket.data;
    const data = roomId ? parseDrawing(raw, userId) : null;
    if (!roomId || !data) return;
    delete data.point;
    // Peers first (full path: covers missed deltas, redo, and carries the author); persistence after.
    socket.to(roomId).emit('drawing', data);
    if (!redisUp()) return;
    try {
      const row = JSON.stringify(data);
      const [length] = await stateClient.multi()
        .rPush(boardKey(roomId), row)
        .expire(boardKey(roomId), BOARD_TTL_SECONDS)
        .exec() as unknown as [number, number];
      // Over the cap: take this stroke back off the board and out of everyone's view.
      if (length > MAX_PATHS_PER_BOARD) {
        await stateClient.lRem(boardKey(roomId), -1, row);
        io.to(roomId).emit('path-removed', data.id);
      }
    } catch (err) {
      console.error('Error saving path', err);
    }
  });

  socket.on('remove-path', async (pathId: string) => {
    const { roomId, userId } = socket.data;
    if (!roomId || typeof pathId !== 'string') return;
    // shortcut: without Redis the author can't be checked, so the removal is relayed as-is;
    // acceptable while nothing persists, fix REDIS_URL to get author-only removal back.
    if (!redisUp()) {
      socket.to(roomId).emit('path-removed', pathId);
      return;
    }
    try {
      const rows = await stateClient.lRange(boardKey(roomId), 0, -1);
      // Only the author may remove a path (undo is per user).
      const row = rows.find(r => {
        const p = JSON.parse(r) as DrawingData;
        return p.id === pathId && p.userId === userId;
      });
      if (!row) return;
      await stateClient.lRem(boardKey(roomId), 1, row);
      socket.to(roomId).emit('path-removed', pathId);
    } catch (err) {
      console.error('Error removing path', err);
    }
  });

  socket.on('clear-board', async () => {
    const { roomId } = socket.data;
    if (!roomId) return;
    socket.to(roomId).emit('board-cleared');
    if (!redisUp()) return;
    try {
      await stateClient.del([boardKey(roomId), legacyBoardKey(roomId)]);
    } catch (err) {
      console.error('Error clearing board', err);
    }
  });

  socket.on('start-drawing', () => {
    if (!socket.data.roomId) return;
    updateProfile(socket, u => { u.isDrawing = true; u.lastActive = Date.now(); });
  });

  socket.on('stop-drawing', () => {
    if (!socket.data.roomId) return;
    updateProfile(socket, u => { u.isDrawing = false; u.lastActive = Date.now(); });
  });

  socket.on('set-name', (rawName: string) => {
    const name = cleanName(rawName);
    if (!socket.data.roomId || !name) return;
    updateProfile(socket, u => { u.name = name; });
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
