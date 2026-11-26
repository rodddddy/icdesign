/* Brushed DC motor driven by a four-switch H-bridge: fixed-step electrical and mechanical model. */
(function () {
  'use strict';

  const DEFAULTS = {
    supply: 48,          // V, H-bridge bus
    resistance: 10,      // Ω, armature
    inductance: 1e-3,    // H
    ke: 0.045,           // V·s/rad, back-EMF constant
    kt: 0.045,           // N·m/A, torque constant (equal to ke in SI units)
    inertia: 5e-5,       // kg·m²
    friction: 1e-5,      // N·m·s/rad
    load: 0.02,          // N·m, constant load torque
    duty: 0.5,
    pwmFrequency: 20000,
    recirculation: 'low'
  };

  // Switch and body-diode non-idealities keep the waveforms realistic enough to read.
  const SWITCH_RDS = 0.05;
  const DIODE_DROP = 0.8;
  const GATES = { q1: 1, q2: 2, q3: 4, q4: 8 };
  const MODES = ['forward', 'reverse', 'brake', 'coast'];
  const RECIRCULATION = ['low', 'high'];

  function createMotor(overrides) {
    return {
      params: Object.assign({}, DEFAULTS, overrides),
      i: 0,
      omega: 0,
      theta: 0,
      time: 0,
      gates: 0,
      vab: 0,
      mode: 'forward'
    };
  }

  // Bit mask of the four high-side (odd) and low-side (even) switches.
  // During PWM off-time both low-side switches (Q2+Q4) or both high-side
  // switches (Q1+Q3) conduct, depending on the freewheel path.
  function gatesFor(mode, pwmOn, recirculation) {
    const highSide = recirculation === 'high';
    const offPair = highSide ? GATES.q1 | GATES.q3 : GATES.q2 | GATES.q4;
    switch (mode) {
      case 'reverse': return pwmOn ? GATES.q2 | GATES.q3 : offPair;
      case 'brake': return GATES.q2 | GATES.q4;
      case 'coast': return 0;
      default: return pwmOn ? GATES.q1 | GATES.q4 : offPair;
    }
  }

  function terminalVoltage(params, current, gates) {
    const highSideA = (gates & GATES.q1) !== 0;
    const lowSideA = (gates & GATES.q2) !== 0;
    const highSideB = (gates & GATES.q3) !== 0;
    const lowSideB = (gates & GATES.q4) !== 0;
    if (highSideA && lowSideB) return params.supply - 2 * SWITCH_RDS * current;
    if (highSideB && lowSideA) return -params.supply - 2 * SWITCH_RDS * current;
    return -2 * SWITCH_RDS * current;
  }

  function step(motor, dt, control) {
    const p = motor.params;
    const mode = MODES.includes(control.mode) ? control.mode : 'forward';
    const frequency = control.pwmFrequency ?? p.pwmFrequency;
    const duty = Math.max(0, Math.min(1, control.duty ?? p.duty));
    const on = frequency > 0 ? (motor.time * frequency) % 1 < duty : duty >= 1;
    const recirculation = RECIRCULATION.includes(control.recirculation) ? control.recirculation : p.recirculation;
    const gates = gatesFor(mode, on, recirculation);

    let vab;
    let integrate = true;
    if (mode === 'coast') {
      const emf = p.ke * motor.omega;
      const threshold = p.supply + 2 * DIODE_DROP;
      if (motor.i > 0) vab = -threshold;
      else if (motor.i < 0) vab = threshold;
      else if (emf > threshold) vab = threshold;
      else if (emf < -threshold) vab = -threshold;
      else { vab = emf; integrate = false; }
    } else {
      vab = terminalVoltage(p, motor.i, gates);
    }

    let current = motor.i;
    if (integrate) {
      current += dt * (vab - motor.i * p.resistance - p.ke * motor.omega) / p.inductance;
      // With every gate off the diodes stop conducting when the current reaches zero.
      if (mode === 'coast' && motor.i !== 0 && Math.sign(current) !== Math.sign(motor.i)) current = 0;
    }

    // The load acts as a constant opposing torque, and as static friction near
    // standstill so a too-weak drive cannot drag the rotor backwards.
    const electromagnetic = p.kt * current - p.friction * motor.omega;
    const speed = motor.omega;
    if (Math.abs(speed) > 1e-6) {
      const next = speed + dt * (electromagnetic - Math.sign(speed) * p.load) / p.inertia;
      const crossesZero = Math.sign(next) !== Math.sign(speed);
      motor.omega = crossesZero && Math.abs(electromagnetic) <= p.load ? 0 : next;
    } else {
      const excess = Math.abs(electromagnetic) - p.load;
      motor.omega = excess > 0 ? dt * Math.sign(electromagnetic) * excess / p.inertia : 0;
    }
    motor.theta += motor.omega * dt;
    motor.i = current;
    motor.vab = vab;
    motor.gates = gates;
    motor.mode = mode;
    motor.time += dt;
    return vab;
  }

  const api = { DEFAULTS, SWITCH_RDS, DIODE_DROP, GATES, MODES, RECIRCULATION, createMotor, step, gatesFor, terminalVoltage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof globalThis !== 'undefined') globalThis.ICMotor = api;
})();
