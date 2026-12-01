import type { VehicleParams } from './types';

/**
 * Original, generic open-wheel formula car (not based on any real team's car).
 * Numbers are chosen to be plausible for a modern ~800 kg formula car; they are
 * tuning parameters, not measured data.
 */
export const FORMULA_CAR: VehicleParams = {
  id: 'formula-proto',
  name: 'Prototype Formula Car',
  mass: 798,
  yawInertia: 1100,
  wheelbase: 3.6,
  frontWeightFraction: 0.44,
  trackFront: 1.6,
  trackRear: 1.55,
  cgHeight: 0.28,
  wheelRadius: 0.33,
  wheelInertia: 1.5,
  bodyLength: 5.5,
  bodyWidth: 2.0,
  tireFront: { mu: 2.55, refLoad: 4000, loadSensitivity: 0.12, peakSlipRatio: 0.12, peakSlipAngle: 0.1, shape: 1.4 },
  tireRear: { mu: 2.7, refLoad: 4000, loadSensitivity: 0.12, peakSlipRatio: 0.12, peakSlipAngle: 0.1, shape: 1.4 },
  aero: { dragArea: 1.1, liftArea: 4.4, frontShare: 0.42 },
  rollingResistance: 0.015,
  brakes: { maxTorqueFront: 4300, maxTorqueRear: 2300 },
  steering: { maxLock: 0.32, gripBase: 2.4, gripAero: 0.00055, overshoot: 1.15, rate: 2.5 },
  diffCoupling: 40,
  rollStiffnessFront: 0.5,
  rollGradient: 0.0005,
  pitchGradient: 0.0006,
  springRate: 250000,
  tireModel: { speedLoss: 0.25, speedRef: 100, wearLife: 480, wearMaxLoss: 0.4, slideWear: 4 },
  powertrain: {
    idleRpm: 4000,
    redlineRpm: 12000,
    torqueCurve: [
      [4000, 330],
      [6000, 420],
      [8000, 480],
      [10000, 500],
      [11000, 470],
      [12000, 400],
      [12500, 250],
    ],
    engineBrakeTorque: 90,
    gearRatios: [16.6, 12.4, 9.9, 8.1, 6.9, 6.0, 5.2, 4.5],
    reverseRatio: 22,
    reverseTorqueScale: 0.2,
    reverseMaxWheelSpeed: 30,
    drivetrainEfficiency: 0.92,
    launchRpm: 9000,
    shiftTime: 0.06,
    upshiftRpm: 11600,
    downshiftRpm: 7000,
  },
};
