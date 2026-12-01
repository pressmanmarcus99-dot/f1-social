import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
// @ts-expect-error plain JS module
import { Rooms, sanitizeConfig, NET_VERSION, MAX_PLAYERS } from '../scripts/rooms.mjs';
// @ts-expect-error plain JS module
import { attachRelay } from '../scripts/relay.mjs';

type Msg = Record<string, any>;
function harness() {
  const out = new Map<number, Msg[]>();
  const rooms = new Rooms((id: number, m: Msg) => {
    if (!out.has(id)) out.set(id, []);
    out.get(id)!.push(m);
  });
  const last = (id: number, type: string) => [...(out.get(id) ?? [])].reverse().find((m) => m.type === type);
  const all = (id: number, type: string) => (out.get(id) ?? []).filter((m) => m.type === type);
  return { rooms, out, last, all };
}
const V = NET_VERSION;

test('create makes a 5-character room code and the creator is host', () => {
  const h = harness();
  h.rooms.message(1, { type: 'create', name: 'Ann', version: V });
  const r = h.last(1, 'room')!;
  assert.match(r.code, /^[A-HJ-NP-Z2-9]{5}$/);
  assert.equal(r.you, 0);
  assert.equal(r.host, 0);
});

test('join by code (case-insensitive), names are made unique, version mismatch and bad codes are rejected', () => {
  const h = harness();
  h.rooms.message(1, { type: 'create', name: 'Ann', version: V });
  const code = h.last(1, 'room')!.code;
  h.rooms.message(2, { type: 'join', code: code.toLowerCase(), name: 'Ann', version: V });
  const r = h.last(2, 'room')!;
  assert.equal(r.you, 1);
  assert.deepEqual(r.players.map((p: Msg) => p.name), ['Ann', 'Ann 2']);
  assert.equal(h.last(1, 'room')!.players.length, 2, 'host is told about the new player');
  h.rooms.message(3, { type: 'join', code: 'ZZZZZ', name: 'x', version: V });
  assert.match(h.last(3, 'error')!.message, /No room/);
  h.rooms.message(4, { type: 'join', code, name: 'x', version: V + 1 });
  assert.match(h.last(4, 'error')!.message, /Version/);
});

test('rooms are limited to MAX_PLAYERS', () => {
  const h = harness();
  h.rooms.message(1, { type: 'create', name: 'a', version: V });
  const code = h.last(1, 'room')!.code;
  for (let i = 2; i <= MAX_PLAYERS; i++) h.rooms.message(i, { type: 'join', code, name: 'p' + i, version: V });
  h.rooms.message(99, { type: 'join', code, name: 'late', version: V });
  assert.match(h.last(99, 'error')!.message, /full/);
});

test('only the host changes settings, and everybody receives the same sanitised config', () => {
  const h = harness();
  h.rooms.message(1, { type: 'create', name: 'a', version: V });
  const code = h.last(1, 'room')!.code;
  h.rooms.message(2, { type: 'join', code, name: 'b', version: V });
  h.rooms.message(2, { type: 'config', config: { mods: ['turbo'] } });
  assert.match(h.last(2, 'error')!.message, /host/);
  h.rooms.message(1, { type: 'config', config: { mode: 'crazy', laps: 5, circuit: 'speedbowl', mods: ['wet', 'turbo', 'wet', 'bad mod!'], bots: 7, rounds: 4 } });
  assert.equal(h.last(1, 'room')!.config.rounds, 4);
  h.rooms.message(1, { type: 'config', config: { rounds: 1 } });
  assert.equal(h.last(1, 'room')!.config.rounds, 0, 'a one-race championship is not valid');
  h.rooms.message(1, { type: 'config', config: { rounds: 4 } });
  const a = h.last(1, 'room')!.config;
  const b = h.last(2, 'room')!.config;
  assert.deepEqual(a, b);
  assert.equal(a.mode, 'crazy');
  assert.equal(a.laps, 5);
  assert.deepEqual(a.mods, ['turbo', 'wet']);
  assert.equal(a.bots, 0);
  assert.equal(a.rounds, 4);
});

test('sanitizeConfig rejects out-of-range and malformed values', () => {
  const c = sanitizeConfig({ mode: 'x', laps: 999, circuit: '../etc', difficulty: 'nope', mods: 'turbo' });
  assert.equal(c.mode, 'realistic');
  assert.equal(c.laps, 3);
  assert.equal(c.circuit, 'prototype');
  assert.equal(c.difficulty, 'medium');
  assert.deepEqual(c.mods, []);
});

