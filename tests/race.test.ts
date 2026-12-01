import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Race } from '../src/game/race';
import { DEFAULT_CONFIG, type RaceConfig } from '../src/game/config';
import { Track } from '../src/tracks/track';
import { circuitById } from '../src/tracks/circuits';
import { DT, IDLE, autoPlayer, runRace } from './raceHarness';

const mk = (over: Partial<RaceConfig> = {}, circuit = 'prototype') => new Race(new Track(circuitById(circuit)), { ...DEFAULT_CONFIG, circuit, laps: 3, bots: 6, difficulty: 'medium', ...over });

test('grid: unique slots behind the line, cars locked during the countdown, then released', () => {
  const race = mk();
  assert.equal(race.racers.length, 7);
  assert.equal(race.state, 'countdown');
  const keys = new Set(race.racers.map((r) => `${Math.round(r.vehicle.x)},${Math.round(r.vehicle.y)}`));
  assert.equal(keys.size, 7, 'no two cars share a slot');
  for (const r of race.racers) assert.ok(r.dist < 0 && r.dist > -60, `car ${r.name} starts behind the line (dist ${r.dist})`);
  const drive = autoPlayer(race);
  for (let i = 0; i < 3 * 120; i++) race.step(DT, drive(DT));
  assert.ok(race.racers.every((r) => r.speed < 0.5), 'nobody moves before the lights go out');
  assert.equal(race.state, 'countdown');
  for (let i = 0; i < 2 * 120; i++) race.step(DT, drive(DT));
  assert.equal(race.state, 'racing');
  for (let i = 0; i < 3 * 120; i++) race.step(DT, drive(DT));
  assert.ok(race.racers.some((r) => r.speed > 10), 'cars launch after GO');
});

test('a full race with 6 bots on every circuit: everyone finishes in a consistent order, no NaNs', () => {
  for (const id of ['prototype', 'speedbowl', 'alpine', 'harbour']) {
    const race = mk({ laps: 2 }, id);
    const finishes: string[] = [];
    race.events.onFinish = (r) => finishes.push(r.name);
    const t = runRace(race, 500);
    const st = race.standings();
    const finished = st.filter((r) => r.finished);
    assert.ok(finished.length >= 6, `${id}: ${finished.length}/7 finished after ${t.toFixed(0)} s`);
    for (let i = 1; i < finished.length; i++) assert.ok(finished[i].finishTime >= finished[i - 1].finishTime, `${id}: standings follow finish times`);
    assert.deepEqual(finishes, finished.map((r) => r.name), `${id}: finish events arrive in order`);
    for (const r of race.racers) assert.ok(Number.isFinite(r.vehicle.x) && Number.isFinite(r.vehicle.yawRate));
    for (const r of finished) assert.ok(r.bestLap > 30 && r.bestLap < 120, `${id}: ${r.name} best lap ${r.bestLap.toFixed(1)}`);
  }
});

test('positions: the car with the most distance covered leads, positions are a permutation', () => {
  const race = mk();
  runRace(race, 60, undefined, () => race.raceTime > 40);
  const st = race.standings();
  assert.equal(st.length, 7);
  for (let i = 1; i < st.length; i++) assert.ok(st[i - 1].dist >= st[i].dist - 1e-9);
  assert.deepEqual(new Set(st.map((r) => race.positionOf(r))).size, 7);
});

test('bot skill: hard bots lap faster than easy bots', () => {
  const lap = (difficulty: 'easy' | 'hard') => {
    const race = mk({ difficulty, bots: 2, laps: 3 }, 'speedbowl');
    runRace(race, 400);
    const bots = race.racers.filter((r) => !r.isPlayer && r.bestLap > 0);
    return bots.reduce((a, r) => a + r.bestLap, 0) / bots.length;
  };
  const easy = lap('easy');
  const hard = lap('hard');
  assert.ok(hard < easy * 0.93, `hard ${hard.toFixed(1)} s vs easy ${easy.toFixed(1)} s`);
});

