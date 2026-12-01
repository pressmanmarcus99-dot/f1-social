import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CameraRig, FREE_SHOTS, TvDirector, mulberry32, shotView, type ShotKind, type TrackLike } from '../src/watch/tvcam';
import { ChannelView } from '../src/net/worldClient';
import { Track } from '../src/tracks/track';
import { circuitById } from '../src/tracks/circuits';
import { CAR_FIELDS } from '../src/watch/feed';

const track = new Track(circuitById('prototype'));

test('the random director cuts often, never repeats a shot back to back, and uses most of the shot types', () => {
  const d = new TvDirector(42);
  const seq: ShotKind[] = [];
  let s = 100;
  for (let i = 0; i < 60 * 600; i++) {
    s = (s + 70 / 60) % track.length;
    const shot = d.update(1 / 60, { mode: 'free', focus: 0, s, len: track.length });
    if (d.cut) seq.push(shot.kind);
  }
  assert.ok(seq.length > 40, `${seq.length} cuts in 10 minutes`);
  for (let i = 1; i < seq.length; i++) assert.notEqual(seq[i], seq[i - 1], `repeat at ${i}`);
  const used = new Set(seq);
  assert.ok(used.size >= 7, `used ${[...used]}`);
  // and no kind dominates
  const counts = [...used].map((k) => seq.filter((x) => x === k).length);
  assert.ok(Math.max(...counts) < seq.length * 0.35, JSON.stringify(counts));
});

test('different seeds give different sequences; the same seed repeats', () => {
  const run = (seed: number) => {
    const d = new TvDirector(seed);
    const out: ShotKind[] = [];
    for (let i = 0; i < 60 * 120; i++) {
      d.update(1 / 60, { mode: 'free', focus: 0, s: (i * 1.1) % track.length, len: track.length });
      if (d.cut) out.push(d.shot!.kind);
    }
    return out.join();
  };
  assert.equal(run(1), run(1));
  assert.notEqual(run(1), run(2));
  const r = mulberry32(5);
  assert.ok(r() !== r());
});

test('a forced mode holds one shot; a change of mode or car cuts', () => {
  const d = new TvDirector(3);
  let cuts = 0;
  for (let i = 0; i < 60 * 60; i++) {
    d.update(1 / 60, { mode: 'heli', focus: 0, s: 50, len: track.length });
    if (d.cut) cuts++;
  }
  assert.equal(cuts, 1);
  assert.equal(d.shot!.kind, 'heli');
  d.update(1 / 60, { mode: 'onboard', focus: 0, s: 50, len: track.length });
  assert.ok(d.cut && d.shot!.kind === 'onboard');
  const f = new TvDirector(9);
  f.update(0.1, { mode: 'free', focus: 0, s: 50, len: track.length });
  for (let i = 0; i < 100; i++) f.update(0.05, { mode: 'free', focus: 0, s: 50, len: track.length });
  let cut = false;
  for (let i = 0; i < 3 && !cut; i++) {
    f.update(0.5, { mode: 'free', focus: 3, s: 50, len: track.length });
    cut = f.cut;
  }
  assert.ok(cut, 'following a different car changes the angle');
});

test('a fixed camera is dropped once the car has driven past it', () => {
  const d = new TvDirector(11);
  let s = 200;
  d.update(0.01, { mode: 'free', focus: 0, s, len: track.length });
  // force a fixed shot
  let guard = 0;
  while (!(d.shot && d.shot.fixed && d.shot.kind !== 'pit') && guard++ < 200) d.update(20, { mode: 'free', focus: 0, s, len: track.length });
  const camS = d.shot!.camS;
  const bornKind = d.shot!;
  s = (camS + 12) % track.length; // the car is now 12 m beyond the camera
  d.update(0.01, { mode: 'free', focus: 0, s, len: track.length });
  assert.ok(d.cut && d.shot !== bornKind, 'cut after the pass');
});

