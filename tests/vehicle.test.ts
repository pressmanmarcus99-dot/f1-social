import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vehicle } from '../src/physics/vehicle';
import { FORMULA_CAR } from '../src/vehicles/formulaCar';
import { DT, controls, newCar, run } from './helpers';

const sum = (a: ArrayLike<number>, idx: number[]) => idx.reduce((s, i) => s + a[i], 0);

test('standing start: 0-100 km/h in a plausible time, top speed in gear 8, drives straight', () => {
  const v = newCar(0);
  let t100 = -1;
  run(v, 45, () => controls({ throttle: 1 }), (t) => {
    if (t100 < 0 && v.speedKmh >= 100) t100 = t;
  });
  assert.ok(t100 > 1.6 && t100 < 4.5, `0-100 took ${t100.toFixed(2)}s`);
  assert.ok(v.speedKmh > 290 && v.speedKmh < 345, `top speed ${v.speedKmh.toFixed(0)} km/h`);
  assert.equal(v.gear, 8);
  assert.ok(Math.abs(v.y) < 0.5 && Math.abs(v.vy) < 0.1, 'symmetric car stays straight');
});

test('wheelspin: rear wheels spin up on a full-throttle launch, front wheels do not', () => {
  const v = newCar(0);
  let maxRear = 0;
  let maxFront = 0;
  run(v, 1.5, () => controls({ throttle: 1 }), () => {
    maxRear = Math.max(maxRear, v.slipRatio[2], v.slipRatio[3]);
    maxFront = Math.max(maxFront, Math.abs(v.slipRatio[0]), Math.abs(v.slipRatio[1]));
  });
  assert.ok(maxRear > 0.5, `rear slip ${maxRear.toFixed(2)}`);
  assert.ok(maxFront < 0.15, `front slip ${maxFront.toFixed(2)}`);
});

test('braking from 80 m/s: strong deceleration, sensible stopping distance, front-biased load', () => {
  const v = newCar(80);
  const x0 = v.x;
  let maxDecel = 0;
  let stopDist = -1;
  let stopTime = -1;
  let frontLoadedWhileBraking = true;
  run(v, 8, () => controls({ brake: 1 }), (t) => {
    if (stopTime < 0) {
      if (v.vx > 5) {
        maxDecel = Math.min(maxDecel, v.gLong);
        if (t > 0.3 && sum(v.fz, [0, 1]) <= sum(v.fz, [2, 3])) frontLoadedWhileBraking = false;
      }
      if (v.vx < 0.5) {
        stopTime = t;
        stopDist = v.x - x0;
      }
    }
  });
  assert.ok(maxDecel < -3.5, `peak decel ${maxDecel.toFixed(2)} g`);
  assert.ok(stopDist > 70 && stopDist < 160, `stopping distance ${stopDist.toFixed(0)} m`);
  assert.ok(stopTime > 0 && stopTime < 5, `stop time ${stopTime.toFixed(2)} s`);
  assert.ok(frontLoadedWhileBraking, 'weight transfers forward under braking');
});

test('lockups: a light pedal at 40 m/s does not lock the fronts, a full pedal does', () => {
  const minFront = (pedal: number) => {
    const v = newCar(40);
    let m = 0;
    run(v, 1.2, () => controls({ brake: pedal }), () => {
      m = Math.min(m, v.slipRatio[0]);
    });
    return m;
  };
  assert.ok(minFront(0.3) > -0.2, 'light braking holds grip');
  assert.ok(minFront(1) < -0.9, 'full braking locks the front wheels');
});

test('acceleration shifts load rearward; cornering shifts it to the outside tires', () => {
  const a = newCar(40);
  run(a, 1, () => controls({ throttle: 1 }));
  assert.ok(sum(a.fz, [2, 3]) > sum(a.fz, [0, 1]) * 1.2, 'rear axle carries more load under power');

  const c = newCar(50);
  run(c, 2, () => controls({ steer: 1, throttle: 0.3 }));
  assert.ok(c.yawRate > 0, 'steering left yaws left');
  assert.ok(sum(c.fz, [1, 3]) > sum(c.fz, [0, 2]) * 1.3, 'right (outside) tires loaded in a left turn');
  assert.ok(c.roll > 0, 'body rolls toward the outside');
});