test('start is host-only, sends the same config to all, and a matching "applied" hash gives ready', () => {
  const h = harness();
  h.rooms.message(1, { type: 'create', name: 'a', version: V });
  const code = h.last(1, 'room')!.code;
  h.rooms.message(2, { type: 'join', code, name: 'b', version: V });
  h.rooms.message(2, { type: 'start' });
  assert.match(h.last(2, 'error')!.message, /host/);
  h.rooms.message(1, { type: 'config', config: { mods: ['nitro'] } });
  h.rooms.message(1, { type: 'start' });
  assert.deepEqual(h.last(1, 'start')!.config, h.last(2, 'start')!.config);
  h.rooms.message(1, { type: 'applied', hash: 'H' });
  assert.equal(h.all(1, 'ready').length, 0, 'waits for everybody');
  h.rooms.message(2, { type: 'applied', hash: 'H' });
  assert.equal(h.all(1, 'ready').length, 1);
  assert.equal(h.all(2, 'ready').length, 1);
  // join during a race is refused
  h.rooms.message(3, { type: 'join', code, name: 'c', version: V });
  assert.match(h.last(3, 'error')!.message, /progress/);
});

test('different applied hashes abort the race so mods can never diverge', () => {
  const h = harness();
  h.rooms.message(1, { type: 'create', name: 'a', version: V });
  const code = h.last(1, 'room')!.code;
  h.rooms.message(2, { type: 'join', code, name: 'b', version: V });
  h.rooms.message(1, { type: 'start' });
  h.rooms.message(1, { type: 'applied', hash: 'A' });
  h.rooms.message(2, { type: 'applied', hash: 'B' });
  assert.equal(h.all(1, 'abort').length, 1);
  assert.equal(h.all(2, 'abort').length, 1);
  assert.equal(h.all(1, 'ready').length, 0);
  assert.equal(h.last(1, 'room')!.running, false);
});

test('state is relayed to the other players only, tagged with the sender index, and only while running', () => {
  const h = harness();
  h.rooms.message(1, { type: 'create', name: 'a', version: V });
  const code = h.last(1, 'room')!.code;
  h.rooms.message(2, { type: 'join', code, name: 'b', version: V });
  h.rooms.message(1, { type: 'state', x: 1 });
  assert.equal(h.all(2, 'state').length, 0, 'ignored in the lobby');
  h.rooms.message(1, { type: 'start' });
  h.rooms.message(1, { type: 'state', x: 5, y: 6, from: 99 });
  const s = h.last(2, 'state')!;
  assert.equal(s.from, 0, 'sender index cannot be spoofed');
  assert.equal(s.x, 5);
  assert.equal(h.all(1, 'state').length, 0, 'not echoed back');
});

test('host hands over when the host leaves; empty rooms are deleted; peerLeft is sent', () => {
  const h = harness();
  h.rooms.message(1, { type: 'create', name: 'a', version: V });
  const code = h.last(1, 'room')!.code;
  h.rooms.message(2, { type: 'join', code, name: 'b', version: V });
  h.rooms.disconnect(1);
  assert.equal(h.last(2, 'peerLeft')!.index, 0);
  assert.equal(h.last(2, 'room')!.host, 1);
  h.rooms.disconnect(2);
  assert.equal(h.rooms.rooms.size, 0);
});

test('lobby messages from everybody end the running state so a new race can start', () => {
  const h = harness();
  h.rooms.message(1, { type: 'create', name: 'a', version: V });
  const code = h.last(1, 'room')!.code;
  h.rooms.message(2, { type: 'join', code, name: 'b', version: V });
  h.rooms.message(1, { type: 'start' });
  h.rooms.message(1, { type: 'lobby' });
  assert.equal(h.last(1, 'room')!.running, true);
  h.rooms.message(2, { type: 'lobby' });
  assert.equal(h.last(1, 'room')!.running, false);
});

test('leaving a race early (lobby message) tells the others to stop waiting for that car', () => {
  const h = harness();
  h.rooms.message(1, { type: 'create', name: 'a', version: V });
  const code = h.last(1, 'room')!.code;
  h.rooms.message(2, { type: 'join', code, name: 'b', version: V });
  h.rooms.message(1, { type: 'start' });
  h.rooms.message(2, { type: 'lobby' });
  assert.equal(h.last(1, 'peerLeft')!.index, 1);
  assert.equal(h.all(2, 'peerLeft').length, 0);
  // going back to the lobby twice does not repeat the notice
  h.rooms.message(2, { type: 'lobby' });
  assert.equal(h.all(1, 'peerLeft').length, 1);
});

