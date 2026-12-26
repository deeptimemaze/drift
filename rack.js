'use strict';
// ---------------------------------------------------------------- the rack: Play's Filters and Modular tabs
// Sound path: loop and sequencer (node.in) → high-pass → drive → crush → main filter (node.f) → echo, volume → pan → out.
// The modular synth's Out goes in at the high-pass too, so every effect, and the movement, apply to it.
// Loaded after app.js, which calls Rack.build() once there is sound, Rack.frame() every frame and Rack.gate() on each step.
const Rack = (() => {
  let n = null;   // the nodes, once there is sound

  // ------------------------------------------------ filters
  const hpHz = v => v <= 0 ? 10 : 20 * Math.pow(100, v);   // off, then 20 Hz to 2 kHz
  const FX = [   // id, label, min, max, step, start, shown as
    ['hp', 'High-pass', 0, 1, .001, 0, v => v <= 0 ? 'Off' : Math.round(hpHz(v)) + ' Hz'],
    ['res', 'Resonance', .5, 20, .1, 7, v => v.toFixed(1)],
    ['drive', 'Drive', 0, 1, .01, 0, v => v ? Math.round(v * 100) + '%' : 'Off'],
    ['bits', 'Bit crush', 2, 16, 1, 16, v => v >= 16 ? 'Off' : v + ' bits'],
    ['time', 'Echo time', .05, 1, .01, .31, v => v.toFixed(2) + ' s'],
    ['fb', 'Echo repeats', 0, .9, .01, .5, v => Math.round(v * 100) + '%'],
    ['pan', 'Pan', -1, 1, .01, 0, v => Math.abs(v) < .01 ? 'Centre' : (v < 0 ? 'L ' : 'R ') + Math.round(Math.abs(v) * 100)]];
  const keptFx = read('drift-fx', {}), fx = Object.fromEntries(FX.map(([k, , lo, hi, , d]) => [k, Number.isFinite(keptFx[k]) ? clamp(keptFx[k], lo, hi) : d]));
  const curve = f => { const c = new Float32Array(2048); for (let i = 0; i < 2048; i++) c[i] = f(i / 1023.5 - 1); return c; };
  function applyFx() {
    if (!n) return; const t = ac.currentTime;
    n.hp.frequency.setTargetAtTime(hpHz(fx.hp), t, .02); node.f.Q.setTargetAtTime(fx.res, t, .02);
    const k = 1 + fx.drive * 30; n.drive.curve = fx.drive > 0 ? curve(x => Math.tanh(k * x) / Math.tanh(k)) : null;
    const q = Math.pow(2, fx.bits - 1); n.crush.curve = fx.bits < 16 ? curve(x => Math.round(x * q) / q) : null;
    node.d.delayTime.setTargetAtTime(fx.time, t, .05); node.fb.gain.setTargetAtTime(fx.fb, t, .02); node.pan.pan.setTargetAtTime(fx.pan, t, .02);
  }
  function drawFx() {
    $('fxs').replaceChildren(...FX.map(([k, name, lo, hi, st, , show]) => {
      const i = el('input', {type: 'range', min: lo, max: hi, step: st, value: fx[k], id: 'fx-' + k}), o = el('output', {textContent: show(fx[k])});
      i.oninput = () => { fx[k] = +i.value; o.textContent = show(fx[k]); write('drift-fx', fx); applyFx(); };
      return el('label', {htmlFor: 'fx-' + k}, name, o, i);
    }));
  }
  $('fxreset').onclick = () => { for (const [k, , , , , d] of FX) fx[k] = d; write('drift-fx', fx); drawFx(); applyFx(); say('Filters are back to how they started.'); };

  // ------------------------------------------------ modular synth
  // Fixed modules. A cable goes from an output jack to an input jack; an input takes one cable, an output any number.
  // Gates (the sequencer's) only go to Env's Gate. Every other signal can go to any other input.
  const WAVES = ['sine', 'triangle', 'sawtooth', 'square'];
  const MODS = [
    {id: 'drift', name: 'Drift', outs: [['x', 'X'], ['y', 'Y'], ['turn', 'Turn'], ['shake', 'Shake'], ['aux', 'Aux']], aux: true},
    {id: 'seq', name: 'Seq gates', outs: [['clk', 'Clk'], ['ch1', '1'], ['ch2', '2'], ['ch3', '3'], ['ch4', '4']], gate: true},
    {id: 'vco1', name: 'VCO 1', knobs: [['f', 'Pitch', .5], ['fm', 'FM depth', .3]], wave: 'sawtooth', ins: [['fm', 'FM']], outs: [['out', 'Out']]},
    {id: 'vco2', name: 'VCO 2', knobs: [['f', 'Pitch', .58], ['fm', 'FM depth', .3]], wave: 'square', ins: [['fm', 'FM']], outs: [['out', 'Out']]},
    {id: 'lfo', name: 'LFO', knobs: [['f', 'Rate', .4]], wave: 'sine', outs: [['out', 'Out']]},
    {id: 'noise', name: 'Noise', outs: [['out', 'Out']]},
    {id: 'vcf', name: 'VCF', knobs: [['f', 'Cutoff', .6], ['q', 'Res', .2], ['mod', 'CV depth', .5]], ins: [['in', 'In'], ['cv', 'CV']], outs: [['out', 'Out']]},
    {id: 'vca', name: 'VCA', knobs: [['g', 'Level', .5]], ins: [['in', 'In'], ['cv', 'CV']], outs: [['out', 'Out']]},
    {id: 'env', name: 'Env', knobs: [['a', 'Attack', .1], ['d', 'Decay', .35]], ins: [['gate', 'Gate']], outs: [['out', 'Out']]},
    {id: 'in', name: 'Loop in', outs: [['out', 'Loop + seq']]},
    {id: 'out', name: 'Out', knobs: [['g', 'Level', .7]], ins: [['in', 'In']], meter: true}];
  const JACK = {};   // id → {mod, label, out, gate}
  for (const m of MODS) { for (const [k, l] of m.outs || []) JACK[m.id + '.' + k] = {mod: m, label: m.name + ' ' + l, out: true, gate: !!m.gate}; for (const [k, l] of m.ins || []) JACK[m.id + '.' + k] = {mod: m, label: m.name + ' ' + l, out: false, gate: k === 'gate'}; }
  // Knobs saved before version 2 of drift-mod had a lower pitch range and no FM depth, so they start fresh.
  const kept = read('drift-mod', {}), knob = {}, wave = {};
  for (const m of MODS) { for (const [k, , d] of m.knobs || []) { const v = kept.v === 2 ? kept.knobs?.[m.id + '.' + k] : undefined; knob[m.id + '.' + k] = Number.isFinite(v) ? clamp(v, 0, 1) : d; } if (m.wave) wave[m.id] = WAVES.includes(kept.waves?.[m.id]) ? kept.waves[m.id] : m.wave; }
  let aux = SRC.some(([k]) => k === kept.aux) ? kept.aux : 'loud';
  let cables = (Array.isArray(kept.cables) ? kept.cables : []).filter(c => Array.isArray(c) && JACK[c[0]]?.out && JACK[c[1]] && !JACK[c[1]].out && JACK[c[0]].gate === JACK[c[1]].gate);
  cables = cables.filter((c, i) => cables.findIndex(d => d[1] === c[1]) === i);
  const save = () => write('drift-mod', {v: 2, knobs: knob, waves: wave, aux, cables});
  const vcoHz = v => 55 * Math.pow(2, v * 6), lfoHz = v => .05 * Math.pow(2, v * 9), cutHz = v => 40 * Math.pow(2, v * 9);
  let o = {}, inp = {}, dry = true;   // output nodes, input nodes or params

  function setKnob(id) {
    if (!n) return; const v = knob[id], t = ac.currentTime, [m, k] = id.split('.');
    if (m === 'vco1' || m === 'vco2') { if (k === 'f') n[m].frequency.setTargetAtTime(vcoHz(v), t, .02); else inp[m + '.fm'].gain.setTargetAtTime(v * 1000, t, .02); }
    if (m === 'lfo') n.lfo.frequency.setTargetAtTime(lfoHz(v), t, .02);
    if (m === 'vcf') { if (k === 'f') n.vcf.frequency.setTargetAtTime(cutHz(v), t, .02); if (k === 'q') n.vcf.Q.setTargetAtTime(.5 + v * 19.5, t, .02); if (k === 'mod') inp['vcf.cv'].gain.setTargetAtTime(v * 5000, t, .02); }
    if (m === 'vca') n.vca.gain.setTargetAtTime(v, t, .02);
    if (m === 'out') n.out.gain.setTargetAtTime(v, t, .02);
  }
  function buildMod() {
    const cs = () => { const c = ac.createConstantSource(); c.offset.value = 0; c.start(); return c; }, gain = v => { const g = ac.createGain(); g.gain.value = v; return g; };
    for (const k of ['x', 'y', 'turn', 'shake', 'aux']) o['drift.' + k] = cs();
    for (const m of ['vco1', 'vco2']) { const s = n[m] = ac.createOscillator(), fm = gain(0), lv = gain(.5); s.type = wave[m]; fm.connect(s.frequency); s.connect(lv); s.start(); o[m + '.out'] = lv; inp[m + '.fm'] = fm; }
    n.lfo = ac.createOscillator(); n.lfo.type = wave.lfo; n.lfo.start(); o['lfo.out'] = n.lfo;
    const b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ns = ac.createBufferSource(); ns.buffer = b; ns.loop = true; ns.start(); o['noise.out'] = gain(.3); ns.connect(o['noise.out']);
    n.vcf = ac.createBiquadFilter(); n.vcf.type = 'lowpass'; inp['vcf.in'] = n.vcf; inp['vcf.cv'] = gain(0); inp['vcf.cv'].connect(n.vcf.frequency); o['vcf.out'] = n.vcf;
    n.vca = gain(0); inp['vca.in'] = n.vca; inp['vca.cv'] = n.vca.gain; o['vca.out'] = n.vca;
    n.env = cs(); o['env.out'] = n.env;
    o['in.out'] = node.in;
    n.out = gain(0); n.out.connect(n.hp); inp['out.in'] = n.out;
    n.meter = ac.createAnalyser(); n.meter.fftSize = 1024; n.out.connect(n.meter); n.buf = new Float32Array(1024);
    for (const id of Object.keys(knob)) setKnob(id);
    for (const c of cables) wire(c, true);
    dryPath();
  }
  function wire([a, b], on) {   // makes or breaks one cable in the sound graph
    if (!n || JACK[a].gate) return;
    try { on ? o[a].connect(inp[b]) : o[a].disconnect(inp[b]); } catch (e) {}
  }
  function dryPath() {   // the loop and sequencer go straight on, unless Loop in is patched into the synth
    const want = !cables.some(c => c[0] === 'in.out'); if (!n || want === dry) return; dry = want;
    want ? node.in.connect(n.hp) : node.in.disconnect(n.hp);
  }
  function gate(name, t) {   // a sequencer step at time t
    if (!n || !cables.some(c => c[0] === 'seq.' + name && c[1] === 'env.gate')) return;
    const p = n.env.offset, a = .002 + knob['env.a'] ** 2 * 2, d = .02 + knob['env.d'] ** 2 * 3;
    if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t); else { p.cancelScheduledValues(t); p.setValueAtTime(0, t); }
    p.linearRampToValueAtTime(1, t + a); p.setTargetAtTime(0, t + a, d / 4);
  }
  function frame() {   // Drift's movement as control voltages
    if (!n) return; const t = ac.currentTime;
    for (const k of ['x', 'y', 'turn', 'shake']) o['drift.' + k].offset.setTargetAtTime(M[k], t, .02);
    o['drift.aux'].offset.setTargetAtTime(M[aux] || 0, t, .02);
    const bar = $('modlvl'); if (bar && bar.offsetParent) { n.meter.getFloatTimeDomainData(n.buf); let pk = 0; for (const v of n.buf) pk = Math.max(pk, Math.abs(v)); bar.style.width = Math.min(100, pk * 100).toFixed(1) + '%'; }
  }

  // ------------------------------------------------ patching
  let pick = null;
  const jackEl = id => document.querySelector(`.jack[data-id="${id}"]`);
  function tap(id) {
    const j = JACK[id]; audio();
    if (!pick) {
      const has = cables.find(c => c[1] === id);
      if (!j.out && has) { cables = cables.filter(c => c !== has); wire(has, false); dryPath(); save(); drawCables(); say(`Cable from ${JACK[has[0]].label} to ${j.label} removed.`); return; }
      pick = id; jackEl(id).setAttribute('aria-pressed', 'true'); say(`${j.label}: now tap ${j.out ? 'an input' : 'an output'}.`); return;
    }
    const first = pick; pick = null; jackEl(first).setAttribute('aria-pressed', 'false');
    if (first === id) { say('Cable cancelled.'); return; }
    const [a, b] = JACK[first].out ? [first, id] : [id, first];
    if (!JACK[a].out || JACK[b].out) { say('A cable goes from an output to an input.'); return; }
    if (JACK[a].gate !== JACK[b].gate) { say(JACK[a].gate ? 'The sequencer’s gates only go to Env’s Gate.' : 'Env’s Gate only takes the sequencer’s gates.'); return; }
    const old = cables.find(c => c[1] === b); if (old) { cables = cables.filter(c => c !== old); wire(old, false); }
    const c = [a, b]; cables.push(c); wire(c, true); dryPath(); save(); drawCables();
    const depth = {'vco1.fm': 'vco1.fm', 'vco2.fm': 'vco2.fm', 'vcf.cv': 'vcf.mod'}[b];
    say(`${JACK[a].label} → ${JACK[b].label}.` + (cables.some(x => x[1] === 'out.in') ? '' : ' Nothing is heard until something goes to Out.') + (depth && !knob[depth] ? ` Turn up ${JACK[b].mod.name}’s depth to hear it.` : ''));
  }
  const COLOURS = ['#ff5b14', '#ecebe7', '#ffb000', '#8c8b86'];
  function drawCables() {
    const box = $('rack'), svg = $('cables'); if (!box.offsetParent) return;
    const r0 = box.getBoundingClientRect(), at = id => { const r = jackEl(id).getBoundingClientRect(); return [r.left - r0.left + box.scrollLeft + r.width / 2, r.top - r0.top + box.scrollTop + r.height / 2]; };
    svg.setAttribute('width', box.scrollWidth); svg.setAttribute('height', box.scrollHeight);
    svg.replaceChildren(...cables.map(([a, b], i) => {
      const [x1, y1] = at(a), [x2, y2] = at(b), sag = 30 + Math.abs(x2 - x1) * .2, p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', `M${x1},${y1} C${x1},${y1 + sag} ${x2},${y2 + sag} ${x2},${y2}`); p.setAttribute('stroke', COLOURS[i % COLOURS.length]); return p;
    }));
    for (const e of document.querySelectorAll('.jack')) e.classList.toggle('used', cables.some(c => c.includes(e.dataset.id)));
  }
  function drawMod() {
    const jack = id => { const j = JACK[id], b = el('button', {className: 'jack' + (j.out ? ' out' : '') + (j.gate ? ' gate' : '')}); b.dataset.id = id; b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', j.label + (j.out ? ' output' : ' input')); b.onclick = () => tap(id); return b; };
    const grid = el('div', {className: 'mods'}, ...MODS.map(m => {
      const kids = [el('h3', {textContent: m.name})];
      for (const [k, l] of m.knobs || []) { const id = m.id + '.' + k, i = el('input', {type: 'range', min: 0, max: 1, step: .005, value: knob[id]}); i.setAttribute('aria-label', m.name + ' ' + l); i.oninput = () => { audio(); knob[id] = +i.value; setKnob(id); save(); }; kids.push(el('label', {}, l, i)); }
      if (m.wave) { const s = el('select', {}, ...WAVES.map(w => el('option', {value: w, textContent: {sine: 'Sine', triangle: 'Triangle', sawtooth: 'Saw', square: 'Square'}[w]}))); s.value = wave[m.id]; s.setAttribute('aria-label', m.name + ' wave'); s.onchange = () => { wave[m.id] = s.value; if (n) n[m.id].type = s.value; save(); }; kids.push(s); }
      if (m.meter) kids.push(el('div', {className: 'lvl'}, el('i', {id: 'modlvl'})));
      if (m.aux) { const s = el('select', {}, ...SRC.filter(([k]) => App || !APP_ONLY.has(k)).map(([k, l]) => el('option', {value: k, textContent: l}))); s.value = aux; s.setAttribute('aria-label', 'Source for Aux'); s.onchange = () => { aux = s.value; save(); }; kids.push(el('label', {}, 'Aux', s)); }
      const row = list => list?.length ? el('div', {className: 'jacks'}, ...list.map(([k, l]) => el('span', {}, jack(m.id + '.' + k), el('small', {textContent: l})))) : '';
      kids.push(row(m.ins), row(m.outs));
      return el('div', {className: 'mod'}, ...kids);
    }));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.id = 'cables'; svg.setAttribute('aria-hidden', 'true');
    $('rack').replaceChildren(grid, svg); drawCables();
  }
  const STARTER = [['vco1.out', 'vcf.in'], ['vcf.out', 'vca.in'], ['vca.out', 'out.in'], ['lfo.out', 'vcf.cv'], ['seq.clk', 'env.gate'], ['env.out', 'vca.cv']];
  $('modstart').onclick = () => {
    audio(); for (const c of cables) wire(c, false); cables = STARTER.map(c => c.slice()); for (const c of cables) wire(c, true); dryPath(); save(); drawCables();
    say('Starter patch: VCO 1 → VCF → VCA → Out, the LFO sweeps the VCF, and each sequencer step opens the envelope. Turn the knobs; Play seq to hear the envelope.');
  };
  $('modclear').onclick = () => { for (const c of cables) wire(c, false); cables = []; dryPath(); save(); drawCables(); say('All cables removed.'); };

  // ------------------------------------------------ tabs on Play
  function stage(id) {
    for (const b of document.querySelectorAll('.stab')) b.setAttribute('aria-pressed', b.dataset.stage === id);
    for (const p of document.querySelectorAll('.stage > div')) p.hidden = p.id !== 'st-' + id;
    $('p-play').classList.toggle('mod', id === 'mod');   // Modular takes the whole page: the sound controls are hidden and the page scrolls
    if (id === 'mod') drawCables();
  }
  for (const b of document.querySelectorAll('.stab')) b.onclick = () => stage(b.dataset.stage);
  new ResizeObserver(() => drawCables()).observe($('rack'));

  function build() {
    n = {hp: ac.createBiquadFilter(), drive: ac.createWaveShaper(), crush: ac.createWaveShaper()}; n.hp.type = 'highpass'; n.hp.Q.value = .7;
    n.hp.connect(n.drive); n.drive.connect(n.crush); n.crush.connect(node.f); node.in.connect(n.hp); dry = true;
    buildMod(); applyFx();
  }
  drawFx(); drawMod(); stage('mon');
  return {build, frame, gate};
})();
