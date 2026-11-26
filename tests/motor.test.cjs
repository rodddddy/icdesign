'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULTS, SWITCH_RDS, GATES, createMotor, step, gatesFor } = require('../assets/js/motor-core.js');

const control = (extra = {}) => ({ mode: 'forward', duty: 1, pwmFrequency: 20000, ...extra });

function run(motor, drive, seconds, dt = 1e-6) {
  const steps = Math.round(seconds / dt);
  for (let k = 0; k < steps; k++) step(motor, dt, drive);
  return motor;
}

// Steady state with the switch drop folded into the armature resistance.
function steadySpeed(duty, params = DEFAULTS) {
  const totalR = params.resistance + 2 * SWITCH_RDS;
  return (params.kt * duty * params.supply - params.load * totalR) / (params.kt * params.ke + params.friction * totalR);
}

test('defaults match the 48 V supply and the 1 mH / 10 Ω motor', () => {
  const motor = createMotor();
  assert.equal(motor.params.supply, 48);
  assert.equal(motor.params.inductance, 1e-3);
  assert.equal(motor.params.resistance, 10);
  assert.equal(motor.i, 0);
  assert.equal(motor.omega, 0);
  assert.equal(motor.time, 0);
});

test('gate masks follow the H-bridge drive states', () => {
  assert.equal(gatesFor('forward', true), GATES.q1 | GATES.q4);
  assert.equal(gatesFor('forward', false), GATES.q2 | GATES.q4);
  assert.equal(gatesFor('reverse', true), GATES.q2 | GATES.q3);
  assert.equal(gatesFor('reverse', false), GATES.q2 | GATES.q4);
  assert.equal(gatesFor('brake', true), GATES.q2 | GATES.q4);
  assert.equal(gatesFor('brake', false), GATES.q2 | GATES.q4);
  assert.equal(gatesFor('coast', true), 0);
});

test('high-side recirculation keeps both top switches on during the off-time', () => {
  assert.equal(gatesFor('forward', true, 'high'), GATES.q1 | GATES.q4);
  assert.equal(gatesFor('forward', false, 'high'), GATES.q1 | GATES.q3);
  assert.equal(gatesFor('reverse', true, 'high'), GATES.q2 | GATES.q3);
  assert.equal(gatesFor('reverse', false, 'high'), GATES.q1 | GATES.q3);
  assert.equal(gatesFor('brake', false, 'high'), GATES.q2 | GATES.q4);
  assert.equal(gatesFor('coast', true, 'high'), 0);
});

test('high-side recirculation reaches the same steady speed', () => {
  const low = run(createMotor(), control({ duty: 0.5 }), 1.5);
  const high = run(createMotor(), control({ duty: 0.5, recirculation: 'high' }), 1.5);
  assert.ok(Math.abs(high.omega - low.omega) / low.omega < 0.02, high.omega + ' vs ' + low.omega);
  let sawHighOff = false;
  for (let k = 0; k < 20000; k++) {
    step(high, 1e-6, control({ duty: 0.5, recirculation: 'high' }));
    if (high.gates === (GATES.q1 | GATES.q3)) sawHighOff = true;
  }
  assert.ok(sawHighOff, 'off-time uses Q1 + Q3');
  assert.ok(Math.abs(high.i) < 2);
});

test('high-side recirculation reverses the motor like the low-side path', () => {
  const low = run(createMotor(), control({ mode: 'reverse', duty: 0.5 }), 1.5);
  const high = run(createMotor(), control({ mode: 'reverse', duty: 0.5, recirculation: 'high' }), 1.5);
  assert.ok(high.omega < 0);
  assert.ok(Math.abs(high.omega - low.omega) / Math.abs(low.omega) < 0.02, high.omega + ' vs ' + low.omega);
});

test('full duty settles near the back-EMF-limited no-load speed', () => {
  const motor = run(createMotor(), control(), 1.5);
  const expected = steadySpeed(1);
  assert.ok(Math.abs(motor.omega - expected) / expected < 0.02, motor.omega + ' vs ' + expected);
  const expectedCurrent = (DEFAULTS.supply - DEFAULTS.ke * motor.omega) / (DEFAULTS.resistance + 2 * SWITCH_RDS);
  assert.ok(Math.abs(motor.i - expectedCurrent) < 0.03);
  assert.equal(motor.gates, GATES.q1 | GATES.q4);
});