test('real WebSocket relay: two clients create/join, share config, start, and exchange state', async () => {
  const server = createServer();
  const relay = attachRelay(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as any).port;
  const open = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const inbox: Msg[] = [];
    const waiters: Array<{ type: string; resolve: (m: Msg) => void }> = [];
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      const i = waiters.findIndex((w) => w.type === m.type);
      if (i >= 0) waiters.splice(i, 1)[0].resolve(m);
      else inbox.push(m);
    };
    await new Promise<void>((res, rej) => {
      ws.onopen = () => res();
      ws.onerror = () => rej(new Error('ws error'));
    });
    const next = (type: string) =>
      new Promise<Msg>((resolve, reject) => {
        const j = inbox.findIndex((m) => m.type === type);
        if (j >= 0) return resolve(inbox.splice(j, 1)[0]);
        waiters.push({ type, resolve });
        setTimeout(() => reject(new Error('timeout waiting for ' + type)), 3000);
      });
    return { ws, next, send: (m: Msg) => ws.send(JSON.stringify(m)) };
  };
  try {
    const a = await open();
    const b = await open();
    a.send({ type: 'create', name: 'Ann', version: V });
    const room = await a.next('room');
    b.send({ type: 'join', code: room.code, name: 'Bob', version: V });
    const bRoom = await b.next('room');
    assert.equal(bRoom.you, 1);
    a.send({ type: 'config', config: { mods: ['turbo', 'wet'], laps: 2 } });
    const cfgB = (await b.next('room')).config; // join broadcast is consumed first? drain until config appears
    let cfg = cfgB;
    while (cfg.laps !== 2) cfg = (await b.next('room')).config;
    assert.deepEqual(cfg.mods, ['turbo', 'wet']);
    a.send({ type: 'start' });
    const sa = await a.next('start');
    const sb = await b.next('start');
    assert.deepEqual(sa.config, sb.config);
    a.send({ type: 'applied', hash: 'x' });
    b.send({ type: 'applied', hash: 'x' });
    await a.next('ready');
    await b.next('ready');
    a.send({ type: 'state', x: 12.5, y: 3, h: 0.1 });
    const st = await b.next('state');
    assert.equal(st.from, 0);
    assert.equal(st.x, 12.5);
    a.ws.close();
    const left = await b.next('peerLeft');
    assert.equal(left.index, 0);
    b.ws.close();
  } finally {
    relay.close();
    server.close();
  }
});

test('championship: host starts each session in turn (even while one is open), joins are refused, anyone can end it', () => {
  const h = harness();
  h.rooms.message(1, { type: 'create', name: 'a', version: V });
  const code = h.last(1, 'room')!.code;
  h.rooms.message(2, { type: 'join', code, name: 'b', version: V });
  h.rooms.message(1, { type: 'config', config: { rounds: 3, laps: 2, circuit: 'prototype' } });
  h.rooms.message(1, { type: 'start', session: { circuit: 'prototype', laps: 0 } });
  assert.equal(h.last(2, 'start')!.config.laps, 0, 'first session is a practice');
  assert.equal(h.last(2, 'start')!.config.rounds, 3);
  h.rooms.message(2, { type: 'start' });
  assert.match(h.last(2, 'error')!.message, /host/);
  h.rooms.message(1, { type: 'start', session: { circuit: 'prototype', laps: 2 } });
  assert.equal(h.all(2, 'start').length, 2, 'a second start is accepted while the first is still running');
  assert.equal(h.last(2, 'start')!.config.laps, 2);
  h.rooms.message(1, { type: 'start', session: { circuit: '../x', laps: 99 } });
  assert.equal(h.last(2, 'start')!.config.circuit, 'prototype', 'invalid session fields are ignored');
  h.rooms.message(3, { type: 'join', code, name: 'c', version: V });
  assert.match(h.last(3, 'error')!.message, /championship/);
  h.rooms.message(2, { type: 'lobby', end: true });
  assert.equal(h.all(1, 'seriesEnd').length, 1);
  assert.equal(h.last(1, 'room')!.running, false);
  h.rooms.message(3, { type: 'join', code, name: 'c', version: V });
  assert.equal(h.last(3, 'room')!.you, 2, 'room is joinable again');
});