test('steering left moves the car left; right moves it right', () => {
  const l = newCar(30);
  run(l, 2, () => controls({ steer: 1, throttle: 0.3 }));
  const r = newCar(30);
  run(r, 2, () => controls({ steer: -1, throttle: 0.3 }));
  assert.ok(l.y > 5 && r.y < -5);
  assert.ok(Math.abs(l.y + r.y) < 0.5, 'left/right symmetric');
});

test('steering response is near-linear up to the grip limit, and full lock reaches (not exceeds) it', () => {
  const avgG = (steer: number) => {
    const v = newCar(25);
    let g = 0;
    let n = 0;
    run(v, 3, () => controls({ steer, throttle: 0.3 }), (t) => {
      if (t > 1.5) {
        g += v.gLat;
        n++;
      }
    });
    return g / n;
  };
  const half = avgG(0.5);
  const full = avgG(1);
  assert.ok(half > 1.3 && half < 1.9, `half lock ${half.toFixed(2)} g`);
  assert.ok(full > 2.4 && full < 3.3, `full lock ${full.toFixed(2)} g (tyre limit at 25 m/s is ~2.9 g)`);
  assert.ok(full > 1.5 * half && full < 2.2 * half, 'close to proportional');
});

test('full lock on a low-grip surface saturates at the available grip (~1.3 g on 0.45 grip), not at the dry-asphalt value', () => {
  const v = newCar(25);
  const surface = { grip: [0.45, 0.45, 0.45, 0.45] as [number, number, number, number], rolling: 1 };
  let peak = 0;
  let early = 0;
  let n = 0;
  for (let i = 0; i < Math.round(1.2 / DT); i++) {
    v.step(controls({ steer: 1, throttle: 0.3 }), DT, surface);
    peak = Math.max(peak, v.gLat);
    if (i > 0.5 / DT) {
      early += v.gLat;
      n++;
    }
  }
  assert.ok(peak > 1.0 && peak < 1.7, `peak ${peak.toFixed(2)} g`);
  assert.ok(early / n > 0.9, `grip does not collapse (avg ${(early / n).toFixed(2)} g after the peak)`);
});

test('downforce grows with speed; drag slows a coasting car', () => {
  const slow = newCar(10);
  slow.step(controls(), DT);
  const fast = newCar(80);
  fast.step(controls(), DT);
  const weight = FORMULA_CAR.mass * 9.81;
  assert.ok(sum(fast.fz, [0, 1, 2, 3]) > 2.2 * weight, 'strong aero load at 80 m/s');
  assert.ok(sum(slow.fz, [0, 1, 2, 3]) < 1.15 * weight);

  const coast = newCar(80);
  run(coast, 1, () => controls());
  const drop = 80 - coast.vx;
  assert.ok(drop > 3 && drop < 12, `coasting speed loss ${drop.toFixed(1)} m/s in 1 s`);
});

test('high-speed stability: car straightens after a steering pulse (no assists involved)', () => {
  const v = newCar(60);
  run(v, 1, () => controls({ steer: 1, throttle: 0.5 }));
  assert.ok(Math.abs(v.yawRate) > 0.1, 'pulse really did turn the car');
  run(v, 5, () => controls({ steer: 0, throttle: 0.5 }));
  assert.ok(Math.abs(v.yawRate) < 0.02, `yaw rate ${v.yawRate.toFixed(3)}`);
  assert.ok(Math.abs(v.vy) < 0.5);
});

test('stationary car with steering input does not creep or jitter', () => {
  const v = newCar(0);
  run(v, 5, () => controls({ steer: 1 }));
  assert.ok(v.speed < 0.05, `speed ${v.speed}`);
  assert.ok(Math.abs(v.yawRate) < 0.01);
});

test('reverse: holding brake from a stop reverses at low speed; throttle goes forward again', () => {
  const v = newCar(0);
  run(v, 6, () => controls({ brake: 1 }));
  assert.equal(v.gear, -1);
  assert.ok(v.vx < -4 && v.vx > -12, `reverse speed ${v.vx.toFixed(1)} m/s`);
  run(v, 6, () => controls({ throttle: 1 }));
  assert.ok(v.vx > 10);
  assert.ok(v.gear > 0);
});