test('every shot gives a finite, sensible camera; fixed shots keep still while the car moves', () => {
  const kinds: ShotKind[] = [...FREE_SHOTS.map((f) => f.kind), 'onboard', 'pit', 'telemetry'];
  for (const kind of kinds) {
    const d = new TvDirector(1);
    d.update(0, { mode: kind, focus: 0, s: 300, len: track.length });
    const sh = d.shot!;
    const p0 = track.pointAt(300, 0);
    const car = { x: p0.x, y: p0.y, z: p0.height, heading: p0.heading, s: 300 };
    const v = shotView(sh, car, track as unknown as TrackLike, 0);
    for (const n of [...v.eye, ...v.target, v.fov, v.near]) assert.ok(Number.isFinite(n), kind);
    assert.ok(v.fov > 20 && v.fov < 90, kind);
    if (sh.fixed) {
      const p1 = track.pointAt(305, 0);
      const v2 = shotView(sh, { x: p1.x, y: p1.y, z: p1.height, heading: p1.heading, s: 305 }, track as unknown as TrackLike, 0);
      assert.deepEqual(v2.eye, v.eye, `${kind}: fixed camera does not move`);
      assert.notDeepEqual(v2.target, v.target);
    }
  }
});

test('the camera rig glides (no jumps) between frames and snaps on a cut', () => {
  const rig = new CameraRig();
  const view = (x: number) => ({ eye: [x, 0, 3] as [number, number, number], target: [x + 5, 0, 1] as [number, number, number], fov: 50, near: 0.3, kEye: 5, kTarget: 0 });
  rig.step(view(0), 1 / 60);
  assert.equal(rig.eye[0], 0);
  let prev = rig.eye[0];
  let maxStep = 0;
  for (let i = 1; i <= 120; i++) {
    rig.step(view(i * 1.2), 1 / 60); // target moves 72 m/s
    maxStep = Math.max(maxStep, rig.eye[0] - prev);
    prev = rig.eye[0];
  }
  assert.ok(maxStep <= 1.3, `max step ${maxStep}`);
  assert.ok(rig.eye[0] < 120 * 1.2 && rig.eye[0] > 100, 'lags a little behind but follows');
  rig.cut();
  rig.step(view(500), 1 / 60);
  assert.equal(rig.eye[0], 500);
});

test('the snapshot buffer renders slightly in the past and interpolates smoothly even when packets arrive unevenly', () => {
  const meta = { id: 'w1', title: 't', circuit: 'prototype', circuitName: 'P', laps: 2, rn: 1, kind: 'bots', names: ['A', 'B'], humans: [] } as never;
  const v = new ChannelView(meta);
  const trackOf = () => track;
  const wire = (x: number): number[] => {
    const c = new Array(CAR_FIELDS.length).fill(0);
    c[0] = x;
    c[1] = 0;
    c[7] = 50;
    return c;
  };
  // 60 m/s car, snapshots every 66.7 ms but with arrival jitter of up to ±25 ms
  const rnd = mulberry32(7);
  let t = 1000;
  const arrivals: Array<{ t: number; x: number }> = [];
  for (let i = 0; i < 40; i++) {
    t += 66.7;
    arrivals.push({ t: t + (rnd() - 0.5) * 50, x: i * 4 });
  }
  arrivals.sort((a, b) => a.t - b.t);
  const xs: number[] = [];
  let ai = 0;
  for (let frame = 1000; frame < 3600; frame += 16.7) {
    while (ai < arrivals.length && arrivals[ai].t <= frame) {
      v.applySnap({ rn: 1, cars: [wire(arrivals[ai].x), wire(arrivals[ai].x + 10)], ph: 1, rt: 5, gl: 0, o: [], open: false }, arrivals[ai].t, trackOf);
      ai++;
    }
    if (frame < 1600) continue;
    const a = v.prepare(frame);
    const r = v.mirror!.racers[0];
    xs.push(r.prev.x + (r.curr.x - r.prev.x) * a);
  }
  const steps = xs.slice(1).map((x, i) => x - xs[i]);
  const mean = steps.reduce((n, x) => n + x, 0) / steps.length;
  const worst = Math.max(...steps.map((x) => Math.abs(x - mean)));
  assert.ok(mean > 0.8 && mean < 1.3, `mean ${mean}`);
  assert.ok(worst < 0.6, `frame-to-frame jitter ${worst.toFixed(2)} m on a ${mean.toFixed(2)} m step`);
});
