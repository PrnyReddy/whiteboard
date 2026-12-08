// Protocol smoke test against a running server + Redis: `npm run smoke` (SOCKET_URL overrides the target).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { io } from 'socket.io-client';
import { createClient } from 'redis';

const URL = process.env.SOCKET_URL || 'http://localhost:3001';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const room = `smoke-${Date.now().toString(36)}`;
const sockets = [];

function connect() {
  const s = io(URL, { transports: ['websocket'], forceNew: true });
  sockets.push(s);
  return s;
}

function next(socket, event, predicate = () => true, ms = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), ms);
    const handler = (data) => {
      if (!predicate(data)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    };
    socket.on(event, handler);
  });
}

async function join(socket, payload) {
  const ready = next(socket, 'client-ready');
  socket.emit('join-room', { roomId: room, ...payload });
  return ready;
}

const check = async (name, fn) => {
  await fn();
  console.log(`ok - ${name}`);
};

try {
  const alice = { userId: randomUUID(), name: 'Alice' };
  const bob = { userId: randomUUID(), name: 'Bob' };
  const a = connect();
  const b = connect();

  let aliceUser;
  await check('join returns the profile under the persistent userId', async () => {
    aliceUser = await join(a, alice);
    assert.equal(aliceUser.id, alice.userId);
    assert.equal(aliceUser.name, 'Alice');
  });

  await check('second user gets a different color and both see two users', async () => {
    const seen = next(a, 'users-updated', (u) => u.length === 2);
    const bobUser = await join(b, { ...bob, color: aliceUser.color });
    assert.notEqual(bobUser.color.toLowerCase(), aliceUser.color.toLowerCase());
    const users = await seen;
    assert.deepEqual(users.map((u) => u.name).sort(), ['Alice', 'Bob']);
  });

  await check('invalid join payloads are ignored', async () => {
    const c = connect();
    c.emit('join-room', { roomId: room, userId: 'not-a-uuid' });
    c.emit('join-room', { roomId: '../etc', userId: randomUUID() });
    await assert.rejects(next(c, 'client-ready', () => true, 800));
  });

  await check('rename is trimmed, capped and broadcast', async () => {
    const seen = next(a, 'users-updated', (u) => u.some((x) => x.id === bob.userId && x.name !== 'Bob'));
    b.emit('set-name', `   ${'B'.repeat(50)}   `);
    const bobNow = (await seen).find((x) => x.id === bob.userId);
    assert.equal(bobNow.name, 'B'.repeat(32));
  });

  await check('cursor events carry the userId, not the socket id', async () => {
    const seen = next(a, 'cursor-updated');
    b.emit('cursor-move', { x: 10, y: 20 });
    assert.deepEqual(await seen, { userId: bob.userId, position: { x: 10, y: 20 } });
  });

  await check('reconnect with the same userId keeps name and color', async () => {
    const bobBefore = await join(b, { userId: bob.userId });
    b.disconnect();
    const b2 = connect();
    const back = await join(b2, { userId: bob.userId });
    assert.equal(back.color, bobBefore.color);
    assert.equal(back.name, 'B'.repeat(32));
  });

  await check('a user who leaves drops out of the list after the grace period', async () => {
    const seen = next(a, 'users-updated', (u) => u.length === 1, 6000);
    sockets.filter((s) => s !== a).forEach((s) => s.disconnect());
    const users = await seen;
    assert.equal(users[0].id, alice.userId);
  });

  await check('switching rooms leaves the old room and sends the new (empty) board', async () => {
    const a2 = connect();
    await join(a2, { userId: randomUUID(), name: 'Mover' });
    const leftOld = next(a, 'users-updated', (u) => !u.some((x) => x.name === 'Mover'));
    const board = next(a2, 'room-state');
    a2.emit('join-room', { roomId: `${room}-other`, userId: randomUUID() });
    assert.deepEqual(await board, []);
    await leftOld;
    const drawnInOld = next(a2, 'drawing', () => true, 800);
    a.emit('draw', { id: 'x', points: [], color: '#000000', size: 2, tool: 'pen' });
    await assert.rejects(drawnInOld);
  });

  // --- board sync ---
  const board = `${room}-board`;
  const stroke = (id, extra = {}) => ({ id, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], color: '#1971c2', size: 4, tool: 'pen', ...extra });
  const boardState = async (roomId) => {
    const s = connect();
    const state = next(s, 'room-state');
    s.emit('join-room', { roomId, userId: randomUUID() });
    const paths = await state;
    s.disconnect();
    return paths;
  };
  const p1 = { userId: randomUUID() };
  const p2 = { userId: randomUUID() };
  const s1 = connect();
  const s2 = connect();
  await join(s1, { ...p1, roomId: board });
  await join(s2, { ...p2, roomId: board });

  await check('concurrent saves from two users all persist', async () => {
    for (let i = 0; i < 25; i++) {
      s1.emit('save-path', stroke(`a-${i}`));
      s2.emit('save-path', stroke(`b-${i}`));
    }
    await new Promise((r) => setTimeout(r, 500));
    assert.equal((await boardState(board)).length, 50);
  });

  await check('server stamps the author and ignores a forged userId', async () => {
    s1.emit('save-path', stroke('forged', { userId: p2.userId }));
    await new Promise((r) => setTimeout(r, 200));
    const saved = (await boardState(board)).find((p) => p.id === 'forged');
    assert.equal(saved.userId, p1.userId);
  });

  await check('malformed strokes are rejected', async () => {
    const bad = [
      stroke('bad-tool', { tool: 'laser' }),
      stroke('bad-size', { size: 999 }),
      stroke('bad-color', { color: 'red' }),
      stroke('bad-points', { points: Array.from({ length: 10001 }, () => ({ x: 0, y: 0 })) }),
      stroke('bad id!'),
    ];
    bad.forEach((b) => s1.emit('save-path', b));
    await new Promise((r) => setTimeout(r, 300));
    const ids = (await boardState(board)).map((p) => p.id);
    assert.ok(!ids.some((id) => id.startsWith('bad')), `stored: ${ids.filter((id) => id.startsWith('bad'))}`);
  });

  await check("a user cannot remove someone else's stroke", async () => {
    s2.emit('remove-path', 'a-0');
    await new Promise((r) => setTimeout(r, 200));
    assert.ok((await boardState(board)).some((p) => p.id === 'a-0'));
  });

  await check('the author can remove their stroke and others are told', async () => {
    const told = next(s2, 'path-removed');
    s1.emit('remove-path', 'a-0');
    assert.equal(await told, 'a-0');
    assert.ok(!(await boardState(board)).some((p) => p.id === 'a-0'));
  });

  await check('clear-board empties the board for everyone', async () => {
    const told = next(s2, 'board-cleared');
    s1.emit('clear-board');
    await told;
    assert.deepEqual(await boardState(board), []);
  });

  await check('a legacy single-string board is migrated to the list on join', async () => {
    const legacyRoom = `${room}-legacy`;
    const redis = createClient({ url: REDIS_URL });
    await redis.connect();
    await redis.set(`room:${legacyRoom}:state`, JSON.stringify([stroke('old-1'), stroke('old-2')]));
    const paths = await boardState(legacyRoom);
    assert.deepEqual(paths.map((p) => p.id), ['old-1', 'old-2']);
    assert.equal(await redis.exists(`room:${legacyRoom}:state`), 0);
    await redis.del(`room:${legacyRoom}:paths`);
    await redis.quit();
  });

  console.log('all smoke checks passed');
} catch (err) {
  console.error('FAIL:', err.message);
  process.exitCode = 1;
} finally {
  sockets.forEach((s) => s.disconnect());
}
