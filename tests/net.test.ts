import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Race } from '../src/game/race';
import { DEFAULT_CONFIG, type RaceConfig } from '../src/game/config';
import { NET_VERSION, appliedHash } from '../src/net/protocol';
import { Track } from '../src/tracks/track';
import { circuitById } from '../src/tracks/circuits';
import { DT, IDLE, autoPlayer } from './raceHarness';

const cfg = (over: Partial<RaceConfig> = {}): RaceConfig => ({ ...DEFAULT_CONFIG, circuit: 'prototype', laps: 2, bots: 0, ...over });
const pair = (over: Partial<RaceConfig> = {}) => {
  const track = new Track(circuitById('prototype'));
  const names = ['Ann', 'Bob'];
  const a = new Race(track, cfg(over), { localIndex: 0, names });
  const b = new Race(track, cfg(over), { localIndex: 1, names });
  a.waiting = b.waiting = false;
  return { a, b };
};
/** Step both clients; every 4th step (30 Hz) each sends its state to the other, with an optional one-way delay in steps. */
function run(a: Race, b: Race, seconds: number, da = autoPlayer(a), db = autoPlayer(b), stop?: () => boolean) {
  const qa: any[] = [];
  const qb: any[] = [];
  const delay = 3;
  for (let i = 0; i < seconds * 120 && !(stop?.() ?? false); i++) {
    a.step(DT, da(DT));
    b.step(DT, db(DT));
    if (i % 4 === 0) {
      qa.push({ at: i + delay, m: a.netState() });
      qb.push({ at: i + delay, m: b.netState() });
    }
    while (qa.length && qa[0].at <= i) b.applyNetState(0, qa.shift().m);
    while (qb.length && qb[0].at <= i) a.applyNetState(1, qb.shift().m);
  }
}

test('NET_VERSION in the client matches the server', () => {
  const src = readFileSync(new URL('../scripts/rooms.mjs', import.meta.url), 'utf8');
  assert.equal(Number(/NET_VERSION = (\d+)/.exec(src)![1]), NET_VERSION);
});

test('multiplayer race: local car is the player, others are remote puppets, grid slot = player index, no bots', () => {
  const { a, b } = pair();
  assert.deepEqual(a.racers.map((r) => [r.name, r.isPlayer, r.remote]), [['Ann', true, false], ['Bob', false, true]]);
  assert.deepEqual(b.racers.map((r) => [r.name, r.isPlayer, r.remote]), [['Ann', false, true], ['Bob', true, false]]);
  assert.ok(a.racers.every((r) => !r.bot));
});

test('the race is frozen until "ready" (waiting) so the countdown starts together', () => {
  const track = new Track(circuitById('prototype'));
  const r = new Race(track, cfg(), { localIndex: 0, names: ['A', 'B'] });
  assert.equal(r.waiting, true);
  const c0 = r.countdown;
  for (let i = 0; i < 240; i++) r.step(DT, IDLE);
  assert.equal(r.countdown, c0);
  r.waiting = false;
  for (let i = 0; i < 240; i++) r.step(DT, IDLE);
  assert.ok(r.countdown < c0);
});

test('a puppet follows the remote car closely (3-step network delay) and progress fields are copied', () => {
  const { a, b } = pair();
  let worst = 0;
  const da = autoPlayer(a);
  const db = autoPlayer(b);
  let t = 0;
  while (t < 30) {
    run(a, b, 1, da, db);
    t += 1;
    if (t > 8) {
      const real = b.player.vehicle;
      const pup = a.racers[1].vehicle;
      worst = Math.max(worst, Math.hypot(real.x - pup.x, real.y - pup.y));
    }
  }
  assert.ok(worst < 3, `puppet within 3 m of the real car, worst ${worst.toFixed(2)} m`);
  assert.ok(Math.abs(a.racers[1].dist - b.player.dist) < 30, 'progress is shared');
});

test('both clients agree who finished first, and the race completes for both', () => {
  const { a, b } = pair({ laps: 2 });
  run(a, b, 200, autoPlayer(a), autoPlayer(b), () => a.racers.every((r) => r.finished) && b.racers.every((r) => r.finished));
  assert.ok(a.racers.every((r) => r.finished), 'A sees both finished');
  assert.ok(b.racers.every((r) => r.finished), 'B sees both finished');
  assert.deepEqual(a.standings().map((r) => r.name), b.standings().map((r) => r.name), 'same finishing order on both machines');
  assert.ok(a.allDone && b.allDone);
});

test('contact with a puppet damages and pushes only the local car; the puppet is restored', () => {
  const track = new Track(circuitById('prototype'));
  const a = new Race(track, cfg(), { localIndex: 0, names: ['A', 'B'] });
  a.waiting = false;
  a.state = 'racing';
  const me = a.player.vehicle;
  const other = a.racers[1];
  // Remote car 1 m ahead of the local car's nose, driving at the same heading but slower, so we run into it.
  me.reset(me.x, me.y, me.heading, 40);
  const state = { ...a.netState(), x: me.x + Math.cos(me.heading) * 4.9, y: me.y + Math.sin(me.heading) * 4.9, vx: 10, vy: 0, d: 0 };
  a.applyNetState(1, state);
  a.player.dist = 0;
  const px = other.vehicle.x;
  const py = other.vehicle.y;
  const before = me.damage.body;
  let impacted = 0;
  a.events.onImpact = () => impacted++;
  for (let i = 0; i < 6; i++) a.step(DT, IDLE);
  assert.ok(impacted > 0, 'contact detected');
  assert.ok(me.damage.body > before, 'local car damaged');
  assert.equal(other.vehicle.damage.body, 0, 'puppet damage is owned by the remote client');
  assert.ok(Math.hypot(other.vehicle.x - px, other.vehicle.y - py) < 1.5, 'puppet was not pushed by our solver');
});

