// Protocol smoke test against a running server + Redis: `npm run smoke` (SOCKET_URL overrides the target).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { io } from 'socket.io-client';

const URL = process.env.SOCKET_URL || 'http://localhost:3001';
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

  console.log('all smoke checks passed');
} catch (err) {
  console.error('FAIL:', err.message);
  process.exitCode = 1;
} finally {
  sockets.forEach((s) => s.disconnect());
}
