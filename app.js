'use strict';
const $ = i => document.getElementById(i), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), say = t => { $('msg').textContent = t; };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
// Inside the Android app, DriftNative is a message channel to the phone's own code. In a browser it does not exist.
const App = (() => {
  const ch = window.DriftNative; if (!ch) return null;
  const wait = new Map(); let n = 0;
  ch.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.values) { for (const k of Object.keys(m.values)) if (sur[k] && Number.isFinite(+m.values[k])) live[k] = feel(k, +m.values[k]); }   // raw readings, in each source's unit
    else if (wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
  };
  const ask = o => new Promise(ok => { const id = ++n; wait.set(id, ok); ch.postMessage(JSON.stringify({...o, id})); });
  const part = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(b); });
  return {
    ask, tell: o => ch.postMessage(JSON.stringify(o)),
    async save(name, blob) {   // in pieces, so a long take doesn't have to pass at once
      const f = await ask({do: 'save-begin', name, mime: blob.type || 'application/octet-stream'}); if (!f.ok) return f;
      for (let i = 0; i < blob.size; i += 786432) { const r = await ask({do: 'save-part', file: f.file, data: await part(blob.slice(i, i + 786432))}); if (!r.ok) return r; }
      return ask({do: 'save-end', file: f.file});
    }
  };
})();
const settingsPlace = App ? 'Android settings, under Apps, Drift, Permissions' : 'Chrome, under Site settings';
const stamp = (d = new Date()) => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`; };

// ---------------------------------------------------------------- pages
const go = page => {
  for (const b of document.querySelectorAll('nav button')) { const on = b.dataset.page === page; b.toggleAttribute('aria-current', on); if (on) b.setAttribute('aria-current', 'page'); }
  for (const x of document.querySelectorAll('.page')) x.classList.toggle('on', x.id === 'p-' + page);
  scrollTo({top: 0});
};
for (const b of document.querySelectorAll('nav button')) b.onclick = () => go(b.dataset.page);

// ---------------------------------------------------------------- storage on this phone
// items: takes, recorded sounds and kept music files. kv: the Dropbox sign-in.
const DB = (() => {
  const open = new Promise((ok, no) => { const r = indexedDB.open('drift', 1); r.onupgradeneeded = () => { r.result.createObjectStore('items'); r.result.createObjectStore('kv'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  open.catch(() => {});
  const tx = async (s, mode, f) => { const d = await open; return new Promise((ok, no) => { const t = d.transaction(s, mode), q = f(t.objectStore(s)); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); };
  return {get: (s, k) => tx(s, 'readonly', o => o.get(k)), all: s => tx(s, 'readonly', o => o.getAll()), set: (s, k, v) => tx(s, 'readwrite', o => o.put(v, k)), del: (s, k) => tx(s, 'readwrite', o => o.delete(k))};
})();

// ---------------------------------------------------------------- sources, targets, settings
// Hand sources go from -1 to 1 (shake: 0 to 1). Surroundings go from 0 to 1.
const SRC = [['x', 'Tilt sideways'], ['y', 'Tilt forward'], ['turn', 'Turn'], ['shake', 'Shake'], ['loud', 'Loudness'], ['travel', 'Travel speed'], ['away', 'Distance'], ['net', 'Connection'], ['bt', 'Bluetooth'], ['wifi', 'Wi-Fi'], ['cell', 'Mobile signal'], ['mag', 'Magnetic field'], ['air', 'Air pressure'], ['light', 'Light']];
const TWO_WAY = new Set(['x', 'y', 'turn']), AROUND = new Set(['loud', 'travel', 'away', 'net', 'bt', 'wifi', 'cell', 'mag', 'air', 'light']);
const DST = [['filter', 'Filter'], ['speed', 'Speed'], ['echo', 'Echo'], ['volume', 'Volume']];
const BASE = {filter: .6, speed: .5, echo: .15, volume: .8};
const PLACE = {loud: ['filter', .5], travel: ['speed', .3], away: ['echo', .6], net: ['none', .5], bt: ['filter', .4], wifi: ['echo', .5], cell: ['speed', .3], mag: ['echo', .5], air: ['speed', .3], light: ['filter', .4]};
const BUILTIN = {
  Wah: {base: {...BASE, filter: .45}, wire: {...PLACE, x: ['filter', .8], y: ['filter', .5], turn: ['none', .5], shake: ['echo', .6]}},
  Tape: {base: BASE, wire: {...PLACE, x: ['speed', .6], y: ['filter', .7], turn: ['none', .5], shake: ['speed', -.7]}},
  Cave: {base: {...BASE, echo: .5}, wire: {...PLACE, x: ['filter', .6], y: ['echo', .9], turn: ['speed', .3], shake: ['volume', -.8]}},
  Walk: {base: {...BASE, filter: .3}, wire: {x: ['none', .5], y: ['none', .5], turn: ['filter', .3], shake: ['echo', .4], loud: ['filter', .7], travel: ['speed', .4], away: ['echo', .8], net: ['volume', .2]}}
};
const copy = o => JSON.parse(JSON.stringify(o));
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const tidy = o => { // keeps only values the app knows, so an old or edited settings file can't break it
  const s = copy(BUILTIN.Tape), names = new Set(['none', ...DST.map(d => d[0])]);
  for (const [k] of DST) if (Number.isFinite(o?.base?.[k])) s.base[k] = clamp(o.base[k], 0, 1);
  for (const [k] of SRC) { const w = o?.wire?.[k]; if (Array.isArray(w) && names.has(w[0]) && Number.isFinite(w[1])) s.wire[k] = [w[0], clamp(w[1], -1, 1)]; }
  return s;
};
let S = tidy(read('drift-now', BUILTIN.Tape));

// What counts as 0 and 1 (-1 and 1 for two-way sources) for each source, in its own unit. Tunable on Map.
// Low can be above high, which reverses a source. Light is scaled on a log scale, travel speed through a square root.
const RANGE = {x: [-45, 45, '°'], y: [-45, 45, '°'], turn: [-90, 90, '°'], shake: [2, 16, 'm/s²'], loud: [-60, -15, 'dB'], travel: [0, 14, 'm/s'], away: [0, 500, 'm'], net: [0, 10, 'Mbit/s'],
  bt: [-100, -40, 'dBm'], wifi: [-90, -30, 'dBm'], cell: [-120, -70, 'dBm'], mag: [20, 100, 'µT'], air: [-1, 1, 'hPa'], light: [1, 10000, 'lux']};
const tidyRanges = o => Object.fromEntries(SRC.map(([k]) => { const r = o?.[k]; return [k, Array.isArray(r) && Number.isFinite(r[0]) && Number.isFinite(r[1]) && r[0] !== r[1] ? [r[0], r[1]] : RANGE[k].slice(0, 2)]; }));
let ranges = tidyRanges(read('drift-ranges', {}));
const meas = {};   // the latest raw reading of each source
const lg = v => Math.log10(Math.max(0, v) + 1);
function feel(k, v) {   // a raw reading → the source's value
  meas[k] = v; const [lo, hi] = ranges[k], L = k === 'light';
  const t = clamp(((L ? lg(v) : v) - (L ? lg(lo) : lo)) / ((L ? lg(hi) : hi) - (L ? lg(lo) : lo)) || 0, 0, 1);
  return TWO_WAY.has(k) ? t * 2 - 1 : k === 'travel' ? Math.sqrt(t) : t;
}
let mine = read('drift-settings', {});   // name → {ts, base, wire} or {ts, del: true}
const keepNow = () => write('drift-now', S);

// ---------------------------------------------------------------- sound engine
let ac, ready, node = {}, raw = null, rate = 44100, src = null, playing = false, reverse = false;
let opened = null;   // the music file that is open but not kept yet
function audio() {
  if (ac) { ac.resume(); return ready; }
  ac = new AudioContext({latencyHint: 'interactive'});
  const f = node.f = ac.createBiquadFilter(), d = ac.createDelay(1), fb = ac.createGain(), w = node.w = ac.createGain(), v = node.v = ac.createGain(), c = node.out = ac.createDynamicsCompressor();
  f.type = 'lowpass'; f.Q.value = 7; d.delayTime.value = .31; fb.gain.value = .5; w.gain.value = 0;
  c.threshold.value = -8; c.ratio.value = 12; c.attack.value = .003;
  node.d = d; node.fb = fb; node.in = ac.createGain(); node.pan = ac.createStereoPanner();
  f.connect(v); f.connect(w); w.connect(d); d.connect(fb); fb.connect(d); d.connect(v); v.connect(node.pan); node.pan.connect(c); c.connect(ac.destination);
  if (typeof Rack === 'object') Rack.build(); else node.in.connect(f);   // the loop and the sequencer go in at node.in
  return ready = ac.audioWorklet.addModule('capture.js');
}
function demo() {
  rate = 44100; const n = rate * 4, a = new Float32Array(n);
  [[0, 220], [.5, 329.63], [1, 277.18], [1.5, 440], [2, 220], [2.5, 369.99], [3, 329.63], [3.5, 554.37]].forEach(([t, h]) => {
    for (let i = 0; i < rate * 1.6; i++) {
      const s = i / rate, k = (Math.floor(t * rate) + i) % n, e = Math.min(1, s * 150) * Math.exp(-s * 3.2), p = 2 * Math.PI * h * s;
      a[k] += .2 * e * (Math.sin(p) + .5 * Math.sin(p * 2.003) * Math.exp(-s * 3) + .35 * Math.sin(p * 3.01) * Math.exp(-s * 5) + .25 * Math.sin(p / 2));
    }
  });
  raw = a; setSound('Demo sound');
}
const dur = () => raw.length / rate, MIN = .05, maxLen = () => Math.max(MIN, Math.min(30, dur()));
const loopLen = () => MIN * Math.pow(maxLen() / MIN, +$('tl').value);
const loopStart = () => Math.min(+$('t0').value * dur(), Math.max(0, dur() - loopLen()));
function slice() {
  const a = Math.floor(loopStart() * rate), s = raw.slice(a, a + Math.max(64, Math.floor(loopLen() * rate))), e = Math.min(Math.floor(rate * .004), s.length >> 2);
  if (reverse) s.reverse();
  for (let i = 0; i < e; i++) { s[i] *= i / e; s[s.length - 1 - i] *= i / e; }
  return s;
}
function stopSrc() { if (src) { try { src.stop(); } catch (e) {} src.disconnect(); src = null; } }
function start() {
  audio(); stopSrc(); const s = slice(), b = ac.createBuffer(1, s.length, rate); b.copyToChannel(s, 0);
  src = ac.createBufferSource(); src.buffer = b; src.loop = true; src.connect(node.in); apply(true); src.start();
  playing = true; $('play').textContent = 'Stop loop'; $('play').setAttribute('aria-pressed', 'true'); awake();
}
function stop() { stopSrc(); playing = false; $('play').textContent = 'Play loop'; $('play').setAttribute('aria-pressed', 'false'); awake(); }
const again = () => { wave(); if (playing) start(); };
function setSound(name, long) {
  $('sname').textContent = name; $('t0').value = 0;
  $('tl').value = long && dur() > 12 ? Math.log(8 / MIN) / Math.log(maxLen() / MIN) : 1;
  opened = null; $('keep').hidden = true; again();
}
// Keeps the screen on while something plays or records.
let lock = null;
async function awake() {
  const want = playing || !!micRec || Seq.on;
  if (App) { App.tell({do: 'awake', on: want}); return; }   // the browser's wake lock does not work inside an app
  try { if (want && !lock && !document.hidden) { lock = await navigator.wakeLock.request('screen'); lock.onrelease = () => { lock = null; }; } else if (!want && lock) await lock.release(); } catch (e) {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) awake(); });

function capture(from) {
  const w = new AudioWorkletNode(ac, 'drift-capture', {numberOfOutputs: 1}), parts = [];
  let end; const done = new Promise(r => { end = r; });
  w.port.onmessage = e => { if (e.data === 'end') end(); else parts.push(e.data); };
  from.connect(w); w.connect(ac.destination);   // it outputs silence; the connection keeps it running
  return async () => {
    w.port.postMessage('stop'); await Promise.race([done, new Promise(r => setTimeout(r, 800))]);
    from.disconnect(w); w.disconnect();
    return [0, 1].map(c => { const o = new Float32Array(parts.reduce((n, p) => n + p[c].length, 0)); let k = 0; for (const p of parts) { o.set(p[c], k); k += p[c].length; } return o; });
  };
}

// ---------------------------------------------------------------- movement
const zeros = () => Object.fromEntries(SRC.map(([k]) => [k, 0]));
const M = zeros(), live = zeros(), ang = {x: 0, y: 0, a: null};
let zero = null, gotMotion = false, listening = false, drag = false, replay = null;
const norm = d => ((d + 540) % 360 + 360) % 360 - 180;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);   // iOS reports gravity with the opposite sign
function onMotion(e) {
  const g = e.accelerationIncludingGravity; if (!g || g.x == null) return;
  const k = ios ? -1 : 1, D = 180 / Math.PI;
  ang.x = Math.atan2(-g.x * k, Math.hypot(g.y, g.z)) * D; ang.y = -Math.atan2(g.y * k, Math.hypot(g.x, g.z)) * D;
  const a = e.acceleration; if (a && a.x != null) live.shake = Math.max(live.shake, feel('shake', Math.hypot(a.x, a.y, a.z)));
  if (!gotMotion) { gotMotion = true; zero = {...ang}; motionUI(); say('Movement is on. Tilt, turn or shake the phone.'); }
  if (!drag) { live.x = feel('x', ang.x - zero.x); live.y = feel('y', ang.y - zero.y); }
}
function onTurn(e) { if (e.alpha == null) return; ang.a = e.alpha; if (zero) { zero.a ??= e.alpha; live.turn = feel('turn', -norm(ang.a - zero.a)); } }
function motionUI() { $('motion').setAttribute('aria-pressed', gotMotion); $('centre').hidden = !gotMotion; }
$('motion').onclick = async () => {
  if (gotMotion) { removeEventListener('devicemotion', onMotion); removeEventListener('deviceorientation', onTurn); listening = gotMotion = false; zero = null; Object.assign(live, {x: 0, y: 0, turn: 0, shake: 0}); motionUI(); say('Movement is off. Drag the marker instead.'); return; }
  try { await window.DeviceMotionEvent?.requestPermission?.(); } catch (e) {}
  if (!listening) { addEventListener('devicemotion', onMotion); addEventListener('deviceorientation', onTurn); listening = true; }
  setTimeout(() => { if (!gotMotion) say(App ? 'No movement data arrived. You can still drag the marker.' : 'No movement data arrived. In Chrome, check Settings, Site settings, Motion sensors. You can still drag the marker.'); }, 1500);
};
$('centre').onclick = () => { zero = {...ang}; say('Centre set to how you are holding the phone now.'); };

// ---------------------------------------------------------------- surroundings (all opt in, nothing is sent anywhere)
const SUR = [
  {id: 'mic', keys: ['loud'], name: 'Loudness', note: 'Use wired headphones, or it hears itself.'},
  {id: 'gps', keys: ['travel', 'away'], name: 'Travel and distance', note: 'Your position is never saved.'},
  {id: 'net', keys: ['net'], name: 'Connection speed'},
  // Only in the Android app. Only the strength is kept: never names, addresses, networks or cells.
  {id: 'bt', keys: ['bt'], app: true, name: 'Bluetooth nearby', note: 'Names and addresses are never kept.'},
  {id: 'wifi', keys: ['wifi'], app: true, name: 'Wi-Fi signal'},
  {id: 'cell', keys: ['cell'], app: true, name: 'Mobile signal'},
  {id: 'mag', keys: ['mag'], app: true, name: 'Magnetic field', note: 'Metal, magnets and electronics change it.'},
  {id: 'air', keys: ['air'], app: true, name: 'Air pressure', note: 'It counts from now: going up raises it, about 8 metres per hPa.'},
  {id: 'light', keys: ['light'], app: true, name: 'Light'}].filter(s => !s.app || App);
const sur = {};
const toggle = (label, on) => { const b = el('button', {className: 'switch'}); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on); b.setAttribute('aria-label', label); return b; };
const metres = (a, b) => { const r = Math.PI / 180, x = (b.longitude - a.longitude) * r * Math.cos((a.latitude + b.latitude) / 2 * r), y = (b.latitude - a.latitude) * r; return Math.hypot(x, y) * 6371000; };
async function fromApp(kind) {
  const r = await App.ask({do: 'start', kind}); if (!r.ok) throw Object.assign(new Error(r.why), {app: true});
  return () => App.tell({do: 'stop', kind});
}
const surOn = {
  bt: () => fromApp('bt'), wifi: () => fromApp('wifi'), cell: () => fromApp('cell'), mag: () => fromApp('mag'), air: () => fromApp('air'), light: () => fromApp('light'),
  async mic() {
    await audio();
    const st = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}});
    const n = ac.createMediaStreamSource(st), an = ac.createAnalyser(), buf = new Float32Array(an.fftSize = 2048); n.connect(an);
    const t = setInterval(() => { an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v; live.loud = feel('loud', 20 * Math.log10(Math.sqrt(s / buf.length) + 1e-7)); }, 60);
    return () => { clearInterval(t); n.disconnect(); st.getTracks().forEach(x => x.stop()); };
  },
  gps: () => new Promise((ok, no) => {
    let home = null, prev = null;
    const id = navigator.geolocation.watchPosition(p => {
      const c = p.coords; ok(() => navigator.geolocation.clearWatch(id));
      if (c.accuracy > 60) return;
      let v = c.speed; if (v == null && prev) { const dt = (p.timestamp - prev.t) / 1000, d = metres(prev.c, c); v = dt > 0 && d > c.accuracy / 2 ? d / dt : 0; }
      home ??= c; prev = {c, t: p.timestamp};
      live.travel = feel('travel', Math.max(0, v || 0));   // 14 m/s, 50 km/h, is full by default; the root gives walking pace about a third
      live.away = feel('away', metres(home, c));
    }, e => { if (sur.gps && e.code !== 1) return; navigator.geolocation.clearWatch(id); no(e); }, {enableHighAccuracy: true, maximumAge: 2000, timeout: 30000});
  }),
  async net() {
    const c = navigator.connection; if (!c || c.downlink == null) throw new Error('none');
    const f = () => { live.net = feel('net', navigator.onLine ? c.downlink : 0); }; f();
    const t = setInterval(f, 2000); return () => clearInterval(t);
  }
};
$('sur').append(...SUR.map(s => {
  const b = toggle(s.name, false); b.id = 'u-' + s.id;
  b.onclick = async () => {
    if (sur[s.id]) { sur[s.id](); delete sur[s.id]; for (const k of s.keys) live[k] = 0; }
    else {
      b.disabled = true; b.setAttribute('aria-busy', 'true');
      try { sur[s.id] = await surOn[s.id](); say(s.name + ' on. Map shows what it changes.' + (s.note ? ' ' + s.note : '')); }
      catch (e) { say(e.app ? e.message : s.id === 'net' ? 'This browser does not share its connection speed.' : e.name === 'NotAllowedError' || e.code === 1 ? 'That was not allowed. You can change it in ' + settingsPlace + '.' : 'That is not available right now.'); }
      b.disabled = false; b.removeAttribute('aria-busy');
    }
    const on = !!sur[s.id]; b.setAttribute('aria-checked', on); for (const k of s.keys) $('r-' + k).hidden = !on;
  };
  return el('div', {className: 'sw'}, el('span', {textContent: s.name}), b);
}));

// ---------------------------------------------------------------- mapping, every frame
const val = {...BASE};
const hz = v => 90 * Math.pow(170, v), times = v => Math.pow(2, (v - .5) * 4);
function apply(now) {
  for (const [k] of DST) { let v = S.base[k]; for (const [s] of SRC) { const [t, a] = S.wire[s]; if (t === k) v += M[s] * a * (TWO_WAY.has(s) ? .6 : 1); } val[k] = clamp(v, 0, 1); }
  if (!ac) return; const t = ac.currentTime, q = now ? .001 : .03;
  node.f.frequency.setTargetAtTime(Math.min(hz(val.filter), ac.sampleRate / 2), t, q); node.w.gain.setTargetAtTime(val.echo * .95, t, q); node.v.gain.setTargetAtTime(val.volume * val.volume * 1.1, t, q);
  if (src) src.playbackRate.setTargetAtTime(times(val.speed), t, q);
  for (const h of Seq.last) if (h) h.s.playbackRate.setTargetAtTime(times(val.speed), t, q);
}

// ---------------------------------------------------------------- pad
const pad = $('pad'), pc = pad.getContext('2d'), trail = []; let PW = 0, PH = 0;
new ResizeObserver(() => { trail.length = 0; const r = devicePixelRatio || 1; PW = pad.clientWidth; PH = pad.clientHeight; pad.width = PW * r; pad.height = PH * r; pc.setTransform(r, 0, 0, r, 0, 0); }).observe(pad);
function drawPad() {
  if (!PW) return;
  const c = pc, cx = PW / 2, cy = PH / 2, R = Math.min(PW, PH) * .09, ax = PW / 2 - R - 12, ay = PH / 2 - R - 12;
  c.fillStyle = '#000'; c.fillRect(0, 0, PW, PH);
  c.strokeStyle = '#262626'; c.lineWidth = 1; c.beginPath();
  for (let i = 1; i < 8; i++) { const x = Math.round(PW * i / 8) + .5, y = Math.round(PH * i / 8) + .5; c.moveTo(x, 0); c.lineTo(x, PH); c.moveTo(0, y); c.lineTo(PW, y); }
  c.stroke();
  c.strokeStyle = '#5a5a5a'; c.beginPath(); c.moveTo(Math.round(cx) + .5, 0); c.lineTo(Math.round(cx) + .5, PH); c.moveTo(0, Math.round(cy) + .5); c.lineTo(PW, Math.round(cy) + .5); c.stroke();
  const x = cx + M.x * ax, y = cy - M.y * ay; trail.push([x, y]); if (trail.length > 40) trail.shift();
  c.strokeStyle = '#ff5b14'; c.lineCap = 'square';
  for (let i = 1; i < trail.length; i++) { c.globalAlpha = i / trail.length; c.lineWidth = 1 + i / trail.length * 3; c.beginPath(); c.moveTo(...trail[i - 1]); c.lineTo(...trail[i]); c.stroke(); }
  c.globalAlpha = 1; const r = R * (1 + M.shake * .5 + M.loud * .3);
  c.strokeStyle = '#ff5b14'; c.lineWidth = 1; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, PH); c.moveTo(0, y); c.lineTo(PW, y); c.globalAlpha = .35; c.stroke(); c.globalAlpha = 1;
  c.save(); c.translate(x, y); c.rotate(M.turn * Math.PI / 2);
  c.fillStyle = '#ff5b14'; c.fillRect(-r, -r, 2 * r, 2 * r); c.fillStyle = '#000'; c.fillRect(-r * .18, -r * .8, r * .36, r * .5); c.restore();
  c.font = '500 11px "IBM Plex Mono",ui-monospace,monospace'; c.fillStyle = '#8c8b86';
  const put = (t, right, yy) => { c.textAlign = right ? 'right' : 'left'; c.fillText(t.toUpperCase(), right ? PW - 10 : 10, yy); };
  put('Filter ' + Math.round(hz(val.filter)) + ' Hz', false, 18); put('Speed ' + times(val.speed).toFixed(2) + 'x', true, 18);
  put('Echo ' + Math.round(val.echo * 100) + '%', false, PH - 10); put('Vol ' + Math.round(val.volume * 100) + '%', true, PH - 10);
}
const point = e => { const b = pad.getBoundingClientRect(), R = Math.min(PW, PH) * .09 + 12; live.x = clamp((e.clientX - b.left - PW / 2) / (PW / 2 - R), -1, 1); live.y = clamp((PH / 2 - (e.clientY - b.top)) / (PH / 2 - R), -1, 1); };
pad.onpointerdown = e => { drag = true; pad.setPointerCapture(e.pointerId); point(e); };
pad.onpointermove = e => { if (drag) point(e); };
pad.onpointerup = pad.onpointercancel = () => { drag = false; };
pad.onkeydown = e => { const m = {ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', 1], ArrowDown: ['y', -1]}[e.key]; if (m) { e.preventDefault(); live[m[0]] = clamp(live[m[0]] + m[1] * .1, -1, 1); } };

let last = performance.now(), rangesShown = 0;
function frame(t) {
  const dt = Math.min(.1, (t - last) / 1000); last = t;
  let from = live;
  if (replay) {
    const s = (t - replay.t) / 1000, L = replay.log; while (replay.i < L.length - 1 && L[replay.i + 1][0] <= s) replay.i++;
    from = Object.fromEntries(SRC.map(([k], i) => [k, L[replay.i][i + 1] || 0]));
    if (s > L[L.length - 1][0] + .1) { replay = null; say('Replay finished.'); }
  }
  for (const [s] of SRC) { const speed = s === 'shake' ? (from.shake > M.shake ? 40 : 5) : s === 'loud' ? 6 : AROUND.has(s) ? 1.2 : 14; M[s] += (from[s] - M[s]) * (1 - Math.exp(-dt * speed)); }
  live.shake *= Math.exp(-dt * 8);
  apply(); drawPad(); Seq.draw(); if (typeof Rack === 'object') Rack.frame(); if (t - rangesShown > 250) { rangesShown = t; showMeas(); }
  for (const [s] of SRC) { const two = TWO_WAY.has(s), v = M[s], z = two ? 50 : 0, w = Math.abs(v) * (two ? 50 : 100), i = $('b-' + s); i.style.left = (v < 0 ? z - w : z) + '%'; i.style.width = w + '%'; }
  if (rec && t - rec.lastT > 33) { rec.lastT = t; const s = (t - rec.t0) / 1000; rec.log.push([+s.toFixed(3), ...SRC.map(([k]) => +M[k].toFixed(4))]); takeUI('Stop ' + clock(s)); if (s > 300) endTake(); }
  if (micRec) { const s = (t - micRec.t0) / 1000; $('mic').textContent = 'Stop ' + clock(s); if (s > 60) endMic(); }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- controls
$('wires').innerHTML = SRC.map(([k, n]) => `<div class="wire" id="r-${k}"${AROUND.has(k) ? ' hidden' : ''}><div><b>${n}</b><div class="meter"><i id="b-${k}"></i></div></div><select id="w-${k}" aria-label="${n} changes"><option value="none">Nothing</option>${DST.map(([d, l]) => `<option value="${d}">${l}</option>`).join('')}</select><input type="range" id="a-${k}" aria-label="${n} amount" min="-1" max="1" step=".05"></div>`).join('');
$('ctls').innerHTML = DST.map(([k, n]) => `<div class="ctl"><label for="s-${k}">${n}</label><input type="range" id="s-${k}" min="0" max="1" step=".01"></div>`).join('');
function show() { for (const [k] of SRC) { $('w-' + k).value = S.wire[k][0]; $('a-' + k).value = S.wire[k][1]; } for (const [k] of DST) $('s-' + k).value = S.base[k]; }
for (const [k] of SRC) { $('w-' + k).onchange = e => { S.wire[k][0] = e.target.value; keepNow(); }; $('a-' + k).oninput = e => { S.wire[k][1] = +e.target.value; keepNow(); }; }
for (const [k] of DST) $('s-' + k).oninput = e => { S.base[k] = +e.target.value; keepNow(); };
$('play').onclick = () => playing ? stop() : start();
$('t0').oninput = $('tl').oninput = () => wave(); $('t0').onchange = $('tl').onchange = again;
$('rev').onclick = () => { reverse = !reverse; $('rev').setAttribute('aria-pressed', reverse); again(); };
$('demo').onclick = () => { demo(); say('Demo sound loaded.'); };

// ---------------------------------------------------------------- sequencer
// Four channels of eight steps, each an eighth note. A channel holds a copy of a loop, which plays once per lit step
// through the same filter, echo and volume as the loop, so movement shapes it too. The pattern is kept in
// localStorage, the sounds in the database.
const Seq = (() => {
  const CH = 4, N = 8, keep = read('drift-seq', {});
  const ch = Array.from({length: CH}, (_, i) => { const k = keep.ch?.[i] || {};
    return {steps: Array.from({length: N}, (_, j) => !!k.steps?.[j]), vol: Number.isFinite(k.vol) ? clamp(k.vol, 0, 1) : .8, mute: !!k.mute, name: typeof k.name === 'string' ? k.name : '', data: null, rate: 44100, buf: null}; });
  let bpm = clamp(+keep.bpm || 120, 60, 200), step = 0, next = 0, timer = null, shown = -1;
  const last = Array(CH).fill(null), marks = [];
  const save = () => write('drift-seq', {bpm, ch: ch.map(c => ({steps: c.steps, vol: c.vol, mute: c.mute, name: c.name}))});
  const saveSounds = () => DB.set('kv', 'seq', ch.map(c => c.data && {data: c.data, rate: c.rate})).catch(() => say('The phone could not store that channel’s sound.'));
  const buffer = c => { if (!c.buf) { c.buf = ac.createBuffer(1, c.data.length, c.rate); c.buf.copyToChannel(c.data, 0); } return c.buf; };
  function hit(i, t) {
    const c = ch[i], s = ac.createBufferSource(), g = ac.createGain();
    s.buffer = buffer(c); s.playbackRate.value = times(val.speed); g.gain.value = c.vol; s.connect(g); g.connect(node.in); s.start(t);
    const p = last[i]; if (p) { p.g.gain.setTargetAtTime(0, t, .005); try { p.s.stop(t + .04); } catch (e) {} }   // a new hit cuts the last one
    const h = last[i] = {s, g}; s.onended = () => { g.disconnect(); if (last[i] === h) last[i] = null; };
  }
  function tick() {
    const dt = 30 / bpm;
    while (next < ac.currentTime + .12) {
      ch.forEach((c, i) => { if (c.steps[step] && !c.mute && c.data) hit(i, next); if (c.steps[step] && !c.mute && typeof Rack === 'object') Rack.gate('ch' + (i + 1), next); });
      if (typeof Rack === 'object') Rack.gate('clk', next);
      marks.push([next, step]); step = (step + 1) % N; next += dt;
    }
    if (marks.length > 64) marks.splice(0, marks.length - 64);
  }
  const ui = () => { for (const b of document.querySelectorAll('.seqgo')) { b.setAttribute('aria-pressed', !!timer); b.textContent = timer ? 'Stop seq' : 'Play seq'; } };
  async function run() {
    if (timer) { clearInterval(timer); timer = null; for (const h of last) if (h) { h.g.gain.setTargetAtTime(0, ac.currentTime, .01); try { h.s.stop(ac.currentTime + .05); } catch (e) {} } marks.length = 0; }
    else {
      await audio(); if (!ch.some(c => c.data)) say('The channels are empty. Load a loop onto one on Seq.');
      step = 0; next = ac.currentTime + .06; tick(); timer = setInterval(tick, 25);
    }
    ui(); awake();
  }
  function load(i) {
    if (!raw) return; const c = ch[i];
    c.data = slice(); c.rate = rate; c.buf = null; c.name = $('sname').textContent + ', ' + loopLen().toFixed(2) + ' s' + (reverse ? ', reversed' : '');
    if (!c.steps.some(x => x)) c.steps[0] = true;
    save(); saveSounds(); drawChans(); say('Loop is on channel ' + (i + 1) + '.');
  }
  function drawChans() {
    $('chans').replaceChildren(...ch.map((c, i) => {
      const n = String(i + 1).padStart(2, '0'), ld = el('button', {textContent: 'Load', onclick: () => load(i)}), mu = el('button', {textContent: 'Mute'});
      ld.setAttribute('aria-label', 'Load the current loop onto channel ' + (i + 1)); mu.setAttribute('aria-pressed', c.mute); mu.setAttribute('aria-label', 'Mute channel ' + (i + 1));
      mu.onclick = () => { c.mute = !c.mute; mu.setAttribute('aria-pressed', c.mute); if (c.mute && last[i]) last[i].g.gain.setTargetAtTime(0, ac.currentTime, .01); save(); };
      const steps = el('div', {className: 'steps'}, ...c.steps.map((on, j) => {
        const b = el('button', {textContent: j + 1}); b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', `Channel ${i + 1}, step ${j + 1}`);
        b.onclick = () => { c.steps[j] = !c.steps[j]; b.setAttribute('aria-pressed', c.steps[j]); save(); }; return b; }));
      const v = el('input', {type: 'range', min: 0, max: 1, step: .01, value: c.vol}); v.setAttribute('aria-label', 'Channel ' + (i + 1) + ' volume');
      v.oninput = () => { c.vol = +v.value; if (last[i]) last[i].g.gain.setTargetAtTime(c.vol, ac.currentTime, .02); save(); };
      return el('div', {className: 'chan'}, el('div', {className: 'chead'}, el('b', {textContent: n}), el('span', {className: 'cname', textContent: c.data ? c.name : 'Empty'}), v, ld, mu), steps);
    }));
    shown = -1;
  }
  function draw() {   // lights the step that is sounding now
    let now = -1; if (timer) { while (marks.length > 1 && marks[1][0] <= ac.currentTime) marks.shift(); if (marks.length && marks[0][0] <= ac.currentTime) now = marks[0][1]; }
    if (now === shown) return; shown = now;
    document.querySelectorAll('.steps').forEach(r => [...r.children].forEach((b, j) => b.classList.toggle('now', j === now)));
  }
  const showBpm = () => { $('bpm').value = bpm; $('obpm').textContent = bpm; };
  $('bpm').oninput = () => { bpm = +$('bpm').value; $('obpm').textContent = bpm; save(); };
  for (const b of document.querySelectorAll('.seqgo')) b.onclick = run;
  drawChans(); showBpm(); ui();
  DB.get('kv', 'seq').then(a => { if (Array.isArray(a)) a.forEach((x, i) => { if (ch[i] && x?.data instanceof Float32Array && x.rate > 0) { ch[i].data = x.data; ch[i].rate = x.rate; } }); drawChans(); }).catch(() => {});
  return {get on() { return !!timer; }, last, draw};
})();

// ---------------------------------------------------------------- ranges on Map
const APP_ONLY = new Set(['bt', 'wifi', 'cell', 'mag', 'air', 'light']);   // read by the Android app
const fmt = v => v == null ? '–' : Math.abs(v) >= 100 ? Math.round(v) : +v.toFixed(Math.abs(v) >= 10 ? 1 : 2);
function drawRanges() {
  $('ranges').replaceChildren(...SRC.filter(([k]) => App || !APP_ONLY.has(k)).map(([k, n]) => {
    const [lo, hi] = ranges[k], u = RANGE[k][2], box = (i, v) => { const x = el('input', {type: 'number', step: 'any', value: v, inputMode: 'decimal'}); x.setAttribute('aria-label', `${n}, ${i ? 'high' : 'low'} end, in ${u}`);
      x.onchange = () => { const r = [...ranges[k]]; r[i] = +x.value; if (!Number.isFinite(r[i]) || r[0] === r[1]) { x.value = ranges[k][i]; say('Low and high must be two different numbers.'); return; } ranges[k] = r; write('drift-ranges', ranges); }; return x; };
    return el('div', {className: 'range'}, el('b', {textContent: n}), el('span', {className: 'now', id: 'm-' + k}), box(0, lo), box(1, hi), el('span', {className: 'unit', textContent: u}));
  }));
}
function showMeas() { if (!$('p-map').classList.contains('on')) return; for (const [k] of SRC) { const e = $('m-' + k); if (e) e.textContent = fmt(meas[k]); } }
$('rreset').onclick = () => { ranges = tidyRanges({}); write('drift-ranges', ranges); drawRanges(); say('Ranges are back to how they started.'); };

// ---------------------------------------------------------------- named settings
const LOAD = o => { S = tidy(o); show(); keepNow(); };
function twice(b, text, f) { let sure = false; const t = b.textContent; b.onclick = () => { if (sure) return f(); sure = true; b.textContent = text; setTimeout(() => { sure = false; b.textContent = t; }, 3000); }; }
function drawSettings() {
  const names = Object.keys(mine).filter(n => !mine[n].del).sort((a, b) => a.localeCompare(b));
  $('presets').replaceChildren(...Object.keys(BUILTIN).map(n => el('button', {textContent: n, onclick: () => { LOAD(BUILTIN[n]); say(n + ' loaded.'); }})),
    ...names.map(n => { const x = el('button', {textContent: 'Delete'}); x.setAttribute('aria-label', 'Delete ' + n); twice(x, 'Sure?', () => { mine[n] = {ts: Date.now(), del: true}; saveSettings(); say(n + ' deleted.'); }); return el('span', {className: 'row', style: 'margin:0;gap:4px'}, el('button', {textContent: n, onclick: () => { LOAD(mine[n]); $('sset').value = n; say(n + ' loaded.'); }}), x); }));
}
async function saveSettings() { write('drift-settings', mine); drawSettings(); if (Dbx.on()) try { await syncSettings(); } catch (e) { say('Saved on this phone. Dropbox: ' + e.message); } }
$('sform').onsubmit = e => { e.preventDefault(); const n = $('sset').value.trim(); if (!n) { say('Type a name first.'); return; } mine[n] = {ts: Date.now(), ...copy(S)}; say(`${n} saved.`); saveSettings(); $('sset').blur(); };
// newest version of each name wins
async function syncSettings() {
  let far = {}; try { far = JSON.parse(await (await Dbx.down('/settings.json')).text()); } catch (e) { if (!e.missing) throw e; }
  for (const [n, v] of Object.entries(far || {})) if (Object.hasOwn(far, n) && v && Number.isFinite(v.ts) && !(mine[n]?.ts >= v.ts)) mine[n] = v.del ? {ts: v.ts, del: true} : {ts: v.ts, ...tidy(v)};
  write('drift-settings', mine); drawSettings();
  if (JSON.stringify(mine) !== JSON.stringify(far)) await Dbx.up('/settings.json', new Blob([JSON.stringify(mine)]), true);
}

// ---------------------------------------------------------------- waveform
const wv = $('wave'), wc = wv.getContext('2d'); let peaks = null, peaksOf = null;
function wave() {
  const r = devicePixelRatio || 1, W = wv.clientWidth, H = wv.clientHeight; if (!W || !raw) return;
  wv.width = W * r; wv.height = H * r; wc.setTransform(r, 0, 0, r, 0, 0);
  const n = Math.floor(W / 4);
  if (peaksOf !== raw || peaks.length !== n) { const st = raw.length / n, hop = Math.max(1, Math.floor(st / 400)); peaks = []; for (let i = 0; i < n; i++) { let m = 0; for (let j = Math.floor(i * st); j < (i + 1) * st; j += hop) m = Math.max(m, Math.abs(raw[j] || 0)); peaks.push(m); } peaksOf = raw; }
  const mx = Math.max(.01, ...peaks), a = loopStart() / dur() * W, b = a + loopLen() / dur() * W;
  peaks.forEach((m, i) => { const x = i * 4, h = Math.max(2, m / mx * (H - 8)); wc.fillStyle = x + 3 >= a && x <= b ? '#ecebe7' : '#3a3a3a'; wc.fillRect(x, (H - h) / 2, 2.5, h); });
  wc.fillStyle = '#ff5b14'; wc.fillRect(clamp(a - 1, 0, W - 2), 0, 2, H); wc.fillRect(clamp(b - 1, 0, W - 2), 0, 2, H);
  $('o0').textContent = clock(loopStart()) + '.' + Math.floor(loopStart() * 10 % 10); $('ol').textContent = loopLen().toFixed(2) + ' s';
}
new ResizeObserver(wave).observe(wv);
wv.onclick = e => { $('t0').value = (e.clientX - wv.getBoundingClientRect().left) / wv.clientWidth; again(); };

// ---------------------------------------------------------------- opening music and video files
async function openBlob(blob, name) {
  if (blob.size > 300e6) { say('That file is over 300 MB, which is more than the phone can open at once. Try a shorter one.'); return false; }
  say('Opening ' + name + '.');
  try {
    audio(); const b = await ac.decodeAudioData(await blob.arrayBuffer());
    const n = Math.min(b.length, b.sampleRate * 900), m = new Float32Array(n), ch = b.numberOfChannels;
    for (let c = 0; c < ch; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) m[i] += d[i] / ch; }
    raw = m; rate = b.sampleRate; setSound(name, true);
    say(b.length > n ? 'Opened the first 15 minutes. Tap the waveform to choose a part.' : 'Opened. Tap the waveform to choose a part, then press Play loop.'); return true;
  } catch (e) { say('No sound could be read from that file. MP4, MP3, M4A, WAV, OGG and FLAC usually work.'); return false; }
}
$('file').onchange = async e => { const f = e.target.files[0]; if (!f) return; const ok = await openBlob(f, f.name); e.target.value = ''; if (ok) { opened = f; $('keep').hidden = false; } };
$('keep').onclick = async () => { const f = opened; if (!f) return; $('keep').hidden = true; opened = null; await addItem({kind: 'Music', name: f.name, len: dur(), blob: new Blob([f], {type: f.type})}); };

// ---------------------------------------------------------------- microphone
let micRec = null, micBusy = false;
$('mic').onclick = async () => {
  if (micRec) return endMic(); if (micBusy) return; micBusy = true;
  try {
    await audio();
    const st = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}});
    if (rec) await endTake(); stop(); await new Promise(r => setTimeout(r, 250));
    micRec = {st, t0: performance.now(), end: capture(ac.createMediaStreamSource(st))}; $('mic').classList.add('on'); awake(); say('Recording from the microphone. Up to a minute.');
  } catch (e) { say(e.name === 'NotAllowedError' ? 'The microphone was not allowed. You can change it in ' + settingsPlace + '.' : 'The microphone is not available right now.'); }
  micBusy = false;
};
async function endMic() {
  const m = micRec; micRec = null; const [d] = await m.end(); m.st.getTracks().forEach(t => t.stop()); $('mic').textContent = 'Record'; $('mic').classList.remove('on');
  let p = 0; for (const v of d) p = Math.max(p, Math.abs(v));
  if (d.length < ac.sampleRate * .1 || p < .0005) { say('Nothing was heard. Try again, a little closer.'); awake(); return; }
  const g = Math.min(20, .85 / p); for (let i = 0; i < d.length; i++) d[i] *= g;
  const name = 'Sound ' + stamp(); raw = d; rate = ac.sampleRate; setSound(name); start(); say('Your sound is looping. Trim it below, or move to play it.');
  await addItem({kind: 'Sounds', name: name + '.wav', len: dur(), blob: wav([d], rate)}, true);
}

// ---------------------------------------------------------------- takes
let rec = null, takeBusy = false;
const takeUI = text => { for (const b of document.querySelectorAll('.takego')) { b.textContent = text || 'Take'; b.classList.toggle('on', !!text); } };
for (const b of document.querySelectorAll('.takego')) b.onclick = async () => {
  if (rec) return endTake(); if (takeBusy) return; takeBusy = true;
  try { if (micRec) await endMic(); await audio(); rec = {t0: performance.now(), lastT: 0, log: [], end: capture(node.out)}; takeUI('Stop 0:00'); say(playing || Seq.on ? 'Recording a take. Move to shape the sound.' : 'Recording a take. Start the loop or the sequencer to hear something.'); }
  catch (e) { say('Recording could not start. Reload the app and try again.'); }
  takeBusy = false;
};
async function endTake() {
  const r = rec; rec = null; const ch = await r.end(); takeUI();
  if (!ch[0].length || !r.log.length) { say('That take was too short.'); return; }
  await addItem({kind: 'Takes', name: `Take ${stamp()}.wav`, len: ch[0].length / ac.sampleRate, blob: wav(ch, ac.sampleRate), log: r.log, set: copy(S)});
}
function wav(ch, sr) {
  const c = ch.length, n = ch[0].length, b = new ArrayBuffer(44 + n * c * 2), d = new DataView(b), s = (o, t) => { for (let i = 0; i < t.length; i++) d.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); d.setUint32(4, 36 + n * c * 2, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, c, true); d.setUint32(24, sr, true); d.setUint32(28, sr * c * 2, true); d.setUint16(32, c * 2, true); d.setUint16(34, 16, true); s(36, 'data'); d.setUint32(40, n * c * 2, true);
  const o = new Int16Array(b, 44); for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) o[i * c + k] = clamp(ch[k][i], -1, 1) * 32767;
  return new Blob([b], {type: 'audio/wav'});
}
async function mp3(blob) {   // from one of our own WAV files
  const b = await blob.arrayBuffer(), h = new DataView(b), c = h.getUint16(22, true), sr = h.getUint32(24, true), pcm = new Int16Array(b, 44), n = pcm.length / c, enc = new lamejs.Mp3Encoder(c, sr, c > 1 ? 192 : 128), out = [];
  const L = new Int16Array(n), R = c > 1 ? new Int16Array(n) : null; for (let i = 0; i < n; i++) { L[i] = pcm[i * c]; if (R) R[i] = pcm[i * c + 1]; }
  for (let i = 0, k = 0; i < n; i += 1152, k++) { const x = R ? enc.encodeBuffer(L.subarray(i, i + 1152), R.subarray(i, i + 1152)) : enc.encodeBuffer(L.subarray(i, i + 1152)); if (x.length) out.push(new Uint8Array(x)); if (k % 150 === 149) await new Promise(r => setTimeout(r)); }
  const f = enc.flush(); if (f.length) out.push(new Uint8Array(f)); return new Blob(out, {type: 'audio/mpeg'});
}
const csv = log => new Blob(['seconds,' + SRC.map(([, n]) => n.toLowerCase().replace(/ /g, '_')).join(',') + '\n' + log.map(r => r.join(',')).join('\n') + '\n'], {type: 'text/csv'});
async function download(name, blob) {
  if (App) { say('Saving ' + name + '.'); const r = await App.save(name, blob); say(r.ok ? 'Saved ' + name + ' in Downloads, in the Drift folder.' : r.why); return; }
  const u = URL.createObjectURL(blob), a = el('a', {href: u, download: name}); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); say('Saved ' + name + ' to your downloads.'); }

// ---------------------------------------------------------------- library
let items = [];
const urls = new Map(), bare = n => n.replace(/\.[^.]+$/, '');
async function addItem(it, quiet) {
  it.id = Date.now() + '-' + Math.random().toString(36).slice(2, 7); it.ts = Date.now(); items.unshift(it);
  let kept = true; try { await DB.set('items', it.id, it); navigator.storage?.persist?.(); } catch (e) { kept = false; }
  drawItems(); if (!kept) say('The phone could not store this. Save it as a file before you close the app.'); else if (!quiet) say(it.kind === 'Takes' ? 'Your take is in the library below.' : 'Kept in the library.');
  uploadAll();
}
function drawItems() {
  $('none').hidden = !!items.length;
  for (const [id, u] of urls) if (!items.some(i => i.id === id)) { URL.revokeObjectURL(u); urls.delete(id); }
  $('items').replaceChildren(...items.map(it => {
    if (!urls.has(it.id)) urls.set(it.id, URL.createObjectURL(it.blob));
    const a = el('audio', {controls: true, preload: 'none', src: urls.get(it.id), onplay: stop}), row = el('div', {className: 'row'}), btn = (t, f) => { const b = el('button', {textContent: t}); b.onclick = () => f(b); row.append(b); return b; };
    btn('Use as sound', async () => { a.pause(); if (await openBlob(it.blob, bare(it.name))) go('play'); });
    if (it.log) btn('Replay movement', () => { a.pause(); start(); replay = {log: it.log, i: 0, t: performance.now()}; go('play'); say('Replaying that movement on the current sound.'); });
    if (it.set) btn('Load its settings', () => { LOAD(it.set); say('Settings from that take loaded.'); });
    if (it.kind !== 'Music') { btn('Save MP3', async b => { b.disabled = true; say('Making the MP3.'); try { download(bare(it.name) + '.mp3', await mp3(it.blob)); } catch (e) { say('The MP3 could not be made. Save the WAV instead.'); } b.disabled = false; }); btn('Save WAV', () => download(it.name, it.blob)); }
    twice(btn('Delete', () => {}), it.up ? 'Delete from phone?' : 'Delete for good?', async () => { items = items.filter(x => x !== it); await DB.del('items', it.id); drawItems(); });
    return el('div', {className: 'item'}, el('b', {textContent: bare(it.name)}), el('p', {className: 'soft', textContent: `${{Takes: 'Take', Sounds: 'Recorded sound', Music: 'Music file'}[it.kind]}, ${clock(it.len)}${it.up ? ', in Dropbox' : ''}`}), a, row);
  }));
}

// ---------------------------------------------------------------- Dropbox panel
let sending = false, dbxNote = '';
const auto = () => read('drift-dbx-auto', true);
async function uploadAll(force) {
  if (sending || !Dbx.on() || !(force || auto())) return; sending = true;
  try {
    for (;;) {
      const it = items.filter(i => !i.up).pop(); if (!it) break;
      dbxNote = 'Uploading ' + bare(it.name) + '.'; drawDbx();
      const r = await Dbx.up(`/${it.kind}/${it.name.replace(/[\\/:*?"<>|]/g, '_')}`, it.blob);
      if (it.log) await Dbx.up(bare(r.path_display || `/${it.kind}/${it.name}`) + '.csv', csv(it.log), true);
      it.up = true; if (items.includes(it)) await DB.set('items', it.id, it);
      if (![...document.querySelectorAll('#items audio')].some(a => !a.paused)) drawItems();
    }
    dbxNote = 'Everything in the library is in Dropbox.';
  } catch (e) { dbxNote = (e instanceof TypeError ? 'No connection.' : e.message) + ' The rest will be sent later.'; }
  sending = false; drawDbx();
}
addEventListener('online', () => uploadAll());
function drawDbx() {
  const box = $('dbx');
  if (!Dbx.key()) {
    const i = el('input', {type: 'text', id: 'dkey', placeholder: 'App key', autocomplete: 'off', maxLength: 40}), f = el('form', {className: 'row'}, el('label', {className: 'sr', htmlFor: 'dkey', textContent: 'Dropbox app key'}), i, el('button', {textContent: 'Save key'}));
    f.onsubmit = e => { e.preventDefault(); const k = i.value.trim(); if (!/^[a-z0-9]{10,20}$/i.test(k)) { say('That does not look like an app key.'); f.append(el('p', {textContent: 'An app key is about 15 letters and numbers.'})); return; } localStorage.setItem('drift-dbx-key', k); drawDbx(); };
    box.replaceChildren(el('p', {className: 'soft', textContent: 'On your Dropbox app’s Settings page (dropbox.com/developers/apps), add this address under Redirect URIs, then paste the App key here. Never paste the App secret.'}), el('p', {textContent: Dbx.redirect(), style: 'overflow-wrap:anywhere;margin-top:8px'}), f); return;
  }
  if (!Dbx.on()) { box.replaceChildren(el('p', {className: 'soft', textContent: dbxNote || 'Store your takes and sounds in your own Dropbox, and open music files from there. The app can only see its own folder.'}), el('div', {className: 'row'}, el('button', {textContent: 'Connect Dropbox', onclick: () => Dbx.connect()}))); $('dfiles').replaceChildren(); return; }
  const a = toggle('Upload automatically', auto()); a.onclick = () => { write('drift-dbx-auto', !auto()); drawDbx(); uploadAll(); };
  const off = el('button', {textContent: 'Disconnect'}); twice(off, 'Disconnect?', async () => { await Dbx.off(); dbxNote = ''; drawDbx(); });
  box.replaceChildren(el('div', {className: 'sw'}, el('div', {}, el('span', {textContent: 'Upload automatically'}), el('p', {textContent: 'New takes, sounds and kept files go to Dropbox.'})), a), el('p', {className: 'soft', textContent: dbxNote}),
    el('div', {className: 'row'}, el('button', {textContent: 'Show my Dropbox files', onclick: listFiles}), ...(auto() ? [] : [el('button', {textContent: 'Upload now', onclick: () => uploadAll(true)})]), off));
}
async function listFiles() {
  const box = $('dfiles'); box.replaceChildren(el('p', {className: 'soft', textContent: 'Looking in Dropbox.'}));
  try {
    const l = (await Dbx.list()).sort((a, b) => (b.server_modified || '').localeCompare(a.server_modified || ''));
    box.replaceChildren(...(l.length ? l.map(f => { const b = el('button', {textContent: 'Open'}); b.setAttribute('aria-label', 'Open ' + f.name); b.onclick = async () => { b.disabled = true; say('Fetching ' + f.name + '.'); b.textContent = 'Fetching'; try { if (await openBlob(await Dbx.down(f.path_lower), f.name)) go('play'); } catch (e) { b.disabled = false; b.textContent = 'Try again'; say(e instanceof TypeError ? 'No connection to Dropbox.' : e.message); return; } b.disabled = false; b.textContent = 'Open'; };
      return el('div', {className: 'sw'}, el('div', {}, el('b', {textContent: f.name, style: 'overflow-wrap:anywhere'}), el('p', {textContent: `${f.path_display.split('/').slice(1, -1).join('/') || 'Main folder'}, ${(f.size / 1e6).toFixed(1)} MB`})), b); })
      : [el('p', {className: 'soft', textContent: 'No sound files there yet. Put music or MP4 files in the app’s Dropbox folder and they appear here.'})]));
  } catch (e) { box.replaceChildren(el('p', {textContent: e instanceof TypeError ? 'No connection to Dropbox.' : e.message})); drawDbx(); }
}

// ---------------------------------------------------------------- start
demo(); show(); drawSettings(); drawRanges(); drawDbx(); requestAnimationFrame(frame);
(async () => {
  try { items = (await DB.all('items')).sort((a, b) => b.ts - a.ts); drawItems(); } catch (e) { say('This browser is not letting the app store recordings.'); }
  try { const fresh = await Dbx.init(); if (fresh) { dbxNote = 'Dropbox is connected.'; say('Dropbox is connected.'); } } catch (e) { dbxNote = e.message; say(e.message); if (e.back) return backToApp(e.back); }
  drawDbx();
  if (Dbx.on()) { try { await syncSettings(); } catch (e) { dbxNote = e instanceof TypeError ? 'No connection.' : e.message; drawDbx(); return; } uploadAll(); }
})();
// A sign-in started in the Android app comes back here, in Chrome. This hands it to the app.
function backToApp(link) {
  $('dbx').replaceChildren(el('p', {textContent: 'Dropbox said yes. Go back to the Drift app to finish connecting.'}), el('div', {className: 'row'}, el('a', {className: 'btn', href: link, textContent: 'Back to the Drift app'})));
  go('lib'); location.href = link;
}
// The Android app has its files built in, so it needs no offline copy.
if (!App && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