test('ghost mod disables contact with puppets too', () => {
  const track = new Track(circuitById('prototype'));
  const a = new Race(track, cfg({ mods: ['ghost'] }), { localIndex: 0, names: ['A', 'B'] });
  a.waiting = false;
  a.state = 'racing';
  const me = a.player.vehicle;
  me.reset(me.x, me.y, me.heading, 40);
  a.applyNetState(1, { ...a.netState(), x: me.x + Math.cos(me.heading) * 3, y: me.y + Math.sin(me.heading) * 3, vx: 5, vy: 0 });
  let impacted = 0;
  a.events.onImpact = () => impacted++;
  for (let i = 0; i < 6; i++) a.step(DT, IDLE);
  assert.equal(impacted, 0);
});

test('peerLeft retires an unfinished remote car so the race can end; finished cars stay finished', () => {
  const { a } = pair();
  a.applyNetState(1, { ...a.netState(), x: a.racers[1].vehicle.x, y: a.racers[1].vehicle.y });
  a.peerLeft(1);
  assert.equal(a.racers[1].retired, true);
  a.player.finished = true;
  assert.ok(a.allDone);
  const { a: a2 } = pair();
  a2.applyNetState(1, { ...a2.netState(), fin: 61.2 });
  a2.peerLeft(1);
  assert.equal(a2.racers[1].retired, false);
  assert.equal(a2.racers[1].finished, true);
});

test('malformed network state is ignored', () => {
  const { a } = pair();
  const r = a.racers[1];
  a.applyNetState(1, { ...a.netState(), x: NaN });
  assert.equal(r.puppet, null);
  a.applyNetState(0, a.netState()); // own index
  a.applyNetState(7, a.netState()); // unknown
});

test('appliedHash differs when any applied mod differs, and ignores mod order', () => {
  const base = { grip: 1, power: 1, downforce: 1, wear: 1, damage: 1, collisions: true, nitro: false };
  const h = (c: RaceConfig, o = {}) => appliedHash(c, { ...base, ...o });
  assert.equal(h(cfg({ mods: ['turbo', 'wet'] })), h(cfg({ mods: ['wet', 'turbo'] })));
  assert.notEqual(h(cfg({ mods: ['turbo'] })), h(cfg({ mods: [] })));
  assert.notEqual(h(cfg()), h(cfg(), { power: 1.35 }));
  assert.equal(h(cfg({ mode: 'crazy' })), h(cfg({ mode: 'realistic', mods: ['turbo', 'downforce', 'nitro', 'gripPlus'] })));
});

test('every client applies the same mods: car scales match for the same config', () => {
  const { a, b } = pair({ mods: ['turbo', 'fastWear', 'fragile'] });
  const va = a.player.vehicle;
  const vb = b.player.vehicle;
  assert.deepEqual([va.gripScale, va.powerScale, va.downforceScale, va.wearScale], [vb.gripScale, vb.powerScale, vb.downforceScale, vb.wearScale]);
  assert.equal(a.rules.damageScale, b.rules.damageScale);
});

test('multiplayer bots: the host simulates them, the guest sees them as puppets, and both agree on the result', () => {
  const track = new Track(circuitById('prototype'));
  const names = ['Ann', 'Bob'];
  const mk = (i: number) => new Race(track, cfg({ bots: 2, laps: 2 }), { localIndex: i, names, bots: 2, isHost: i === 0, hostIndex: 0 });
  const a = mk(0);
  const b = mk(1);
  a.waiting = b.waiting = false;
  assert.deepEqual(a.racers.map((r) => [r.remote, !!r.bot]), [[false, false], [true, false], [false, true], [false, true]]);
  assert.deepEqual(b.racers.map((r) => [r.remote, !!r.bot]), [[true, false], [false, false], [true, false], [true, false]]);
  assert.equal(a.racers[2].name, b.racers[2].name);
  const da = autoPlayer(a);
  const db = autoPlayer(b);
  for (let i = 0; i < 400 * 120 && !(a.allDone && b.allDone); i++) {
    a.step(DT, da(DT));
    b.step(DT, db(DT));
    if (i % 4 === 0) {
      b.applyNetState(0, a.netState());
      a.applyNetState(1, b.netState());
      for (const r of a.racers) if (!r.remote && !r.isPlayer) b.applyNetState(r.id, a.netStateOf(r));
    }
  }
  assert.ok(a.allDone && b.allDone, 'everybody finished on both machines');
  assert.deepEqual(a.standings().map((r) => r.name), b.standings().map((r) => r.name));
  // losing the host stops the bots on the guest
  const c = mk(1);
  c.waiting = false;
  for (const r of c.racers) if (r.remote) c.applyNetState(r.id, { ...c.netState(), x: r.vehicle.x, y: r.vehicle.y });
  c.peerLeft(0);
  assert.ok(c.racers.filter((r) => r.gridIndex >= 2).every((r) => r.retired));
});
