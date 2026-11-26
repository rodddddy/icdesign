(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const ui = {
    modes: Array.from(document.querySelectorAll('.motor-page .mode-tab[data-motor-mode]')),
    recirculation: Array.from(document.querySelectorAll('.motor-page [data-motor-recirculation]')),
    supply: byId('motor-supply'), supplyValue: byId('motor-supply-value'),
    supplyField: byId('motor-supply-field'), supplyHint: byId('motor-supply-hint'),
    duty: byId('motor-duty'), dutyValue: byId('motor-duty-value'),
    dutyField: byId('motor-duty-field'), dutyHint: byId('motor-duty-hint'),
    frequency: byId('motor-frequency'), frequencyValue: byId('motor-frequency-value'),
    frequencyField: byId('motor-frequency-field'), frequencyHint: byId('motor-frequency-hint'),
    gateHint: byId('motor-gate-hint'), status: byId('motor-status'),
    schematic: byId('motor-schematic'),
    speed: byId('motor-speed'), current: byId('motor-current'), voltage: byId('motor-voltage'),
    emf: byId('motor-emf'), torque: byId('motor-torque'), power: byId('motor-power'),
    resistance: byId('motor-r'), resistanceField: byId('motor-r-field'), resistanceHint: byId('motor-r-hint'),
    inductance: byId('motor-l'), inductanceField: byId('motor-l-field'), inductanceHint: byId('motor-l-hint'),
    ke: byId('motor-ke'), keField: byId('motor-ke-field'), keHint: byId('motor-ke-hint'),
    kt: byId('motor-kt'), ktField: byId('motor-kt-field'), ktHint: byId('motor-kt-hint'),
    inertia: byId('motor-j'), inertiaField: byId('motor-j-field'), inertiaHint: byId('motor-j-hint'),
    load: byId('motor-load'), loadField: byId('motor-load-field'), loadHint: byId('motor-load-hint'),
    resetParams: byId('motor-reset-params'),
    window: byId('motor-window'), pause: byId('motor-pause'), restart: byId('motor-restart'),
    canvas: byId('motor-canvas'), scope: byId('motor-scope')
  };
  if (!ui.modes.length) return;

  const core = window.ICMotor;
  const drawer = window.ICMotorSchematic;
  const DT = 1e-6;
  const CAP = 131072;
  const AVERAGE_SAMPLES = 200;
  const ROTOR_SLOWDOWN = 0.01;

  const fields = [
    { key: 'supply', input: ui.supply, field: ui.supplyField, hint: ui.supplyHint, min: 1, max: 100, message: 'Enter 1–100 V.' },
    { key: 'frequency', input: ui.frequency, field: ui.frequencyField, hint: ui.frequencyHint, min: 1, max: 100, scale: 1e3, pwmOnly: true, message: 'Enter 1–100 kHz.' },
    { key: 'resistance', input: ui.resistance, field: ui.resistanceField, hint: ui.resistanceHint, min: 0.01, max: 10000, message: 'Enter 0.01–10000 Ω.' },
    { key: 'inductance', input: ui.inductance, field: ui.inductanceField, hint: ui.inductanceHint, min: 0.01, max: 1000, scale: 1e-3, message: 'Enter 0.01–1000 mH.' },
    { key: 'ke', input: ui.ke, field: ui.keField, hint: ui.keHint, min: 0.0001, max: 10, message: 'Enter 0.0001–10 V·s/rad.' },
    { key: 'kt', input: ui.kt, field: ui.ktField, hint: ui.ktHint, min: 0.0001, max: 10, message: 'Enter 0.0001–10 N·m/A.' },
    { key: 'inertia', input: ui.inertia, field: ui.inertiaField, hint: ui.inertiaHint, min: 1e-7, max: 10, message: 'Enter 1e-7–10 kg·m².' },
    { key: 'load', input: ui.load, field: ui.loadField, hint: ui.loadHint, min: 0, max: 1000, message: 'Enter 0–1000 N·m.' }
  ];

  const gateHints = {
    low: {
      forward: 'Q1 switches at D; Q2 conducts during the off-time; Q4 stays on and Q3 stays off.',
      reverse: 'Q3 switches at D; Q4 conducts during the off-time; Q2 stays on and Q1 stays off.',
      brake: 'Q2 and Q4 stay on, both motor terminals are pulled low, and the rotor brakes.',
      coast: 'All gates are off; the current freewheels through the body diodes.'
    },
    high: {
      forward: 'Q1 stays on; Q3 conducts during the off-time; Q4 switches at D and Q2 stays off.',
      reverse: 'Q3 stays on; Q1 conducts during the off-time; Q2 switches at D and Q4 stays off.',
      brake: 'Q2 and Q4 stay on, both motor terminals are pulled low, and the rotor brakes.',
      coast: 'All gates are off; the current freewheels through the body diodes.'
    }
  };
  const dutyHints = {
    pwm: 'PWM on-time for the switching pair.',
    off: 'Not used in brake or coast.'
  };

  let mode = 'forward';
  let paused = false;
  let running = false;
  let view = null;
  let motor = null;
  const params = { supply: 48, resistance: 10, inductance: 1e-3, ke: 0.045, kt: 0.045, inertia: 5e-5, load: 0.02 };
  const control = { mode: 'forward', duty: 0.5, pwmFrequency: 20000, recirculation: 'low' };
  const buffer = {
    vab: new Float32Array(CAP), current: new Float32Array(CAP),
    omega: new Float32Array(CAP), gates: new Uint8Array(CAP), head: 0, total: 0
  };
  let thetaDisplay = 0;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function setStatus(text, state) {
    ui.status.textContent = text;
    ui.status.dataset.state = state;
  }

  function placeholder(text) {
    ui.schematic.replaceChildren(element('p', 'motor-placeholder', text));
  }

  function isPwmMode() { return mode === 'forward' || mode === 'reverse'; }

  function validateField(field) {
    const raw = field.input.value.trim();
    const shown = raw === '' || field.input.validity.badInput ? NaN : Number(raw);
    field.valid = Number.isFinite(shown) && shown >= field.min && shown <= field.max;
    field.value = field.valid ? shown * (field.scale || 1) : NaN;
    return field.valid;
  }

  function paintField(field) {
    const active = !(field.pwmOnly && !isPwmMode());
    const invalid = !field.valid && active;
    field.input.classList.toggle('invalid', invalid);
    field.input.setAttribute('aria-invalid', String(invalid));
    field.field.classList.toggle('invalid', invalid);
    field.field.classList.toggle('inactive', !active);
    field.input.disabled = !active;
    field.hint.textContent = invalid ? field.message : '';
  }

  function validNow() {
    return fields.every(field => field.valid || (field.pwmOnly && !isPwmMode()));
  }

  function applyValues() {
    fields.forEach(field => {
      if (!field.valid) return;
      if (field.key === 'frequency') { control.pwmFrequency = field.value; return; }
      params[field.key] = field.value;
      if (motor) motor.params[field.key] = field.value;
    });
    control.duty = Number(ui.duty.value) / 100;
    ui.supplyValue.textContent = ui.supply.value + ' V';
    ui.frequencyValue.textContent = ui.frequency.value + ' kHz';
  }

  function updateStatus() {
    const valid = validNow();
    if (!valid) setStatus('Fix the highlighted values to resume.', 'invalid');
    else if (paused) setStatus('Paused.', 'paused');
    else setStatus('Running.', 'running');
    running = valid && !paused;
  }

  function setMode(next) {
    mode = ['forward', 'reverse', 'brake', 'coast'].includes(next) ? next : 'forward';
    control.mode = mode;
    ui.modes.forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.motorMode === mode)));
    ui.gateHint.textContent = gateHints[control.recirculation][mode];
    const pwm = isPwmMode();
    ui.duty.disabled = !pwm;
    ui.dutyField.classList.toggle('inactive', !pwm);
    ui.dutyHint.textContent = pwm ? dutyHints.pwm : dutyHints.off;
    fields.forEach(paintField);
    updateStatus();
  }

  function setRecirculation(next) {
    control.recirculation = next === 'high' ? 'high' : 'low';
    ui.recirculation.forEach(tab => {
      tab.setAttribute('aria-selected', String(tab.dataset.motorRecirculation === control.recirculation));
    });
    ui.gateHint.textContent = gateHints[control.recirculation][mode];
  }

  function validateAll() {
    fields.forEach(validateField);
    fields.forEach(paintField);
    applyValues();
    updateStatus();
  }

  function gateRoles(duty) {
    const d = Math.max(0, Math.min(1, duty));
    const pwm = d >= 1 ? 'on' : d <= 0 ? 'off' : 'pwm';
    const complement = d >= 1 ? 'off' : d <= 0 ? 'on' : 'comp';
    const highSide = control.recirculation === 'high';
    if (mode === 'reverse') {
      return highSide
        ? { q1: complement, q2: pwm, q3: 'on', q4: 'off' }
        : { q1: 'off', q2: 'on', q3: pwm, q4: complement };
    }
    if (mode === 'brake') return { q1: 'off', q2: 'on', q3: 'off', q4: 'on' };
    if (mode === 'coast') return { q1: 'off', q2: 'off', q3: 'off', q4: 'off' };
    return highSide
      ? { q1: 'on', q2: 'off', q3: complement, q4: pwm }
      : { q1: pwm, q2: complement, q3: 'off', q4: 'on' };
  }

  function verifyControls() {
    const names = ['forward', 'reverse', 'brake', 'coast'];
    if (!names.includes(mode)) mode = 'forward';
    if (!(control.duty >= 0 && control.duty <= 1)) control.duty = 0.5;
    if (!(control.pwmFrequency > 0)) control.pwmFrequency = 20000;
    if (control.recirculation !== 'high') control.recirculation = 'low';
  }

  function record() {
    const index = buffer.head;
    buffer.vab[index] = motor.vab;
    buffer.current[index] = motor.i;
    buffer.omega[index] = motor.omega;
    buffer.gates[index] = motor.gates;
    buffer.head = (index + 1) % CAP;
    buffer.total++;
  }

  function restart() {
    verifyControls();
    motor = core.createMotor({ ...params });
    buffer.head = 0;
    buffer.total = 0;
    thetaDisplay = 0;
    updateStatus();
  }

  function sampleIndex(base, k) {
    const index = base + k;
    return index >= CAP ? index - CAP : index;
  }

  function updateReadouts() {
    const count = Math.min(buffer.total, AVERAGE_SAMPLES);
    let voltage = 0, current = 0;
    if (count > 0) {
      const base = (buffer.head - count + CAP * 2) % CAP;
      for (let k = 0; k < count; k++) {
        const index = sampleIndex(base, k);
        voltage += buffer.vab[index];
        current += buffer.current[index];
      }
      voltage /= count;
      current /= count;
    }
    const speed = motor ? motor.omega : 0;
    const backEmf = (params.ke || 0) * speed;
    const torque = (params.kt || 0) * current;
    const number = (value, digits) => {
      if (!Number.isFinite(value)) return '—';
      const rounded = Math.abs(value) < 0.5 * Math.pow(10, -digits) ? 0 : value;
      return (rounded < 0 ? '−' : '') + Math.abs(rounded).toFixed(digits);
    };
    ui.speed.textContent = number(speed * 60 / (2 * Math.PI), 0) + ' rpm';
    ui.current.textContent = number(current, 2) + ' A';
    ui.voltage.textContent = number(voltage, 2) + ' V';
    ui.emf.textContent = number(backEmf, 2) + ' V';
    ui.torque.textContent = number(torque, 3) + ' N·m';
    ui.power.textContent = number(speed * torque, 2) + ' W';
  }

  function updateView() {
    if (!view || !motor) return;
    view.update({
      roles: gateRoles(control.duty),
      mode, current: motor.i, theta: thetaDisplay, supply: params.supply
    });
  }

  const canvas = ui.canvas;
  const context = canvas ? canvas.getContext('2d') : null;
  let canvasWidth = 0, canvasHeight = 0, pixelRatio = 0;
  const plot = { left: 50, right: 14, top: 14, bottom: 24 };
  const PALETTE = {
    grid: 'rgba(139,155,180,0.14)', axis: 'rgba(139,155,180,0.35)', muted: '#8b9bb4',
    accent: '#22d3ee', violet: '#a78bfa', ok: '#34d399', text: '#e2e8f0'
  };
  const MONO = 'ui-monospace, Consolas, monospace';

  function resizeCanvas() {
    if (!canvas || !context) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(260, Math.floor(rect.width));
    const height = Math.max(220, Math.floor(rect.height || 300));
    if (width === canvasWidth && height === canvasHeight && ratio === pixelRatio) return;
    canvasWidth = width;
    canvasHeight = height;
    pixelRatio = ratio;
    canvas.width = Math.floor(width * ratio);
    canvas.height = Math.floor(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function niceCeil(value) {
    if (!(value > 0)) return 1;
    const power = Math.pow(10, Math.floor(Math.log10(value)));
    const mantissa = value / power;
    const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    const step = steps.find(item => mantissa <= item + 1e-9) || 10;
    return step * power;
  }

  function rangeText(value, unit) {
    return '±' + Number(value.toPrecision(2)) + ' ' + unit;
  }

  function windowSamples(seconds) {
    return Math.min(buffer.total, Math.round(seconds / DT));
  }

  function drawScope() {
    if (!context) return;
    resizeCanvas();
    const width = canvasWidth, height = canvasHeight;
    context.clearRect(0, 0, width, height);
    const right = width - plot.right;
    const plotWidth = Math.max(10, right - plot.left);
    const top = plot.top;
    const gateH = 20;
    const gap = 12;
    const analogTop = top + 4 * gateH + gap;
    const analogH = (height - plot.bottom - analogTop) / 3;
    const bottom = height - plot.bottom;
    const windowSeconds = Number(ui.window.value) || 0.002;

    context.font = '10px ' + MONO;
    context.textBaseline = 'middle';

    const ticks = [];
    const step = niceCeil(windowSeconds * 1000 / 5);
    for (let t = 0; t <= windowSeconds * 1000 + 1e-9; t += step) ticks.push(t);

    ticks.forEach(t => {
      const x = plot.left + (t / (windowSeconds * 1000)) * plotWidth;
      context.strokeStyle = PALETTE.grid;
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(x, top);
      context.lineTo(x, bottom);
      context.stroke();
      context.fillStyle = PALETTE.muted;
      context.textAlign = t === 0 ? 'left' : t + step > windowSeconds * 1000 + 1e-9 ? 'right' : 'center';
      const label = Number(t.toPrecision(3)) + (t + step > windowSeconds * 1000 + 1e-9 ? ' ms' : '');
      context.fillText(label, x, bottom + 11);
    });

    const count = windowSamples(windowSeconds);
    const base = count > 0 ? (buffer.head - count + CAP * 2) % CAP : 0;

    let maxVoltage = 0, maxCurrent = 0, maxSpeed = 0;
    for (let k = 0; k < count; k++) {
      const index = sampleIndex(base, k);
      maxVoltage = Math.max(maxVoltage, Math.abs(buffer.vab[index]));
      maxCurrent = Math.max(maxCurrent, Math.abs(buffer.current[index]));
      maxSpeed = Math.max(maxSpeed, Math.abs(buffer.omega[index]));
    }
    const lanes = [
      { label: 'V_AB', unit: 'V', key: 'vab', color: PALETTE.violet, range: niceCeil(Math.max(maxVoltage * 1.05, 5)) },
      { label: 'i', unit: 'A', key: 'current', color: PALETTE.accent, range: niceCeil(Math.max(maxCurrent * 1.05, 0.5)) },
      { label: 'ω', unit: 'rad/s', key: 'omega', color: PALETTE.ok, range: niceCeil(Math.max(maxSpeed * 1.05, 50)) }
    ];

    // Lane labels sit outside the plot clip so they never get cut off.
    context.fillStyle = PALETTE.muted;
    context.textAlign = 'right';
    ['G1', 'G2', 'G3', 'G4'].forEach((label, bit) => {
      context.fillText(label, plot.left - 8, top + bit * gateH + gateH / 2);
    });
    lanes.forEach((lane, laneIndex) => {
      context.fillText(lane.label, plot.left - 8, analogTop + laneIndex * analogH + analogH / 2);
    });

    context.save();
    context.beginPath();
    context.rect(plot.left, top, plotWidth, bottom - top);
    context.clip();

    // Gate lanes.
    const startBits = count > 0
      ? [(buffer.gates[sampleIndex(base, 0)] >> 0) & 1, (buffer.gates[sampleIndex(base, 0)] >> 1) & 1,
        (buffer.gates[sampleIndex(base, 0)] >> 2) & 1, (buffer.gates[sampleIndex(base, 0)] >> 3) & 1]
      : [0, 0, 0, 0];
    const edges = [[], [], [], []];
    if (count > 1) {
      let previous = startBits.slice();
      for (let k = 1; k < count; k++) {
        const state = buffer.gates[sampleIndex(base, k)];
        for (let bit = 0; bit < 4; bit++) {
          const value = (state >> bit) & 1;
          if (value !== previous[bit]) {
            edges[bit].push(k / count * plotWidth);
            previous[bit] = value;
          }
        }
      }
    }
    ['G1', 'G2', 'G3', 'G4'].forEach((label, bit) => {
      const laneTop = top + bit * gateH;
      const high = laneTop + 5, low = laneTop + gateH - 5;
      context.strokeStyle = PALETTE.accent;
      context.lineWidth = 1.2;
      context.beginPath();
      let level = startBits[bit] ? high : low;
      context.moveTo(plot.left, level);
      edges[bit].forEach(offset => {
        const x = plot.left + offset;
        context.lineTo(x, level);
        level = level === high ? low : high;
        context.lineTo(x, level);
      });
      context.lineTo(right, level);
      context.stroke();
    });

    // Analog lanes.
    lanes.forEach((lane, laneIndex) => {
      const laneTop = analogTop + laneIndex * analogH;
      const centre = laneTop + analogH / 2;
      const half = Math.max(4, (analogH - 10) / 2);
      const toY = value => centre - (value / lane.range) * half;
      context.fillStyle = PALETTE.muted;
      context.textAlign = 'right';
      context.fillText(rangeText(lane.range, lane.unit), right - 2, laneTop + 9);
      context.strokeStyle = PALETTE.axis;
      context.lineWidth = 1;
      context.setLineDash([3, 4]);
      context.beginPath();
      context.moveTo(plot.left, centre);
      context.lineTo(right, centre);
      context.stroke();
      context.setLineDash([]);
      context.strokeStyle = lane.color;
      context.lineWidth = 1.5;
      context.beginPath();
      if (count > 1) {
        if (count <= plotWidth) {
          for (let k = 0; k < count; k++) {
            const x = plot.left + (k / (count - 1)) * plotWidth;
            const y = toY(buffer[lane.key][sampleIndex(base, k)]);
            if (k === 0) context.moveTo(x, y); else context.lineTo(x, y);
          }
        } else {
          const mids = [];
          for (let column = 0; column < plotWidth; column++) {
            const first = Math.floor(column * count / plotWidth);
            const last = Math.max(first + 1, Math.floor((column + 1) * count / plotWidth));
            let low = Infinity, high = -Infinity;
            for (let k = first; k < last; k++) {
              const value = buffer[lane.key][sampleIndex(base, k)];
              if (value < low) low = value;
              if (value > high) high = value;
            }
            const x = plot.left + column + 0.5;
            context.moveTo(x, toY(high));
            context.lineTo(x, toY(low));
            mids.push([x, toY((low + high) / 2)]);
          }
          context.stroke();
          // Steady signals collapse to sub-pixel envelope bars, so a continuous
          // centreline keeps flat traces visible.
          context.beginPath();
          mids.forEach(([x, y], index) => index === 0 ? context.moveTo(x, y) : context.lineTo(x, y));
        }
        context.stroke();
      }
    });
    context.restore();
  }

  let lastTime = 0;
  let lastReadout = 0;

  function frame(now) {
    const elapsed = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0;
    lastTime = now;
    if (running && motor && elapsed > 0) {
      const steps = Math.min(Math.round(elapsed / DT), 50000);
      for (let step = 0; step < steps; step++) {
        core.step(motor, DT, control);
        record();
      }
      thetaDisplay = (thetaDisplay + motor.omega * steps * DT * ROTOR_SLOWDOWN) % (2 * Math.PI);
      if (now - lastReadout > 120) {
        updateReadouts();
        lastReadout = now;
      }
    }
    updateView();
    drawScope();
    window.requestAnimationFrame(frame);
  }

  function renderSchematic() {
    try {
      const rendered = drawer.render();
      ui.schematic.innerHTML = rendered.svg;
      const svg = ui.schematic.querySelector('svg');
      if (!svg) throw new Error('Schematic renderer returned no SVG element.');
      view = drawer.attach(svg);
    } catch (error) {
      view = null;
      placeholder('The schematic could not be loaded. Waveforms and readouts still work.');
      console.error('Motor schematic failed:', error);
    }
  }

  if (!core || typeof core.createMotor !== 'function' || typeof core.step !== 'function'
      || !drawer || typeof drawer.render !== 'function' || typeof drawer.attach !== 'function') {
    setStatus('The motor simulator is unavailable. Reload the page after all tool assets have loaded.', 'invalid');
    placeholder('The H-bridge cannot be drawn.');
    return;
  }

  restart();
  renderSchematic();
  validateAll();
  setMode('forward');
  updateReadouts();

  ui.modes.forEach(tab => tab.addEventListener('click', () => { setMode(tab.dataset.motorMode); }));
  ui.recirculation.forEach(tab => tab.addEventListener('click', () => { setRecirculation(tab.dataset.motorRecirculation); }));
  fields.forEach(field => {
    field.input.addEventListener('input', () => { validateField(field); paintField(field); applyValues(); updateStatus(); });
    field.input.addEventListener('change', () => {
      validateField(field); paintField(field); applyValues(); updateStatus();
    });
  });
  ui.duty.addEventListener('input', () => {
    control.duty = Number(ui.duty.value) / 100;
    ui.dutyValue.textContent = Math.round(control.duty * 100) + '%';
  });
  ui.resetParams.addEventListener('click', () => {
    ui.resistance.value = '10';
    ui.inductance.value = '1';
    ui.ke.value = '0.045';
    ui.kt.value = '0.045';
    ui.inertia.value = '0.00005';
    ui.load.value = '0.02';
    validateAll();
  });
  ui.pause.addEventListener('click', () => {
    paused = !paused;
    ui.pause.textContent = paused ? 'Resume' : 'Pause';
    ui.pause.setAttribute('aria-pressed', String(paused));
    updateStatus();
  });
  ui.restart.addEventListener('click', () => {
    restart();
    updateReadouts();
  });
  ui.window.addEventListener('change', () => { drawScope(); });
  if (typeof ResizeObserver === 'function' && ui.scope) {
    new ResizeObserver(() => { resizeCanvas(); drawScope(); }).observe(ui.scope);
  }

  window.requestAnimationFrame(frame);
})();
