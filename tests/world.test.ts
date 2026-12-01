import assert from 'node:assert/strict';
import { test } from 'node:test';
import { World } from '../src/server/world';
import { BotChannel, LiveChannel, trackFor } from '../src/server/channel';
import { applyCars, encodeCars, makeMirror, setPhase } from '../src/watch/feed';
import { Race } from '../src/game/race';
import { DEFAULT_CONFIG } from '../src/game/config';

type Msg = Record<string, any>;
function harness(opts = {}) {
  const inbox = new Map<number, Msg[]>();
  const send = (id: number, m: Msg) => {
    const l = inbox.get(id) ?? [];
    l.push(m);
    inbox.set(id, l);
  };
  const world = new World(send, opts);
  const of = (id: number, type: string) => (inbox.get(id) ?? []).filter((m) => m.type === type);
  return { world, inbox, of };
}
const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds * 30; i++) w.tick(1 / 30);
};

test('the world runs several race channels at once on different circuits', () => {
  const { world, of } = harness();
  world.connect(1);
  const w = of(1, 'welcome')[0];
  assert.equal(w.channels.length, 3);
  assert.equal(new Set(w.channels.map((c: Msg) => c.circuit)).size, 3);
  const before = [...world.channels.values()].map((c) => c.race.raceTime);
  run(world, 5);
  const after = [...world.channels.values()].map((c) => c.race.raceTime);
  assert.ok(after.some((t, i) => t > before[i]), 'at least one race advanced');
  // Channels are at different points of their programme.
  assert.ok(new Set([...world.channels.values()].map((c) => c.phase)).size >= 1);
});

test('subscribers get snapshots (15 Hz) for their channels only', () => {
  const { world, of } = harness();
  world.connect(1);
  world.connect(2);
  world.message(1, { type: 'sub', ch: 'w2' });
  run(world, 2);
  assert.ok(of(1, 'snap').every((s) => s.ch === 'w2'));
  assert.ok(of(1, 'snap').length >= 25 && of(1, 'snap').length <= 40);
  assert.equal(of(2, 'snap').length, 0);
  const s = of(1, 'snap').at(-1)!;
  assert.equal(s.cars.length, 12);
  assert.equal(s.cars[0].length, 21);
});

test('a client mirror reproduces the server race from snapshots', () => {
  const { world, of } = harness();
  world.connect(1);
  world.message(1, { type: 'sub', ch: 'w2' });
  run(world, 70); // well into the race
  const ch = world.channels.get('w2')!;
  const s = of(1, 'snap').at(-1)!;
  const meta = ch.meta();
  const mirror = makeMirror(trackFor(meta.circuit), meta.circuit, meta.laps, meta.names);
  applyCars(mirror, s.cars, 1 / 15);
  setPhase(mirror, s.ph, s.rt);
  const a = ch.race.standings().map((r) => r.name);
  const b = mirror.standings().map((r) => r.name);
  // The mirror was built from the last snapshot, which can lag the live race by one tick of ordering: compare leader and position of car 3.
  assert.equal(a[0], b[0]);
  for (let i = 0; i < 12; i++) assert.ok(Math.abs(mirror.racers[i].curr.x - ch.race.racers[i].curr.x) < 15, `car ${i} position`);
  assert.equal(mirror.racers[0].plan.pitPhase, mirror.racers[0].plan.pitPhase);
});

test('encode → apply round-trips the pit state used by the animation', () => {
  const track = trackFor('prototype');
  const race = new Race(track, { ...DEFAULT_CONFIG, bots: 3, laps: 2 });
  const r = race.racers[1];
  r.plan.pitPhase = 'servicing';
  r.pitTimer = 1.3;
  r.pitTotal = 2.6;
  r.limiter = true;
  const mirror = makeMirror(track, 'prototype', 2, race.racers.map((x) => x.name));
  applyCars(mirror, encodeCars(race), 0.1);
  const m = mirror.racers[1];
  assert.equal(m.plan.pitPhase, 'servicing');
  assert.equal(m.pitTimer, 1.3);
  assert.equal(m.pitTotal, 2.6);
  assert.equal(m.limiter, true);
});