test('bot pit stop: a bot with worn tyres and damage drives into its box, stops, is repaired and rejoins', () => {
  const race = mk({ bots: 3, laps: 6 });
  const bot = race.racers.find((r) => !r.isPlayer)!;
  bot.vehicle.tireWear.fill(0.9);
  bot.vehicle.damage.body = 0.4;
  const track = race.track;
  let started = false;
  let stoppedInBox = false;
  let maxPitSpeed = 0;
  race.events.onPit = (r, what) => {
    if (r !== bot) return;
    if (what === 'start') {
      started = true;
      stoppedInBox = r.speed < 3 && Math.abs(r.offset - track.pit.boxOffset) < 2.3;
    }
  };
  const drive = autoPlayer(race);
  let t = 0;
  while (t < 200 && bot.pitStops < 1) {
    race.step(DT, drive(DT));
    t += DT;
    if (track.inPitZone(bot.s) && bot.offset > track.pit.inner) maxPitSpeed = Math.max(maxPitSpeed, bot.speed);
  }
  assert.ok(started, 'service started');
  assert.ok(stoppedInBox, 'the car was stationary inside its box');
  assert.equal(bot.pitStops, 1);
  assert.ok(bot.wearAvg < 0.05 && bot.vehicle.durability > 0.99, `repaired: wear ${bot.wearAvg}, durability ${bot.vehicle.durability}`);
  assert.ok(maxPitSpeed < track.pit.speedLimit * 1.2, `pit lane speed ${(maxPitSpeed * 3.6).toFixed(0)} km/h vs limit ${(track.pit.speedLimit * 3.6).toFixed(0)}`);
  // It leaves and carries on.
  const lapsBefore = bot.lapsDone;
  runRace(race, 90, drive, () => false);
  assert.ok(bot.plan.pitPhase === 'none' && (bot.lapsDone > lapsBefore || bot.finished), 'back racing');
});

test('player pit stop: stopping in a box starts service; repair takes longer for more damage; driving off cancels it', () => {
  const race = mk({ bots: 0, laps: 0 }, 'prototype');
  assert.equal(race.state, 'practice');
  const p = race.player;
  const track = race.track;
  const box = track.pit.boxes[5];
  const put = (s: number, off: number, speed = 0) => {
    const pt = track.pointAt(s, off);
    p.vehicle.reset(pt.x, pt.y, pt.heading, speed);
  };
  put(box, track.pit.boxOffset);
  p.vehicle.damage.body = 0.5;
  p.vehicle.tireWear.fill(0.7);
  let done = false;
  race.events.onPit = (_r, w) => (done = done || w === 'done');
  for (let i = 0; i < 200; i++) race.step(DT, { ...IDLE, throttle: 1 }); // pedals ignored while the crew holds the car
  assert.equal(p.plan.pitPhase, 'servicing');
  assert.ok(p.speed < 1, 'crew holds the car');
  const total = p.pitTotal;
  assert.ok(total > 7 && total < 12, `service time ${total.toFixed(1)} s for 50% damage`);
  for (let i = 0; i < Math.ceil(total * 120); i++) race.step(DT, IDLE);
  assert.ok(done && p.vehicle.durability > 0.99 && p.wearAvg === 0, 'repaired and fresh tyres');
  assert.equal(p.plan.pitPhase, 'none');

  // Stopping on the racing line (not a box) does nothing.
  put(track.pointAt(box).heading ? box : box, 0);
  for (let i = 0; i < 120; i++) race.step(DT, IDLE);
  assert.equal(p.plan.pitPhase, 'none');
});

test('pit lane surface is asphalt only along the pit zone', () => {
  const track = new Track(circuitById('prototype'));
  const mid = track.pit.boxOffset;
  assert.equal(track.surfaceAt(mid, track.pit.boxes[0]).type, 'asphalt');
  assert.equal(track.surfaceAt(mid, 1500).type, 'grass');
  assert.equal(track.surfaceAt(mid).type, 'grass', 'without a position the old behaviour applies');
});