test('automatic gearbox climbs through all gears; RPM stays within limits', () => {
  const v = newCar(0);
  const seen = new Set<number>();
  let maxRpm = 0;
  run(v, 30, () => controls({ throttle: 1 }), () => {
    seen.add(v.gear);
    maxRpm = Math.max(maxRpm, v.rpm);
  });
  for (let g = 1; g <= 8; g++) assert.ok(seen.has(g), `gear ${g} used`);
  assert.ok(maxRpm <= FORMULA_CAR.powertrain.redlineRpm * 1.05 + 1);
});

test('manual gearbox: no automatic shifts, shift pulses change one gear, rev limiter and over-rev protection work', () => {
  const v = newCar(0);
  v.powertrain.mode = 'manual';
  run(v, 8, () => controls({ throttle: 1 }));
  assert.equal(v.gear, 1, 'stays in 1st without shift input');
  assert.ok(v.speed < 28, `rev limiter caps 1st gear (speed ${v.speed.toFixed(1)})`);

  v.step(controls({ throttle: 1, shiftUp: true }), DT);
  assert.equal(v.gear, 2);
  v.step(controls({ throttle: 1 }), DT);
  assert.equal(v.gear, 2, 'a pulse shifts only once');

  const fast = newCar(85);
  fast.powertrain.mode = 'manual';
  fast.powertrain.gear = 8;
  run(fast, 0.5, () => controls());
  fast.step(controls({ shiftDown: true }), DT);
  assert.equal(fast.gear, 8, 'downshift that would over-rev is refused');
});

test('simulation is deterministic', () => {
  const inputs = (t: number) => controls({ throttle: 0.6 + 0.4 * Math.sin(t), steer: Math.sin(t * 1.7), brake: t % 5 > 4 ? 0.5 : 0 });
  const a = newCar(20);
  const b = newCar(20);
  run(a, 20, inputs);
  run(b, 20, inputs);
  assert.deepEqual(a.snapshot(), b.snapshot());
  assert.equal(a.vx, b.vx);
});

test('numerically stable and bounded under 2 minutes of random inputs', () => {
  const v = newCar(30);
  let seed = 12345;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  let held = controls();
  let maxSpeed = 0;
  let finite = true;
  run(
    v,
    120,
    (t) => {
      if (Math.floor(t * 4) !== Math.floor((t - DT) * 4)) {
        held = controls({ throttle: rnd(), brake: rnd() < 0.3 ? rnd() : 0, steer: rnd() * 2 - 1 });
      }
      return held;
    },
    () => {
      maxSpeed = Math.max(maxSpeed, v.speed);
      if (![v.x, v.y, v.vx, v.vy, v.yawRate, v.heading, ...v.wheelOmega].every(Number.isFinite)) finite = false;
    },
  );
  assert.ok(finite, 'no NaN/Infinity');
  assert.ok(maxSpeed < 120);
});

test('vehicle constructed from params exposes sane initial state', () => {
  const v = new Vehicle(FORMULA_CAR);
  assert.equal(v.speed, 0);
  assert.equal(v.gear, 1);
  assert.ok(Math.abs(sum(v.fz, [0, 1, 2, 3]) - FORMULA_CAR.mass * 9.81) < 1);
});

test('braking while spinning/sliding sideways never engages reverse (regression)', () => {
  const v = newCar(0);
  v.reset(0, 0, 0, 0);
  v.vx = 0.2; // body-forward speed ~0 but sliding sideways fast, as in a spin
  v.vy = 25;
  v.step(controls({ brake: 1 }), DT);
  assert.ok(v.gear > 0, `gear ${v.gear}`);
  run(v, 1, () => controls({ brake: 1 }));
  assert.ok(v.gear > 0, 'still in a forward gear while the car is still moving');
});

test('reverse gear is dropped when the car is actually moving forward', () => {
  const v = newCar(0);
  run(v, 3, () => controls({ brake: 1 }));
  assert.equal(v.gear, -1);
  v.vx = 15;
  v.step(controls({ brake: 1 }), DT);
  assert.ok(v.gear > 0, 'brake pedal brakes again once the car is rolling forward');
});

