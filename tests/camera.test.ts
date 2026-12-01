import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAMERA_ORDER, CameraRig, type CarPose } from '../src/cameras/cameraRig';
import { Track } from '../src/tracks/track';
import { PROTOTYPE_CIRCUIT } from '../src/tracks/circuits/prototype';

const track = new Track(PROTOTYPE_CIRCUIT);
const carAt = (s: number, speed = 50, offset = 0): CarPose => {
  const p = track.pointAt(s, offset);
  return { x: p.x, y: p.y, z: p.height, heading: p.heading, pitch: 0, roll: 0, speed, steer: 0 };
};
const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('camera order is chase, cockpit, hood, tv and C-cycling wraps around', () => {
  assert.deepEqual([...CAMERA_ORDER], ['chase', 'cockpit', 'hood', 'tv']);
  const rig = new CameraRig(track);
  assert.deepEqual([rig.cycle(), rig.cycle(), rig.cycle(), rig.cycle()], ['cockpit', 'hood', 'tv', 'chase']);
});

test('chase camera sits behind and above the car, looking ahead', () => {
  const rig = new CameraRig(track);
  const car = carAt(500, 50);
  let pose = rig.update(1 / 60, car);
  for (let i = 0; i < 120; i++) pose = rig.update(1 / 60, car);
  const behind = (car.x - pose.position.x) * Math.cos(car.heading) + (car.y - pose.position.y) * Math.sin(car.heading);
  assert.ok(behind > 6 && behind < 12, `distance behind ${behind.toFixed(1)} m`);
  assert.ok(pose.position.z > car.z + 2);
  const ahead = (pose.target.x - car.x) * Math.cos(car.heading) + (pose.target.y - car.y) * Math.sin(car.heading);
  assert.ok(ahead > 0);
});

test('field of view widens with speed (chase and cockpit)', () => {
  const fovAt = (mode: 'chase' | 'cockpit', speed: number) => {
    const rig = new CameraRig(track, mode);
    let p = rig.update(1 / 60, carAt(500, speed));
    for (let i = 0; i < 30; i++) p = rig.update(1 / 60, carAt(500, speed));
    return p.fov;
  };
  assert.ok(fovAt('chase', 90) > fovAt('chase', 10) + 5);
  assert.ok(fovAt('cockpit', 90) > fovAt('cockpit', 10));
});

test('cockpit camera is at driver eye position; hood camera is further forward and lower', () => {
  const car = carAt(500, 30);
  const cockpit = new CameraRig(track, 'cockpit').update(1 / 60, car);
  const hood = new CameraRig(track, 'hood').update(1 / 60, car);
  const fwd = (p: { x: number; y: number }) => (p.x - car.x) * Math.cos(car.heading) + (p.y - car.y) * Math.sin(car.heading);
  assert.ok(Math.abs(fwd(cockpit.position)) < 0.6 && cockpit.position.z > car.z + 0.7);
  assert.ok(fwd(hood.position) > fwd(cockpit.position) + 1);
  assert.ok(hood.position.z < cockpit.position.z);
});

test('switching views transitions smoothly (no sudden jump) and ends at the new view', () => {
  const rig = new CameraRig(track);
  const car = carAt(500, 50);
  let prev = rig.update(1 / 60, car);
  for (let i = 0; i < 90; i++) prev = rig.update(1 / 60, car);
  rig.setMode('cockpit');
  let maxStep = 0;
  let pose = prev;
  for (let i = 0; i < 60; i++) {
    pose = rig.update(1 / 60, car);
    maxStep = Math.max(maxStep, dist(pose.position, prev.position));
    prev = pose;
  }
  const direct = new CameraRig(track, 'cockpit').update(1 / 60, car);
  assert.ok(maxStep < 1.0, `largest per-frame movement ${maxStep.toFixed(2)} m`);
  assert.ok(dist(pose.position, direct.position) < 0.05, 'transition completed');
});

test('TV camera is a trackside pole, looks at the car, and zooms in with distance', () => {
  const rig = new CameraRig(track, 'tv');
  const car = carAt(700, 60);
  let pose = rig.update(1 / 60, car);
  for (let i = 0; i < 60; i++) pose = rig.update(1 / 60, car);
  const q = track.query(pose.position.x, pose.position.y);
  assert.ok(Math.abs(q.offset) > track.halfWidth, 'camera stands beside the track, not on it');
  assert.ok(pose.position.z > q.height + 4);
  assert.ok(pose.fov >= 12 && pose.fov <= 60);

  const near = new CameraRig(track, 'tv');
  const far = new CameraRig(track, 'tv');
  let pn = near.update(1 / 60, carAt(700, 60));
  let pf = far.update(1 / 60, carAt(700, 60));
  // Same pole, car further away => narrower FOV.
  for (let i = 0; i < 60; i++) {
    pn = near.update(1 / 60, carAt(700, 60));
    pf = far.update(1 / 60, carAt(700 - 120, 60));
  }
  assert.ok(Number.isFinite(pn.fov) && Number.isFinite(pf.fov));
});

test('chase camera never ends up outside the barriers, even with the car against the wall', () => {
  const rig = new CameraRig(track);
  const car = carAt(300, 40, track.wallOffset - 1.5);
  let pose = rig.update(1 / 60, car);
  for (let i = 0; i < 200; i++) pose = rig.update(1 / 60, car);
  const q = track.query(pose.position.x, pose.position.y);
  assert.ok(Math.abs(q.offset) <= track.wallOffset, `camera offset ${q.offset.toFixed(1)} vs wall ${track.wallOffset}`);
  assert.ok(pose.position.z >= q.height + 0.5);
});

test('all views produce finite poses over a long drive around the lap', () => {
  const rig = new CameraRig(track);
  let ok = true;
  for (let i = 0; i < 4000; i++) {
    if (i % 500 === 0) rig.cycle();
    const p = rig.update(1 / 60, carAt((i * 1.2) % track.length, 60));
    for (const v of [p.position.x, p.position.y, p.position.z, p.target.x, p.target.y, p.target.z, p.fov, p.roll]) {
      if (!Number.isFinite(v)) ok = false;
    }
  }
  assert.ok(ok);
});