test('car-to-car collisions cost durability; the ghost mod disables them', () => {
  const run = (mods: string[]) => {
    const race = mk({ bots: 1, laps: 0, mods });
    const [a, b] = race.racers;
    const pa = race.track.pointAt(500, 0);
    a.vehicle.reset(pa.x, pa.y, pa.heading, 50);
    b.vehicle.reset(pa.x + Math.cos(pa.heading) * 5.3, pa.y + Math.sin(pa.heading) * 5.3, pa.heading, 20);
    for (let i = 0; i < 30; i++) race.step(DT, IDLE);
    return [a, b].map((r) => r.vehicle.durability);
  };
  const hit = run([]);
  assert.ok(hit[0] < 0.995 && hit[1] < 0.995, `both damaged: ${hit}`);
  const ghost = run(['ghost']);
  assert.deepEqual(ghost, [1, 1]);
});

test('mods apply to every car in the race', () => {
  const race = mk({ mods: ['turbo', 'wet'], bots: 3 });
  for (const r of race.racers) {
    assert.equal(r.vehicle.powerScale, 1.35);
    assert.ok(Math.abs(r.vehicle.gripScale - 0.7) < 1e-9);
  }
});

test('wrecked bots retire; the race still ends for the rest', () => {
  const race = mk({ bots: 4, laps: 2 });
  const victim = race.racers.find((r) => !r.isPlayer)!;
  victim.vehicle.damage.body = 1;
  runRace(race, 300);
  assert.ok(victim.retired);
  assert.ok(race.racers.filter((r) => r.finished).length >= 4);
  assert.equal(race.standings().at(-1), victim, 'retired car is classified last');
});

test('after the player finishes, an autopilot keeps the car going and the race runs until everyone is done', () => {
  const race = mk({ bots: 4, laps: 1 });
  const drive = autoPlayer(race);
  let finishedAt = -1;
  race.events.onFinish = (r) => {
    if (r.isPlayer) finishedAt = race.raceTime;
  };
  let t = 0;
  while (t < 300 && !race.allDone) {
    race.step(DT, drive(DT));
    t += DT;
  }
  assert.ok(finishedAt > 0 && race.state === 'finished', 'player finished');
  assert.ok(race.allDone, 'everyone finished or retired');
  const p = race.player;
  // After the flag the player's car is still on the track and has not crashed into anything hard.
  assert.ok(p.vehicle.durability > 0.5 && Math.abs(p.offset) < race.track.wallOffset);
  assert.equal(race.standings().filter((r) => r.finished).length >= 4, true);
});

test('pit lane speed limit is strictly enforced: full throttle and arriving at 280 km/h never exceeds 80 km/h for long', () => {
  const race = mk({ bots: 0, laps: 0 }, 'prototype');
  const p = race.player;
  const track = race.track;
  const pt = track.pointAt(track.pit.startS + 20, track.pit.fastOffset);
  p.vehicle.reset(pt.x, pt.y, pt.heading, 78);
  const limit = track.pit.speedLimit;
  let over = 0;
  let sawLimiter = false;
  for (let i = 0; i < 4 * 120; i++) {
    race.step(DT, { ...IDLE, throttle: 1 });
    if (!track.onPitLane(p.s, p.offset)) break;
    sawLimiter = sawLimiter || p.limiter;
    if (i > 1.2 * 120) over = Math.max(over, p.vehicle.speed - limit); // after the 4.5 g slowdown
  }
  assert.ok(sawLimiter, 'limiter engaged');
  assert.ok(over < 0.05, `speed beyond limit after braking: ${over.toFixed(2)} m/s`);
});

test('bots never exceed the pit limit while driving through the pit lane', () => {
  const race = mk({ bots: 4, laps: 8 });
  for (const r of race.racers) if (!r.isPlayer) {
    r.vehicle.tireWear.fill(0.9);
    r.vehicle.damage.body = 0.3;
  }
  const track = race.track;
  const drive = autoPlayer(race);
  let worst = 0;
  for (let i = 0; i < 160 * 120; i++) {
    race.step(DT, drive(DT));
    for (const r of race.racers) if (!r.isPlayer && r.limiter && i > 3) worst = Math.max(worst, r.vehicle.speed);
  }
  assert.ok(race.racers.some((r) => !r.isPlayer && r.pitStops > 0), 'a bot pitted');
  assert.ok(worst <= track.pit.speedLimit + 0.5, `fastest bot in the pit lane ${(worst * 3.6).toFixed(0)} km/h`);
});