test('reverse works on loose surfaces too (no runaway wheelspin that leaves the car stuck)', () => {
  const surface = { grip: [0.45, 0.45, 0.45, 0.45] as [number, number, number, number], rolling: 20 };
  const v = newCar(0);
  for (let i = 0; i < Math.round(6 / DT); i++) v.step(controls({ brake: 1 }), DT, surface);
  assert.equal(v.gear, -1);
  assert.ok(v.vx < -2, `gravel reverse speed ${v.vx.toFixed(2)} m/s`);
  assert.ok(v.vx > -12);
});

test('automatic gearbox ignores wheelspin: a spinning rear axle at low ground speed does not trigger upshifts', () => {
  const v = newCar(8);
  v.wheelOmega[2] = v.wheelOmega[3] = 250; // wheels spinning far faster than the ground speed
  const gear0 = v.gear;
  for (let i = 0; i < 20; i++) v.powertrain.update(DT, 250, 1, false, false, 8 / FORMULA_CAR.wheelRadius);
  assert.equal(v.gear, gear0, `gear ${gear0} -> ${v.gear}`);
});

test('tyres lose grip with speed: the same slip produces less force per newton at 90 m/s than at 20 m/s', () => {
  const v = newCar(0);
  assert.ok(v.speedGrip(90) < v.speedGrip(20) - 0.1);
  assert.ok(v.speedGrip(0) === 1);
});

test('tyres wear over time, faster when sliding, and worn tyres give less cornering grip', () => {
  const gentle = newCar(30);
  run(gentle, 60, () => controls({ throttle: 0.5, steer: 0.1 }));
  const sliding = newCar(30);
  run(sliding, 60, () => controls({ throttle: 0.6, steer: 1 }));
  const w = (v: typeof gentle) => v.tireWear.reduce((a, b) => a + b, 0) / 4;
  assert.ok(w(gentle) > 0.02, `gentle wear ${w(gentle)}`);
  assert.ok(w(sliding) > 1.5 * w(gentle), `sliding ${w(sliding)} vs gentle ${w(gentle)}`);
  const fresh = newCar(25);
  const worn = newCar(25);
  worn.tireWear.fill(1);
  const peak = (v: typeof fresh) => {
    let g = 0;
    run(v, 2, () => controls({ steer: 0.8, throttle: 0.3 }), () => (g = Math.max(g, v.gLat)));
    return g;
  };
  assert.ok(peak(worn) < peak(fresh) * 0.8, `worn ${peak(worn)} fresh ${peak(fresh)}`);
});

test('wear can be switched off by the wear scale mod', () => {
  const v = newCar(30);
  v.wearScale = 0;
  run(v, 20, () => controls({ throttle: 0.5, steer: 1 }));
  assert.equal(v.tireWear[0], 0);
});

test('crash damage scales with impact energy and degrades grip, downforce and power', async () => {
  const { applyImpact } = await import('../src/physics/damage');
  const soft = newCar(0);
  const hard = newCar(0);
  const l1 = applyImpact(soft.damage, 8, Math.PI / 2, 0);
  const l2 = applyImpact(hard.damage, 30, Math.PI / 2, 0);
  assert.ok(l2 > 8 * l1, `energy scaling ${l1} -> ${l2}`);
  assert.ok(hard.damage.frontWing > soft.damage.frontWing && hard.durability < soft.durability);
  assert.equal(applyImpact(newCar(0).damage, 1, 1, 0), 0, 'taps do nothing');
  assert.ok(hard.conditionGrip(0) < 1, 'damaged corner has less grip');
  // Wrecked car cannot accelerate.
  const w = newCar(0);
  w.damage.body = 1;
  run(w, 3, () => controls({ throttle: 1 }));
  assert.ok(w.speed < 1, `wrecked car moved at ${w.speed}`);
  // Engine damage reduces acceleration.
  const a = newCar(0);
  const b = newCar(0);
  b.damage.engine = 1;
  run(a, 4, () => controls({ throttle: 1 }));
  run(b, 4, () => controls({ throttle: 1 }));
  assert.ok(b.speed < a.speed * 0.8);
});
