import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BINDINGS, KeyboardSource } from '../src/input/keyboard';
import { GamepadSource } from '../src/input/gamepad';
import { InputManager } from '../src/input/manager';
import { WheelSource, normalizeAxis } from '../src/input/wheel';
import type { GamepadLike } from '../src/input/types';

const pad = (axes: number[], pressed: number[] = [], values: Record<number, number> = {}): GamepadLike => ({
  axes,
  buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i), value: values[i] ?? (pressed.includes(i) ? 1 : 0) })),
  connected: true,
});

test('default keyboard bindings match the spec', () => {
  assert.deepEqual(DEFAULT_BINDINGS.accelerate, ['KeyW', 'ArrowUp']);
  assert.deepEqual(DEFAULT_BINDINGS.brake, ['KeyS', 'ArrowDown']);
  assert.deepEqual(DEFAULT_BINDINGS.left, ['KeyA', 'ArrowLeft']);
  assert.deepEqual(DEFAULT_BINDINGS.right, ['KeyD', 'ArrowRight']);
  assert.deepEqual(DEFAULT_BINDINGS.upshift, ['KeyE']);
  assert.deepEqual(DEFAULT_BINDINGS.downshift, ['KeyQ']);
  assert.deepEqual(DEFAULT_BINDINGS.camera, ['KeyC']);
});

test('keyboard: WASD and arrows drive the controls, left is positive steering', () => {
  const k = new KeyboardSource();
  k.keyDown('KeyW');
  k.keyDown('ArrowLeft');
  let r = k.poll();
  assert.equal(r.throttle, 1);
  assert.equal(r.steer, 1);
  k.keyUp('KeyW');
  k.keyUp('ArrowLeft');
  k.keyDown('ArrowDown');
  k.keyDown('KeyD');
  r = k.poll();
  assert.equal(r.throttle, 0);
  assert.equal(r.brake, 1);
  assert.equal(r.steer, -1);
});

test('keyboard: shift and camera keys are one-shot pulses that ignore key repeat', () => {
  const k = new KeyboardSource();
  k.keyDown('KeyE');
  k.keyDown('KeyE', true);
  assert.equal(k.poll().shiftUp, true);
  assert.equal(k.poll().shiftUp, false, 'consumed after one read');
  k.keyDown('KeyQ');
  k.keyDown('KeyC');
  const r = k.poll();
  assert.equal(r.shiftDown, true);
  assert.equal(r.cameraSwitch, true);
});

test('keyboard: keys can be rebound and old keys stop working', () => {
  const k = new KeyboardSource();
  k.rebind('accelerate', ['KeyI']);
  k.keyDown('KeyW');
  assert.equal(k.poll().throttle, 0);
  k.keyDown('KeyI');
  assert.equal(k.poll().throttle, 1);
});

test('keyboard: attach wires DOM-style events, prevents default on bound keys, and releases on blur', () => {
  const handlers: Record<string, (e: unknown) => void> = {};
  const target = {
    addEventListener: (t: string, l: (e: never) => void) => (handlers[t] = l as (e: unknown) => void),
    removeEventListener: (t: string) => delete handlers[t],
  };
  const k = new KeyboardSource();
  const detach = k.attach(target);
  let prevented = false;
  handlers.keydown({ code: 'ArrowUp', repeat: false, preventDefault: () => (prevented = true) });
  assert.ok(prevented);
  assert.equal(k.poll().throttle, 1);
  handlers.blur({});
  assert.equal(k.poll().throttle, 0, 'blur releases stuck keys');
  detach();
  assert.equal(Object.keys(handlers).length, 0);
});