test('half duty halves the average voltage and the steady speed', () => {
  const motor = run(createMotor(), control({ duty: 0.5 }), 1.5);
  const expected = steadySpeed(0.5);
  assert.ok(Math.abs(motor.omega - expected) / expected < 0.02, motor.omega + ' vs ' + expected);
  assert.ok(motor.omega < steadySpeed(1) * 0.55);
});

test('reverse drive spins the motor the other way', () => {
  const motor = run(createMotor(), control({ mode: 'reverse' }), 1.5);
  assert.ok(Math.abs(motor.omega + steadySpeed(1)) / steadySpeed(1) < 0.02);
  assert.ok(motor.i < -0.5);
});

test('a load above the stall torque holds the rotor still at the stall current', () => {
  const motor = run(createMotor({ load: 10 }), control(), 0.2);
  assert.equal(motor.omega, 0);
  const stall = DEFAULTS.supply / (DEFAULTS.resistance + 2 * SWITCH_RDS);
  assert.ok(Math.abs(motor.i - stall) < 0.05, motor.i + ' vs ' + stall);
});

test('zero duty on a stopped rotor neither spins nor draws current', () => {
  const motor = run(createMotor(), control({ duty: 0 }), 0.2);
  assert.equal(motor.omega, 0);
  assert.ok(Math.abs(motor.i) < 1e-12);
  assert.equal(motor.gates, GATES.q2 | GATES.q4);
});

test('brake brings a spinning motor to rest', () => {
  const motor = run(createMotor(), control(), 0.5);
  assert.ok(motor.omega > 700);
  run(motor, control({ mode: 'brake' }), 1.5);
  assert.ok(Math.abs(motor.omega) < 0.5, 'rotor stopped');
  assert.ok(Math.abs(motor.i) < 0.01, 'armature current decayed');
});

test('coast keeps the rotor turning while the current decays to zero', () => {
  const motor = run(createMotor(), control(), 0.5);
  const before = motor.omega;
  run(motor, control({ mode: 'coast' }), 0.3);
  assert.ok(Math.abs(motor.i) < 1e-6, 'diodes stop conducting at zero current');
  assert.ok(motor.omega > before * 0.6, 'coasting keeps most of the speed');
  assert.equal(motor.gates, 0);
});

test('coast leaves the terminals floating at the back-EMF once the current is zero', () => {
  const motor = run(createMotor(), control(), 0.5);
  run(motor, control({ mode: 'coast' }), 0.6);
  assert.equal(motor.i, 0);
  const emfBefore = DEFAULTS.ke * motor.omega;
  const vab = step(motor, 1e-6, control({ mode: 'coast' }));
  assert.ok(Math.abs(vab - emfBefore) < 1e-9 * Math.max(1, emfBefore), vab + ' vs ' + emfBefore);
});

test('PWM frequency barely changes the steady speed', () => {
  const slow = run(createMotor(), control({ duty: 0.5, pwmFrequency: 5000 }), 1.5);
  const fast = run(createMotor(), control({ duty: 0.5, pwmFrequency: 20000 }), 1.5);
  assert.ok(Math.abs(slow.omega - fast.omega) / fast.omega < 0.01);
});

test('half duty keeps a bounded current ripple at 20 kHz', () => {
  const motor = run(createMotor(), control({ duty: 0.5 }), 1.5);
  let low = Infinity, high = -Infinity, sum = 0;
  for (let k = 0; k < 20000; k++) {
    step(motor, 1e-6, control({ duty: 0.5 }));
    low = Math.min(low, motor.i);
    high = Math.max(high, motor.i);
    sum += motor.i;
  }
  assert.ok(high - low > 0.15 && high - low < 1.5, 'ripple ' + (high - low));
  const expectedCurrent = (0.5 * DEFAULTS.supply - DEFAULTS.ke * motor.omega) / (DEFAULTS.resistance + 2 * SWITCH_RDS);
  assert.ok(Math.abs(sum / 20000 - expectedCurrent) < 0.05);
});

test('time advances with every step', () => {
  const motor = createMotor();
  run(motor, control(), 1e-3);
  assert.ok(Math.abs(motor.time - 1e-3) < 1e-12);
});
