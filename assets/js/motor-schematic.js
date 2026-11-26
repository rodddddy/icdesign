(function () {
  'use strict';

  const FONT = 'Helvetica,Arial,sans-serif';
  const WIDTH = 520, HEIGHT = 420;
  const STUB = 10, CHX = 12, CHH = 14, GPX = 17, GPH = 11, GLX = 34, LEAD = 24;
  const RAIL_TOP = 44, RAIL_BOTTOM = 372, RAIL_LEFT = 120, RAIL_RIGHT = 400;
  const LEFT = 180, RIGHT = 340, MID_Y = 200, TOP_Y = 118, BOTTOM_Y = 282;
  const DIODE_X = 26;
  const color = { wire: '#b8c6da', device: '#e2e8f0', text: '#e2e8f0', muted: '#8b9bb4' };
  const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const attr = values => Object.entries(values).map(([key, value]) => key + '="' + escape(value) + '"').join(' ');
  const tag = (name, values, text) => '<' + name + ' ' + attr(values) + '>' + (text === undefined ? '' : text) + '</' + name + '>';

  function render() {
    const content = [];
    const line = (points, stroke = color.wire, width = 1.4, className) => {
      content.push(tag('polyline', {
        points: points.map(point => point.join(',')).join(' '), fill: 'none', stroke, 'stroke-width': width,
        'stroke-linecap': 'square', 'stroke-linejoin': 'miter', ...(className ? { class: className } : {})
      }));
    };
    const dot = (x, y) => content.push(tag('circle', { cx: x, cy: y, r: 2.6, fill: color.wire }));
    const text = (x, y, value, { anchor = 'start', size = 12, fill = color.text, italic = false, bold = true } = {}) =>
      content.push(tag('text', {
        x, y, fill, 'text-anchor': anchor, 'font-size': size, 'dominant-baseline': 'middle',
        ...(italic ? { 'font-style': 'italic' } : {}), ...(bold ? { 'font-weight': 600 } : {})
      }, escape(value)));

    const fet = (name, x, y, gateSide) => {
      const key = name.toLowerCase();
      const side = gateSide === 'right' ? 1 : -1;
      const X = offset => x + side * offset;
      const Xc = X(CHX), Xg = X(GPX), Xl = X(GLX);
      const diodeX = x - side * DIODE_X;
      content.push('<g ' + attr({ 'data-fet': key }) + '>');
      line([[x, y - LEAD], [x, y - STUB], [Xc, y - STUB]]);
      line([[x, y + LEAD], [x, y + STUB], [Xc, y + STUB]]);
      line([[Xc, y - CHH], [Xc, y + CHH]], color.device, 2.6, 'mos-plate');
      line([[Xg, y - GPH], [Xg, y + GPH]], color.device, 2.6, 'mos-plate');
      line([[Xl, y], [Xg, y]]);
      const tipX = X(2), baseX = X(9);
      content.push(tag('polygon', {
        points: [[tipX, y + STUB], [baseX, y + STUB - 3.5], [baseX, y + STUB + 3.5]].map(point => point.join(',')).join(' '),
        fill: color.device, class: 'mos-arrow'
      }));
      // The name sits just inside the body diode, clear of the drain-source lead.
      text(x - side * 34, y, name, { anchor: side === -1 ? 'start' : 'end', size: 10, fill: color.muted, italic: true });
      content.push('<g ' + attr({ 'data-diode': key }) + '>');
      line([[x, y - LEAD], [diodeX, y - LEAD], [diodeX, y - 14]]);
      line([[diodeX, y + 6], [diodeX, y + LEAD], [x, y + LEAD]]);
      content.push(tag('polygon', {
        points: [[diodeX, y - 14], [diodeX - 5, y + 6], [diodeX + 5, y + 6]].map(point => point.join(',')).join(' '),
        fill: color.device, class: 'diode-tri'
      }));
      line([[diodeX - 5, y - 14], [diodeX + 5, y - 14]], color.device, 2.2, 'diode-bar');
      content.push('</g>');
      content.push('</g>');
      dot(x, y - LEAD);
      dot(x, y + LEAD);
    };

    // Rails and supply.
    line([[RAIL_LEFT, RAIL_TOP], [RAIL_RIGHT, RAIL_TOP]], color.device, 3.5);
    line([[RAIL_LEFT, RAIL_BOTTOM], [RAIL_RIGHT, RAIL_BOTTOM]], color.device, 3.5);
    content.push('<text ' + attr({
      x: RAIL_RIGHT + 8, y: RAIL_TOP, fill: color.text, 'font-size': 12, 'font-style': 'italic',
      'font-weight': 600, 'dominant-baseline': 'middle', 'aria-label': 'Supply voltage'
    }) + '>V<tspan baseline-shift="sub" font-size="72%">S</tspan>'
      + '<tspan class="supply-value" data-supply-value> = 48 V</tspan></text>');
    // Ground at the centre of the lower rail.
    line([[260, RAIL_BOTTOM], [260, RAIL_BOTTOM + 5]], color.wire);
    [9, 6, 3].forEach((half, i) => line([[260 - half, RAIL_BOTTOM + 5 + i * 4], [260 + half, RAIL_BOTTOM + 5 + i * 4]], color.wire, 1.6));

    // Half-bridge legs. Q1/Q3 are high side, Q2/Q4 low side; all sources point down.
    fet('Q1', LEFT, TOP_Y, 'left');
    fet('Q2', LEFT, BOTTOM_Y, 'left');
    fet('Q3', RIGHT, TOP_Y, 'right');
    fet('Q4', RIGHT, BOTTOM_Y, 'right');
    line([[LEFT, RAIL_TOP], [LEFT, TOP_Y - LEAD]]);
    line([[LEFT, TOP_Y + LEAD], [LEFT, BOTTOM_Y - LEAD]]);
    line([[LEFT, BOTTOM_Y + LEAD], [LEFT, RAIL_BOTTOM]]);
    line([[RIGHT, RAIL_TOP], [RIGHT, TOP_Y - LEAD]]);
    line([[RIGHT, TOP_Y + LEAD], [RIGHT, BOTTOM_Y - LEAD]]);
    line([[RIGHT, BOTTOM_Y + LEAD], [RIGHT, RAIL_BOTTOM]]);
    dot(LEFT, RAIL_TOP); dot(RIGHT, RAIL_TOP); dot(LEFT, RAIL_BOTTOM); dot(RIGHT, RAIL_BOTTOM); dot(260, RAIL_BOTTOM);

    // Gate labels sit outside the bridge, one line per switch.
    [['q1', 'G1', LEFT, TOP_Y, 'end'], ['q2', 'G2', LEFT, BOTTOM_Y, 'end'],
      ['q3', 'G3', RIGHT, TOP_Y, 'start'], ['q4', 'G4', RIGHT, BOTTOM_Y, 'start']].forEach(([key, label, x, y, anchor]) => {
      const at = x + (anchor === 'end' ? -GLX - 6 : GLX + 6);
      content.push('<text ' + attr({
        x: at, y, fill: color.text, 'text-anchor': anchor, 'font-size': 11,
        'font-style': 'italic', 'font-weight': 600, 'dominant-baseline': 'middle', 'aria-label': label + ' gate'
      }) + '>' + escape(label) + ' = <tspan data-gate-value="' + key + '">0</tspan></text>');
    });

    // Motor between the midpoints.
    line([[LEFT, MID_Y], [216, MID_Y]]);
    line([[304, MID_Y], [RIGHT, MID_Y]]);
    dot(LEFT, MID_Y); dot(RIGHT, MID_Y);
    content.push(tag('circle', { cx: 260, cy: MID_Y, r: 44, fill: 'none', stroke: color.device, 'stroke-width': 1.4 }));
    content.push('<g ' + attr({ 'data-rotor': '', transform: 'rotate(0 260 200)' }) + '>'
      + tag('polyline', { points: '228,200 292,200', fill: 'none', stroke: color.device, 'stroke-width': 2 })
      + tag('circle', { cx: 228, cy: 200, r: 2.4, fill: color.device })
      + tag('circle', { cx: 292, cy: 200, r: 2.4, fill: color.device })
      + '</g>');
    content.push(tag('circle', { cx: 260, cy: MID_Y, r: 3, fill: color.device }));
    text(260, 266, 'M', { anchor: 'middle', size: 14, italic: true });
    text(198, 186, 'A', { anchor: 'middle', size: 10, fill: color.muted });
    text(322, 186, 'B', { anchor: 'middle', size: 10, fill: color.muted });

    // Current arrow above the motor: points right for positive A→B current.
    content.push('<g ' + attr({ 'data-current-arrow': '', transform: '' }) + '>'
      + tag('polyline', { points: '242,140 278,140', fill: 'none', stroke: color.muted, 'stroke-width': 1.4 })
      + tag('polygon', { points: '278,140 270,136 270,144', fill: color.muted })
      + '</g>');
    text(260, 126, 'i', { anchor: 'middle', size: 11, fill: color.muted, italic: true });

    const title = 'Four-switch H-bridge driving a brushed DC motor';
    const caption = 'Q1 and Q3 are the high-side switches; Q2 and Q4 are the low side. Each switch shows its body diode. '
      + 'Gate labels show the commanded role: 0 off, 1 on, D switching with the PWM duty, and 1−D the complementary switch. '
      + 'The rotor drawing is slowed so its direction stays visible.';
    const svg = '<svg ' + attr({
      xmlns: 'http://www.w3.org/2000/svg', width: WIDTH, height: HEIGHT, viewBox: '0 0 ' + WIDTH + ' ' + HEIGHT,
      role: 'img', 'aria-label': title, 'font-family': FONT
    }) + '>'
      + '<desc>' + escape(caption) + '</desc>'
      + tag('rect', { width: WIDTH, height: HEIGHT, fill: '#0d1322' })
      + content.join('')
      + '</svg>';
    return { svg, width: WIDTH, height: HEIGHT };
  }

  const ROLE_TEXT = { on: '1', off: '0', pwm: 'D', comp: '1−D' };
  const ROLE_CLASS = { on: 'gate-on', off: 'gate-off', pwm: 'gate-pwm', comp: 'gate-pwm' };

  function attach(svg) {
    const gateValues = new Map();
    svg.querySelectorAll('[data-gate-value]').forEach(node => gateValues.set(node.dataset.gateValue, node));
    const fets = new Map();
    svg.querySelectorAll('[data-fet]').forEach(node => fets.set(node.dataset.fet, node));
    const diodes = new Map();
    svg.querySelectorAll('[data-diode]').forEach(node => diodes.set(node.dataset.diode, node));
    const supply = svg.querySelector('[data-supply-value]');
    const rotor = svg.querySelector('[data-rotor]');
    const arrow = svg.querySelector('[data-current-arrow]');
    const finite = value => typeof value === 'number' && Number.isFinite(value);

    function update(state) {
      const roles = state.roles || {};
      gateValues.forEach((node, key) => {
        const role = roles[key];
        if (!ROLE_TEXT[role]) return;
        node.textContent = ROLE_TEXT[role];
        node.setAttribute('class', ROLE_CLASS[role]);
        const group = fets.get(key);
        if (group) {
          group.classList.toggle('on', role === 'on');
          group.classList.toggle('sw', role === 'pwm' || role === 'comp');
        }
      });
      const coasting = state.mode === 'coast' && finite(state.current) && Math.abs(state.current) > 1e-6;
      const conducting = coasting ? (state.current > 0 ? ['q2', 'q3'] : ['q1', 'q4']) : [];
      diodes.forEach((node, key) => node.classList.toggle('on', conducting.includes(key)));
      if (supply && finite(state.supply)) supply.textContent = ' = ' + Number(state.supply.toPrecision(4)) + ' V';
      if (rotor && finite(state.theta)) rotor.setAttribute('transform', 'rotate(' + Number((state.theta * 180 / Math.PI) % 360).toFixed(2) + ' 260 200)');
      if (arrow) {
        const negative = finite(state.current) && state.current < 0;
        arrow.setAttribute('transform', negative ? 'translate(520 0) scale(-1 1)' : '');
        arrow.setAttribute('opacity', finite(state.current) && Math.abs(state.current) < 1e-4 ? '0.35' : '1');
      }
    }

    return { update };
  }

  const api = { render, attach, WIDTH, HEIGHT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof globalThis !== 'undefined') globalThis.ICMotorSchematic = api;
})();