test('input manager: keyboard is smoothed gradually, not snapped', () => {
  const m = new InputManager();
  m.keyboard.keyDown('KeyW');
  m.keyboard.keyDown('KeyA');
  const first = m.update(1 / 60);
  assert.ok(first.throttle > 0 && first.throttle < 0.2, `throttle ${first.throttle}`);
  assert.ok(first.steer > 0 && first.steer < 0.15);
  let last = first;
  for (let i = 0; i < 60; i++) last = m.update(1 / 60);
  assert.equal(last.throttle, 1);
  assert.equal(last.steer, 1);
  m.keyboard.keyUp('KeyW');
  m.keyboard.keyUp('KeyA');
  for (let i = 0; i < 60; i++) last = m.update(1 / 60);
  assert.equal(last.throttle, 0);
  assert.equal(last.steer, 0);
});

test('input manager: steering smoothing is frame-rate independent', () => {
  const run = (fps: number) => {
    const m = new InputManager();
    m.keyboard.keyDown('KeyA');
    let v = 0;
    for (let i = 0; i < Math.round(fps * 0.1); i++) v = m.update(1 / fps).steer;
    return v;
  };
  assert.ok(Math.abs(run(30) - run(120)) < 0.001, `${run(30)} vs ${run(120)}`);
});

test('gamepad: dead zone, response curve, left-positive steering, analog triggers, edge-detected buttons', () => {
  const g = new GamepadSource();
  assert.equal(g.poll(pad([0.05]))!.steer, 0, 'inside dead zone');
  const left = g.poll(pad([-1]))!;
  assert.equal(left.steer, 1, 'stick left = steer left (+)');
  assert.equal(g.poll(pad([1]))!.steer, -1);
  const half = g.poll(pad([-0.5]))!.steer;
  assert.ok(half > 0 && half < 0.5, `curve gives finer control near centre (${half.toFixed(2)})`);

  const trig = g.poll(pad([0], [], { 7: 0.6, 6: 0.25 }))!;
  assert.equal(trig.throttle, 0.6);
  assert.equal(trig.brake, 0.25);

  assert.equal(g.poll(pad([0], [5]))!.shiftUp, true);
  assert.equal(g.poll(pad([0], [5]))!.shiftUp, false, 'held button does not repeat');
  assert.equal(g.poll(pad([0], []))!.shiftUp, false);
  assert.equal(g.poll(pad([0], [5]))!.shiftUp, true, 'fires again after release');
  assert.equal(g.poll(null), null);
});

test('gamepad: sensitivity scales steering', () => {
  const g = new GamepadSource();
  g.config.sensitivity = 0.5;
  assert.ok(Math.abs(g.poll(pad([-1]))!.steer - 0.5) < 1e-9);
});

test('wheel: axis calibration, centre and extremes, pedals', () => {
  const cal = { min: 1, max: -1, invert: false, deadzone: 0 };
  assert.equal(normalizeAxis(1, cal), 0);
  assert.equal(normalizeAxis(-1, cal), 1);
  assert.ok(Math.abs(normalizeAxis(0, cal) - 0.5) < 1e-9);

  const w = new WheelSource();
  assert.equal(w.poll(pad([-1, 1, 1]))!.steer, 1, 'wheel full left = steer left');
  assert.equal(w.poll(pad([1, 1, 1]))!.steer, -1);
  assert.ok(Math.abs(w.poll(pad([0, 1, 1]))!.steer) < 1e-9, 'centred');
  const pedals = w.poll(pad([0, -1, 0]))!;
  assert.equal(pedals.throttle, 1, 'throttle fully pressed');
  assert.ok(Math.abs(pedals.brake - 0.5) < 0.05, 'brake half pressed');

  // Calibration screen can capture a new end-point from live readings.
  w.calibrate(pad([-0.5, 1, 1]), 'steer', 'min');
  assert.equal(w.config.steer.min, -0.5);
});

test('input manager: an active gamepad overrides the keyboard for steering and pedals', () => {
  const m = new InputManager();
  const out = m.update(1 / 60, [pad([-1], [], { 7: 1 })]);
  assert.equal(out.steer, 1);
  assert.equal(out.throttle, 1);
});