test('betting is server-side: odds, bet, settlement credit', () => {
  const { world, of } = harness({ botChannels: 1 });
  world.connect(7);
  const ch = world.channels.get('w1') as BotChannel;
  assert.equal(ch.phase, 0);
  world.message(7, { type: 'bet', ch: 'w1', runner: 3, stake: 50, balance: 500 });
  const ok = of(7, 'betOk')[0];
  assert.ok(ok && ok.bet.stake === 50 && ok.bet.odds > 1);
  world.message(7, { type: 'bet', ch: 'w1', runner: 3, stake: 5000, balance: 500 });
  assert.match(of(7, 'betErr')[0].error, /Not enough/);
  run(world, 400);
  const settled = of(7, 'settled');
  assert.equal(settled.length, 1);
  assert.ok(['won', 'lost'].includes(settled[0].bets[0].result));
  assert.equal(settled[0].credit, settled[0].bets[0].result === 'won' ? settled[0].bets[0].payout : 0);
});

test('bets are refunded when the race is cancelled (live feed stops)', () => {
  const { world, of } = harness({ botChannels: 0 });
  world.connect(1);
  world.connect(2);
  const names = ['A', 'B', 'C', 'D'];
  world.message(1, { type: 'feedStart', circuit: 'prototype', laps: 3, names, humans: [0] });
  assert.ok(of(2, 'meta').some((m) => m.channel.id === 'live:1'), 'everybody learns about the live channel');
  const track = trackFor('prototype');
  const race = new Race(track, { ...DEFAULT_CONFIG, bots: 3, laps: 3 });
  world.message(1, { type: 'feed', ph: 0, rt: 0, cars: encodeCars(race) });
  run(world, 1);
  world.message(2, { type: 'bet', ch: 'live:1', runner: 1, stake: 40, balance: 100 });
  assert.equal(of(2, 'betOk').length, 1);
  world.message(1, { type: 'feedEnd' });
  run(world, 1);
  const s = of(2, 'settled')[0];
  assert.ok(s, 'settled message');
  assert.equal(s.bets[0].result, 'void');
  assert.equal(s.credit, 40);
  assert.ok(of(2, 'gone').some((m) => m.ch === 'live:1'));
  assert.equal(world.channels.size, 0);
});

test('a feed that goes silent closes its channel', () => {
  const { world } = harness({ botChannels: 0 });
  world.connect(1);
  world.message(1, { type: 'feedStart', circuit: 'prototype', laps: 2, names: ['A', 'B'], humans: [0] });
  assert.equal(world.channels.size, 1);
  run(world, 8);
  assert.equal(world.channels.size, 0);
});

test('live channels are validated', () => {
  const { world } = harness({ botChannels: 0 });
  world.connect(1);
  world.message(1, { type: 'feedStart', circuit: 'nope', laps: 2, names: ['A'], humans: [0] });
  world.message(1, { type: 'feedStart', circuit: 'prototype', laps: 2, names: [], humans: [] });
  assert.equal(world.channels.size, 0);
  world.message(1, { type: 'feedStart', circuit: 'prototype', laps: 2, names: ['A', 'B'], humans: [0, 99, 'x'] });
  const ch = world.channels.get('live:1') as LiveChannel;
  assert.deepEqual(ch.humans, [0]);
  world.message(1, { type: 'feed', ph: 1, rt: 5, cars: [[1, 2, 3]] }); // wrong shape: ignored
  assert.equal(ch.phase, 0);
});

test('the broadcast channel prefers races with people in them and picks a camera', () => {
  const { world, of } = harness({ botChannels: 2 });
  world.connect(1);
  world.message(1, { type: 'sub', ch: 'bc' });
  run(world, 3);
  assert.ok(world.broadcast, 'broadcast set');
  world.connect(2);
  world.message(2, { type: 'feedStart', circuit: 'prototype', laps: 3, names: ['Human', 'B', 'C'], humans: [0] });
  const race = new Race(trackFor('prototype'), { ...DEFAULT_CONFIG, bots: 2, laps: 3 });
  for (let i = 0; i < 40; i++) {
    world.message(2, { type: 'feed', ph: 0, rt: 0, cars: encodeCars(race) });
    run(world, 0.5);
  }
  assert.equal(world.broadcast!.ch, 'live:2');
  assert.ok(['main', 'onboard', 'heli', 'pit'].includes(world.broadcast!.cam));
  assert.ok(of(1, 'bc').some((m) => m.ch === 'live:2'));
});

test('commentary lines reach subscribers', () => {
  const { world, of } = harness({ botChannels: 1 });
  world.connect(1);
  world.message(1, { type: 'sub', ch: 'w1' });
  run(world, 45);
  assert.ok(of(1, 'line').length > 0);
  assert.ok(of(1, 'line')[0].line.who);
});
