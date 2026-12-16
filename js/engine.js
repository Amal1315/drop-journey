// The deck: scenes made of beats, text that surfaces word by word, keys, notes, transitions.
(() => {
  const $ = (s) => document.querySelector(s);
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

  const D = (window.D = {
    scenes: [], sc: 0, bi: 0, bt: 0, T: 0, dt: 0,
    auto: false, started: false, scale: 0.75, exp: 1, fade: 0, black: false,
    trans: null, counters: [], wantNext: -1, seen: new Set(),
  });
  D.clamp = clamp;
  D.ease = (u) => u * u * (3 - 2 * u);
  D.smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  D.mix = (a, b, t) => a + (b - a) * t;
  D.deg = Math.PI / 180;

  // Camera paths: keys [time, ...values]; Hermite through them, tangents from the neighbours (no stops between keys).
  D.track = (K, t) => {
    const n = K.length;
    if (t <= K[0][0]) return K[0].slice(1);
    if (t >= K[n - 1][0]) return K[n - 1].slice(1);
    let i = 0;
    while (t > K[i + 1][0]) i++;
    const k0 = K[Math.max(i - 1, 0)], k1 = K[i], k2 = K[i + 1], k3 = K[Math.min(i + 2, n - 1)];
    const h = k2[0] - k1[0], u = (t - k1[0]) / h, u2 = u * u, u3 = u2 * u;
    const out = [];
    for (let c = 1; c < k1.length; c++) {
      const m1 = ((k2[c] - k0[c]) / (k2[0] - k0[0] || 1)) * h;
      const m2 = ((k3[c] - k1[c]) / (k3[0] - k1[0] || 1)) * h;
      out.push((2 * u3 - 3 * u2 + 1) * k1[c] + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * k2[c] + (u3 - u2) * m2);
    }
    return out;
  };

  // Rotation matrix (columns: right, up, forward) from yaw, pitch, roll in radians. Yaw 0 looks along -z.
  D.basis = (yaw, pitch, roll) => {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const f = [-sy * cp, sp, -cy * cp];
    const r = [cy, 0, -sy];
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const r2 = r.map((v, i) => v * cr + u[i] * sr);
    const u2 = u.map((v, i) => v * cr - r[i] * sr);
    return [...r2, ...u2, ...f];
  };

  // Where a world point lands on screen, 0..1 from the bottom-left, for a camera (pos, rot from D.basis, tan of half the vertical view).
  D.project = (p, pos, rot, tan) => {
    const d = [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]];
    const x = d[0] * rot[0] + d[1] * rot[1] + d[2] * rot[2];
    const y = d[0] * rot[3] + d[1] * rot[4] + d[2] * rot[5];
    const z = d[0] * rot[6] + d[1] * rot[7] + d[2] * rot[8];
    const asp = innerWidth / innerHeight;
    return [0.5 + (x / z / tan / asp) * 0.5, 0.5 + (y / z / tan) * 0.5];
  };

  // A fixed piece of the deck's own HTML (never outside data) placed in the page once.
  D.html = (id, markup, before) => {
    const el = document.createElement('div');
    el.id = id;
    el.innerHTML = markup;
    document.body.insertBefore(el, before ? document.querySelector(before) : null);
    return el;
  };

  // A scene: { id, title, station?, enter?, beats:[{dur, hold, delay, ta, text, notes, add, lin}], init(G), frame(st) | render(st, target), sound(st, A) }
  D.scene = (def) => {
    let s = 0;
    for (const b of def.beats) {
      b.delay ??= 0; b.hold ??= 3; b.ta ??= 0.8;
      b.start = s; s += b.dur;
    }
    def.len = s;
    def.progs ??= [];
    D.scenes.push(def);
  };

  // Everything a scene needs to draw one moment. tau is the scene's own clock: it runs through a beat, then waits.
  function stateOf(sc, bi, bt) {
    const b = sc.beats[bi];
    const u = clamp((bt - b.delay) / b.dur);
    const tau = b.start + b.dur * (b.lin ? u : D.ease(u));
    return {
      sc, bi, bt, u, tau, T: D.T, dt: D.dt,
      idle: Math.max(0, bt - b.delay - b.dur),
      p: (i) => clamp((tau - sc.beats[i].start) / sc.beats[i].dur),
    };
  }

  // ---------- text: a typewriter ----------
  // Every letter is laid out from the start, invisible, so lines never jump.
  // The typewriter then "strikes" them one by one, each with its own key sound.
  // Blocks: <p class="q"> a question in typewriter type, <h1> the answer, <p class="after"> a last line.
  const TW = { steps: [], i: 0, next: 0, active: false, doneAt: -1e9, caret: null, el: null };

  function splitLetters(el) {
    const steps = [];
    [...el.children].forEach((blk, n) => {
      const kind = blk.classList.contains('q') ? 'q' : blk.tagName === 'H1' ? 'h' : 'p';
      if (n > 0) steps.push({ t: 'cr', at: blk, kind });
      const walk = (node) => {
        for (const c of [...node.childNodes]) {
          if (c.nodeType === 3) {
            const frag = document.createDocumentFragment();
            for (const part of c.textContent.split(/(\s+)/)) {
              if (!part) continue;
              if (/^\s+$/.test(part)) {
                const sp = document.createTextNode(part);
                frag.append(sp);
                steps.push({ t: 'sp', node: sp, kind });
                continue;
              }
              const w = document.createElement('span');
              w.className = 'wd';
              for (const ch of part) {
                const s = document.createElement('span');
                s.className = 'ch';
                s.textContent = ch;
                if (kind === 'q') { // a real typewriter: letters sit a little unevenly, ink varies
                  s.style.top = (Math.random() * 0.05 - 0.025).toFixed(3) + 'em';
                  s.style.setProperty('--ink', (0.8 + Math.random() * 0.2).toFixed(2));
                }
                w.append(s);
                steps.push({ t: 'ch', el: s, ch, kind });
              }
              frag.append(w);
            }
            c.replaceWith(frag);
          } else if (c.nodeType === 1) {
            if (c.dataset.count) {
              c.classList.add('ch', 'num');
              c.textContent = (+c.dataset.count).toLocaleString('ru-RU');
              steps.push({ t: 'num', el: c, to: +c.dataset.count, kind });
            } else if (c.tagName === 'BR') steps.push({ t: 'cr', after: c, kind });
            else walk(c);
          }
        }
      };
      walk(blk);
    });
    return steps;
  }

  // Seconds to wait after a step: an uneven human rhythm, longer after punctuation and at line ends.
  function stepDelay(s) {
    const r = Math.random();
    if (s.t === 'cr') return 0.5;
    if (s.t === 'num') return 2.2;
    if (s.t === 'sp') return (s.kind === 'h' ? 0.085 : 0.05) + r * 0.04;
    let d = (s.kind === 'h' ? 0.07 : s.kind === 'q' ? 0.046 : 0.038) * (0.65 + r * 0.7);
    if (/[,;:]/.test(s.ch)) d += 0.16;
    else if (/[.!?…]/.test(s.ch)) d += 0.3;
    else if (s.ch === '—') d += 0.12;
    return d;
  }

  const panOf = (el) => {
    const r = el.getBoundingClientRect();
    return clamp((r.left / innerWidth) * 1.5 - 0.75, -0.75, 0.75);
  };

  function caret() {
    if (!TW.caret) { TW.caret = document.createElement('span'); TW.caret.className = 'caret'; TW.caret.setAttribute('aria-hidden', 'true'); }
    TW.caret.classList.remove('bye');
    return TW.caret; // moving it in the page restarts its blink, so it stays lit while typing
  }

  function doStep(s, quiet) {
    if (s.t === 'ch') {
      s.el.classList.add('on');
      s.el.after(caret());
      if (!quiet) A.type('key', { pan: panOf(s.el), heavy: s.kind === 'h' });
    } else if (s.t === 'sp') {
      s.node.after(caret());
      if (!quiet) A.type('space', { pan: panOf(TW.caret) });
    } else if (s.t === 'cr') {
      if (s.after) s.after.after(caret()); else s.at.prepend(caret());
      if (!quiet) A.type('return');
    } else if (s.t === 'num') {
      s.el.classList.add('on');
      s.el.after(caret());
      const c = { el: s.el, to: s.to, t0: D.T, dur: quiet ? 0 : 2.0, tick: !quiet, pan: panOf(s.el) };
      D.counters.push(c);
    }
  }

  function finishTyping(quiet) {
    TW.active = false;
    TW.doneAt = D.T;
    if (!quiet) A.type('bell');
    const c = TW.caret, el = TW.el;
    setTimeout(() => { if (c && TW.el === el && !TW.active) c.classList.add('bye'); }, 2600);
  }

  function typeTick() {
    if (!TW.active) return;
    if (D.T - TW.next > 0.4) TW.next = D.T; // the tab was asleep: carry on, don't machine-gun
    let n = 0;
    while (TW.active && D.T >= TW.next && n++ < 3) {
      const s = TW.steps[TW.i++];
      doStep(s, false);
      TW.next += stepDelay(s);
      if (TW.i >= TW.steps.length) finishTyping(false);
    }
  }

  // The presenter pressed "next" while letters were still being typed: show the rest at once.
  function typeAll() {
    TW.el?.classList.add('fast');
    while (TW.i < TW.steps.length) doStep(TW.steps[TW.i++], true);
    for (const c of D.counters) { c.dur = 0; c.tick = false; }
    counters();
    finishTyping(true);
  }

  function clearText(now) {
    TW.active = false;
    TW.caret?.remove();
    for (const el of [...$('#text').children]) {
      if (now) { el.remove(); continue; }
      if (el.classList.contains('out')) continue;
      el.classList.add('out');
      setTimeout(() => el.remove(), 850);
    }
    D.counters = D.counters.filter((c) => c.el.isConnected && !c.el.closest('.out'));
  }

  // instant: the beat is shown already finished (going back), no typing and no sound
  function showText(sc, bi, instant) {
    const b = sc.beats[bi];
    if (!b.add) clearText();
    if (!b.text) return;
    const el = document.createElement('div');
    el.className = 't ' + (b.pos || '') + (instant ? ' inst' : '');
    el.innerHTML = b.text; // fixed text written in this deck, never outside data
    TW.steps = splitLetters(el);
    TW.i = 0;
    TW.el = el;
    $('#text').appendChild(el);
    if (instant) {
      for (const s of TW.steps) if (s.t === 'num') s.el.classList.add('on');
      TW.i = TW.steps.length;
      TW.active = false;
      TW.doneAt = -1e9;
      return;
    }
    TW.active = TW.steps.length > 0;
    TW.next = D.T + 0.35; // the caret blinks once before the first key
    el.firstElementChild.prepend(caret());
  }

  function counters() {
    for (const c of D.counters) {
      const u = c.dur ? clamp((D.T - c.t0) / c.dur) : 1;
      const e = 1 - Math.pow(1 - u, 3);
      const s = Math.round(c.to * e).toLocaleString('ru-RU');
      if (c.el.textContent !== s) c.el.textContent = s;
      if (!c.tick) continue;
      // a mechanical counter: fast rattle that slows down, then one firm stamp
      const k = Math.floor(e * 36);
      if (k !== c.k && u < 1) { c.k = k; A.type('tick', { pan: c.pan }); }
      if (u >= 1) { c.tick = false; A.type('key', { heavy: true, pan: c.pan }); }
    }
  }

  // ---------- navigation ----------
  function setHash() {
    const sc = D.scenes[D.sc];
    const h = '#' + sc.id + (D.bi ? '-' + (D.bi + 1) : '');
    try { history.replaceState(null, '', h); } catch (e) { /* framed viewers may refuse */ }
  }

  function enterBeat(bi, completed) {
    const sc = D.scenes[D.sc];
    D.bi = bi;
    const b = sc.beats[bi];
    D.bt = completed ? b.delay + b.dur : 0;
    D.textShown = false;
    if (completed) { showText(sc, bi, true); D.textShown = true; }
    setHash();
    updateNotes();
    updateRing();
  }

  D.next = () => {
    if (!D.started || D.trans) return;
    if (TW.active) { typeAll(); return; }
    const sc = D.scenes[D.sc];
    if (D.bi < sc.beats.length - 1) { enterBeat(D.bi + 1); A.hit('step'); return; }
    if (D.sc < D.scenes.length - 1) startTransition(D.sc + 1);
  };

  D.prev = () => {
    if (!D.started) return;
    if (D.trans) return;
    if (D.bi > 0) { clearText(); enterBeat(D.bi - 1, true); return; }
    if (D.sc > 0) {
      clearText(true);
      D.sc--;
      enterBeat(D.scenes[D.sc].beats.length - 1, true);
    }
  };

  D.jump = (sc, bi = 0) => {
    if (!D.started) return;
    D.trans = null;
    clearText(true);
    D.sc = sc;
    enterBeat(bi, bi > 0);
  };

  function startTransition(to) {
    const from = D.sc;
    const next = D.scenes[to];
    const type = next.enter || 'fade';
    // still compiling: remember the press and go as soon as it is ready
    if (!next.progs.every((p) => p.ready()) || !D.trP[type].ready()) { D.wantNext = to; return; }
    D.wantNext = -1;
    D.trans = { from, fromBi: D.bi, fromBt: D.bt, t: 0, dur: next.enterDur || 1.8, type, c: D.focus || [0.5, 0.5] };
    clearText();
    D.sc = to;
    enterBeat(0);
    A.hit('whoosh');
  }

  // ---------- notes, ring, overview, help ----------
  function updateNotes() {
    if ($('#notes').hidden) return;
    const sc = D.scenes[D.sc];
    $('#notesText').textContent = sc.beats[D.bi].notes || '';
    $('#notesMeta').textContent = `${sc.title} · шаг ${D.bi + 1} из ${sc.beats.length}`;
  }

  const STATIONS = ['океан', 'облако', 'лёд', 'река'];
  function updateRing() {
    const sc = D.scenes[D.sc];
    const st = sc.beats[D.bi].ring ?? sc.station;
    $('#ring').classList.toggle('on', st !== undefined && !D.black);
    if (st === undefined) return;
    $('#ringDot').style.transform = `rotate(${st * 90}deg)`;
    $('#ringLabel').textContent = STATIONS[st % 4] || '';
  }

  function toggleOverview(show) {
    const o = $('#over');
    o.hidden = show === undefined ? !o.hidden : !show;
    if (o.hidden) return;
    o.innerHTML = '';
    D.scenes.forEach((s, i) => {
      const b = document.createElement('button');
      b.innerHTML = `<b></b><span></span>`;
      b.querySelector('b').textContent = s.title;
      b.querySelector('span').textContent = `Сцена ${i + 1} · шагов: ${s.beats.length}`;
      if (i === D.sc) b.setAttribute('aria-current', 'true');
      b.onclick = (e) => { e.stopPropagation(); toggleOverview(false); D.jump(i); };
      o.appendChild(b);
    });
    o.querySelector('[aria-current]')?.focus();
  }

  let toastTimer = 0;
  function toast(s) {
    const t = $('#toast');
    t.textContent = s;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 1600);
  }

  function key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    A.start();
    const k = e.key;
    const over = !$('#over').hidden;
    if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(k)) {
      if (over && k === 'Enter') return;
      e.preventDefault(); if (!e.repeat) D.next();
    } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) {
      e.preventDefault(); if (!e.repeat) D.prev();
    } else if (k === 'Home') D.jump(0);
    else if (k === 'End') D.jump(D.scenes.length - 1);
    else if (k === 'f' || k === 'F' || k === 'а' || k === 'А') {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else document.documentElement.requestFullscreen?.().catch(() => toast('Полный экран недоступен в этом окне'));
    } else if (k === 'a' || k === 'A' || k === 'ф' || k === 'Ф') {
      D.auto = !D.auto; toast(D.auto ? 'Показ сам по себе: включён' : 'Показ сам по себе: выключен');
    } else if (k === 'm' || k === 'M' || k === 'ь' || k === 'Ь') {
      A.setMuted(!A.muted); toast(A.muted ? 'Звук выключен' : 'Звук включён');
    } else if (k === 'n' || k === 'N' || k === 'т' || k === 'Т') {
      $('#notes').hidden = !$('#notes').hidden; updateNotes();
    } else if (k === 'h' || k === 'H' || k === 'р' || k === 'Р' || k === '?') {
      $('#help').hidden = !$('#help').hidden;
    } else if (k === 'o' || k === 'O' || k === 'щ' || k === 'Щ') toggleOverview();
    else if (k === 'b' || k === 'B' || k === 'и' || k === 'И' || k === '.') {
      D.black = !D.black; updateRing();
    } else if (k === 'Escape') { toggleOverview(false); $('#help').hidden = true; }
  }

  // ---------- size and speed ----------
  function resize() {
    const cv = $('#stage');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(innerWidth * dpr);
    cv.height = Math.round(innerHeight * dpr);
    sizeTargets();
  }
  function sizeTargets() {
    const base = Math.min(1, 1920 / innerWidth); // never render wider than 1920
    const w = innerWidth * base * D.scale, h = innerHeight * base * D.scale;
    for (const t of [D.tA, D.tB, D.tM]) G.size(t, w, h);
  }
  // Keep the frame rate up by changing how many pixels the scenes draw.
  // It measures the graphics card itself (a timer query, or a forced wait every few seconds),
  // because the page's frame rate alone can be capped by the browser for other reasons.
  const GPU_BUDGET = 11; // ms per frame, leaves room for 60 fps
  const gpu = { ext: null, q: null, busy: false, samples: [], last: 0, syncDue: 0 };
  function gpuBegin() {
    if (!gpu.ext || gpu.busy) return false;
    gpu.q = G.gl.createQuery();
    G.gl.beginQuery(gpu.ext.TIME_ELAPSED_EXT, gpu.q);
    return true;
  }
  function gpuEnd(began) {
    if (!began) return;
    G.gl.endQuery(gpu.ext.TIME_ELAPSED_EXT);
    gpu.busy = true;
  }
  function gpuPoll() {
    if (!gpu.busy) return;
    const gl = G.gl;
    if (!gl.getQueryParameter(gpu.q, gl.QUERY_RESULT_AVAILABLE)) return;
    if (!gl.getParameter(gpu.ext.GPU_DISJOINT_EXT)) gpu.samples.push(gl.getQueryParameter(gpu.q, gl.QUERY_RESULT) / 1e6);
    gl.deleteQuery(gpu.q);
    gpu.busy = false;
  }
  function adapt() {
    if (D.T < 1.5 || D.trans || gpu.samples.length < 8 || D.T - gpu.last < 1.5) return;
    const s = gpu.samples.sort((a, b) => a - b);
    const ms = s[Math.floor(s.length / 2)];
    gpu.samples = [];
    gpu.last = D.T;
    const want = D.scale * Math.sqrt(GPU_BUDGET / Math.max(ms, 0.5));
    const next = clamp(D.scale + (want - D.scale) * 0.6, 0.45, 1);
    if (Math.abs(next - D.scale) / D.scale > 0.04) { D.scale = next; sizeTargets(); }
  }

  // ---------- render ----------
  const FINAL = G.COMMON + `
uniform sampler2D tSrc;
uniform sampler2D tBloom;   // the same picture, read from its smaller (blurred) copies
uniform float uExp, uFade, uRaw, uShade;
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
// four taps around a point on one of the smaller copies: soft, without the copy's square pixels showing
vec3 tap(vec2 uv, float lod){
  vec2 ts = 1.0 / vec2(textureSize(tBloom, int(lod)));
  return (textureLod(tBloom, uv + vec2(0.7, 0.35) * ts, lod).rgb + textureLod(tBloom, uv - vec2(0.7, 0.35) * ts, lod).rgb
        + textureLod(tBloom, uv + vec2(-0.35, 0.7) * ts, lod).rgb + textureLod(tBloom, uv + vec2(0.35, -0.7) * ts, lod).rgb) * 0.25;
}
void main(){
  vec2 uv = vUv, d = uv - 0.5;
  float ca = dot(d, d) * 0.007;
  vec3 c = vec3(texture(tSrc, uv - d * ca).r, texture(tSrc, uv).g, texture(tSrc, uv + d * ca).b);
  if(uRaw >= 1.0){
    // a plain slide: no film look at all
    fragColor = vec4(pow(clamp(texture(tSrc, uv).rgb / uEnc, 0.0, 1.0), vec3(1.0 / 2.2)) * (1.0 - uFade), 1.0);
    return;
  }
  vec3 raw = pow(clamp(c / uEnc, 0.0, 1.0), vec3(1.0 / 2.2));
  c = c / uEnc * uExp;
  // a real lens never focuses all the light: bright things glow softly into their surroundings
  vec3 g = (tap(uv, 1.5) * 0.3 + tap(uv, 3.0) * 0.27 + tap(uv, 4.5) * 0.25 + tap(uv, 6.0) * 0.18) / uEnc * uExp;
  c += (g - c) * 0.04 + max(g - 0.9, 0.0) * 0.14;
  c *= mix(1.0, 0.72, smoothstep(0.5, 1.0, uv.y));   // graduated filter: a darker top keeps titles readable
  // a bright scene asks for a soft shadow where the words are (top left)
  vec2 q = (uv - vec2(0.2, 0.8)) / vec2(0.42, 0.3);
  c *= 1.0 - uShade * 0.62 * exp(-dot(q, q));
  c = aces(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, 1.04), 0.0);
  c = pow(c, vec3(1.0 / 2.2));
  float v = smoothstep(1.2, 0.25, length(d * vec2(uRes.x / uRes.y, 1.0)));
  c *= mix(0.6, 1.0, v);
  c += (hash12(gl_FragCoord.xy + fract(uTime * 7.13) * 391.0) - 0.5) * 0.026;
  c = mix(c, raw, uRaw);
  fragColor = vec4(c * (1.0 - uFade), 1.0);
}`;
  const TR_HEAD = G.COMMON + `
uniform sampler2D tA, tB;
uniform float uP;
uniform vec2 uC;
vec3 A(vec2 uv){ return texture(tA, clamp(uv, 0.0, 1.0)).rgb; }
vec3 B(vec2 uv){ return texture(tB, clamp(uv, 0.0, 1.0)).rgb; }
`;
  // Transitions between scenes, by name. Each mixes the old scene (tA) and the new one (tB); p runs 0 → 1.
  // uC is a point of interest on screen (0..1) given by the old scene, e.g. where a drop falls.
  const TRANS = {
    fade: `void main(){ fragColor = vec4(mix(A(vUv), B(vUv), smoothstep(0.0, 1.0, uP)), 1.0); }`,

    // through a drop: the next scene appears inside a round lens that swells until it fills the screen
    lens: `void main(){
  float asp = uRes.x / uRes.y, p = uP;
  vec2 d = (vUv - uC) * vec2(asp, 1.0);
  float r = length(d);
  float R = 0.02 + 2.2 * pow(smoothstep(0.0, 1.0, p), 2.2);
  float k = r / R;
  vec2 za = uC + (vUv - uC) / (1.0 + p * 0.6);            // the camera keeps pushing into the old scene
  vec3 a = A(za) * (1.0 - smoothstep(0.55, 1.0, p) * 0.4);
  if(k >= 1.0){
    float halo = exp(-(k - 1.0) * R * 60.0);
    fragColor = vec4(a + vec3(0.6, 0.8, 0.9) * halo * 0.35 * (1.0 - p), 1.0);
    return;
  }
  float flat_ = smoothstep(0.45, 1.0, p);                  // the lens relaxes as it grows
  float ang = asin(clamp(k, 0.0, 1.0)) / 1.5708;           // a ball of water: the middle magnified, the edge squeezed
  float m = mix(ang / max(k, 1e-4) * 0.55, 1.0, flat_);
  vec2 base = d * m / vec2(asp, 1.0);
  float ca = (1.0 - flat_) * 0.025 * k * k;
  vec3 b = vec3(B(vec2(0.5) + base * (1.0 + ca)).r, B(vec2(0.5) + base).g, B(vec2(0.5) + base * (1.0 - ca)).b);
  float rim = smoothstep(0.82, 1.0, k) * (1.0 - flat_);
  b *= 1.0 - rim * 0.75;
  // the bright window reflected on the drop
  vec2 hl = d / R - vec2(-0.35, 0.4);
  b += vec3(1.0, 0.9, 0.8) * exp(-dot(hl, hl) * 40.0) * 1.5 * (1.0 - flat_);
  b += vec3(0.7, 0.85, 1.0) * smoothstep(0.93, 1.0, k) * 0.6 * (1.0 - flat_);
  fragColor = vec4(b, 1.0);
}`,

    // evaporation: the old picture shimmers and sinks, the new one rises through it in wisps of vapour
    rise: `void main(){
  vec2 uv = vUv; float p = uP;
  float sh = noise(uv * vec2(9.0, 18.0) + vec2(0.0, -uTime * 3.0)) - 0.5;
  vec3 a = A(uv + vec2(sh * 0.02 * p, p * p * 0.45));
  vec3 b = B(uv + vec2(sh * 0.012 * (1.0 - p), -(1.0 - p) * (1.0 - p) * 0.3));
  float w = fbm(vec2(uv.x * 3.2, uv.y * 1.5 - p * 2.4 - uTime * 0.1) + 3.0);
  float e = (p * 2.1 - 0.55) - (uv.y * 0.9 + (w - 0.5) * 1.1);
  float m = smoothstep(-0.07, 0.07, e);
  vec3 c = mix(a, b, m);
  c += vec3(1.0, 0.8, 0.65) * exp(-abs(e) * 18.0) * 0.55 * sin(3.14159 * p);
  fragColor = vec4(c, 1.0);
}`,

    // falling with the rain: the old scene rushes up in streaks, the new one drops in from above
    fall: `void main(){
  vec2 uv = vUv; float p = uP;
  vec3 a = vec3(0.0), b = vec3(0.0);
  float ja = p * p * 0.8, jb = (1.0 - p) * (1.0 - p) * 0.7;
  for(int i = 0; i < 10; i++){
    float f = float(i) / 9.0;
    a += A(uv - vec2(0.0, ja + f * 0.08 * p));
    b += B(uv + vec2(0.0, jb + f * 0.08 * (1.0 - p)));
  }
  a /= 10.0; b /= 10.0;
  vec2 g = vec2(uv.x * uRes.x / 7.0, uv.y * 3.0 + uTime * 9.0);
  float col_ = floor(g.x);
  float h = hash12(vec2(col_, 3.0));
  float s = smoothstep(0.92, 1.0, fract(g.y * (0.6 + h) + h * 10.0)) * step(0.5, hash12(vec2(col_, 9.0)));
  float m = smoothstep(0.35, 0.65, p);
  vec3 c = mix(a, b, m);
  c += vec3(0.6, 0.7, 0.8) * s * 0.25 * sin(3.14159 * p);
  fragColor = vec4(c, 1.0);
}`,

    // melting: meltwater runs down over the lens; the old picture is bent by it and rinsed away from the top,
    // and the new one shows through the thinning water
    melt: `float wh(vec2 v, float p){
  return fbm(vec2(v.x * 2.6, v.y * 1.1 + p * 2.4)) * 0.85 + noise(vec2(v.x * 9.0, v.y * 1.3 + p * 4.0)) * 0.15;
}
void main(){
  vec2 uv = vUv; float p = uP; float asp = uRes.x / uRes.y;
  vec2 q = vec2(uv.x * asp, uv.y);
  float s = sin(3.14159 * p);
  float h = wh(q, p), e = 0.006;
  vec2 g = vec2(wh(q + vec2(e, 0.0), p) - h, wh(q + vec2(0.0, e), p) - h) / e;
  vec2 off = g * 0.0045 * s;
  // the wash front comes down from the top, ragged where the water runs faster
  float front = (1.0 - uv.y) - (p * 1.5 - 0.2) - (h - 0.5) * 0.35;
  float m = smoothstep(0.12, -0.12, front);
  vec3 a = A(uv + off * 1.4 + vec2(0.0, s * 0.006));
  vec3 b = B(uv + off * (1.0 - smoothstep(0.6, 1.0, p)));
  vec3 c = mix(a, b, m);
  // light catching the running water, strongest where it is steep
  float glint = pow(clamp(dot(normalize(vec3(-g * 0.12, 1.0)), normalize(vec3(-0.25, 0.35, 1.0))), 0.0, 1.0), 300.0);
  c += vec3(0.85, 0.92, 1.0) * glint * 0.25 * s;
  c *= 1.0 - 0.1 * s * smoothstep(1.0, 4.0, length(g));
  fragColor = vec4(c, 1.0);
}`,

    // frost: from the point of interest a six-armed crystal of ice spreads, and the next scene is inside it
    frost: `void main(){
  vec2 uv = vUv; float p = uP; float asp = uRes.x / uRes.y;
  vec2 d = (uv - uC) * vec2(asp, 1.0);
  float r = length(d), a = atan(d.y, d.x);
  // six main arms with finer feathers between them (all continuous in the angle)
  float arms = pow(abs(cos(a * 3.0)), 4.0) + 0.22 * pow(abs(sin(a * 6.0)), 8.0) * smoothstep(0.05, 0.3, r);
  vec2 dir = d / max(r, 1e-4);
  float n = fbm(dir * 2.3 + vec2(r * 6.0, r * 3.5)) * 0.45 + noise(d * 40.0) * 0.06;
  float front = p * 2.6 - r * (1.2 - arms * 0.45) - n * (0.3 + p);
  float m = smoothstep(-0.015, 0.015, front);
  vec3 a0 = A(uC + (uv - uC) / (1.0 + p * 0.9));
  float haze = smoothstep(-0.3, 0.0, front) * (1.0 - m);
  a0 = mix(a0, vec3(0.7, 0.85, 1.0) * 0.8, haze * 0.5);
  vec3 c = mix(a0, B(uv), m);
  c += vec3(0.6, 0.85, 1.0) * exp(-abs(front) * 70.0) * 0.9 * (1.0 - smoothstep(0.7, 1.0, p));
  fragColor = vec4(c, 1.0);
}`,

    // pulling up: the old ground shrinks away, the new view comes out of it
    pull: `void main(){
  vec2 uv = vUv; float p = smoothstep(0.0, 1.0, uP);
  vec2 ca = uv - uC, cb = uv - 0.5;
  vec3 a = vec3(0.0);
  float za = 1.0 + p * 2.5;
  for(int i = 0; i < 8; i++) a += A(uC + ca * za * (1.0 + float(i) * 0.012 * p));
  a /= 8.0;
  vec3 b = B(0.5 + cb * mix(0.18, 1.0, p));
  // the old ground recedes into the planet: no frame, its rim breaks up like cloud cover drifting over it,
  // and the farther it goes the more it takes the planet's own hazy colour
  vec2 qa = (uC + ca * za - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float n = fbm(qa * 3.2 + vec2(4.1, 1.7)) * 0.6 + noise(qa * 11.0) * 0.12;
  float edge = mix(1.25, 0.12, p);
  float win = smoothstep(edge, edge - 0.32, length(qa) + (n - 0.4) * 0.55);
  a = mix(a, b, smoothstep(0.1, 0.9, p) * 0.45);
  fragColor = vec4(mix(b, a, win * (1.0 - smoothstep(0.4, 0.82, uP))), 1.0);
}`,

    // a star: we rush into a point of light, and the next scene opens out of it
    star: `void main(){
  vec2 uv = vUv; float p = uP; float asp = uRes.x / uRes.y;
  vec2 d = uv - uC;
  vec3 a = vec3(0.0);
  float za = 1.0 / (1.0 + p * p * 30.0);
  for(int i = 0; i < 8; i++) a += A(uC + d * za * (1.0 - float(i) * 0.03 * p));
  a /= 8.0;
  float r = length(d * vec2(asp, 1.0));
  float glow = exp(-r * mix(30.0, 4.0, sin(3.14159 * p))) * sin(3.14159 * p) * 1.8;
  vec2 e = (uv - 0.5) * vec2(asp, 1.0);
  float iris = smoothstep(0.0, 0.02, max(0.0, p - 0.45) * 3.0 - length(e));
  vec3 c = mix(a, B(uv), iris) + vec3(0.8, 0.9, 1.0) * glow;
  fragColor = vec4(c, 1.0);
}`,
  };

  // the smaller copies of a finished picture, for the glow
  function mips(t) {
    const gl = G.gl;
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    return { tex: t.tex, sampler: G.mipSampler };
  }

  function renderScene(sc, st, target) {
    D.seen.add(sc);
    if (sc.render) sc.render(st, target);
    else G.draw(sc.P, sc.frame(st), target);
    return st;
  }

  function render() {
    gpuPoll();
    const began = gpuBegin();
    // without a timer query: every 2 s wait for the card once and time the whole frame
    const syncNow = !gpu.ext && D.T > gpu.syncDue;
    const t0 = syncNow ? performance.now() : 0;
    draw();
    gpuEnd(began);
    if (syncNow) {
      const gl = G.gl;
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, syncPx);
      gpu.samples.push(performance.now() - t0);
      gpu.syncDue = D.T + 0.25 + (gpu.samples.length >= 8 ? 2 : 0);
    }
    adapt();
  }
  const syncPx = new Uint8Array(4);

  function draw() {
    const sc = D.scenes[D.sc];
    const st = stateOf(sc, D.bi, D.bt);
    D.seen = new Set();
    let exp, raw;
    if (D.trans) {
      const tr = D.trans;
      tr.t += D.dt; tr.fromBt += D.dt;
      const from = D.scenes[tr.from];
      const fst = renderScene(from, stateOf(from, tr.fromBi, tr.fromBt), D.tA);
      renderScene(sc, st, D.tB);
      const p = clamp(tr.t / tr.dur);
      const P = D.trP[tr.type] || D.trP.fade;
      G.draw(P, { tA: D.tA, tB: D.tB, uP: p, uC: tr.c, uTime: D.T }, D.tM);
      const w = clamp((p - 0.25) / 0.5);
      exp = D.mix(fst.exp ?? 1, st.exp ?? 1, w);
      raw = D.mix(fst.raw ?? 0, st.raw ?? 0, w);
      const shade = D.mix(fst.shade ?? 0, st.shade ?? 0, w);
      if (p >= 1) D.trans = null;
      G.draw(D.finalP, { tSrc: D.tM, tBloom: mips(D.tM), uExp: exp, uRaw: raw, uShade: shade, uFade: D.fade, uTime: D.T }, null);
    } else {
      renderScene(sc, st, D.tA);
      D.focus = st.focus || [0.5, 0.5];
      G.draw(D.finalP, { tSrc: D.tA, tBloom: mips(D.tA), uExp: st.exp ?? 1, uRaw: st.raw ?? 0, uShade: st.shade ?? 0, uFade: D.fade, uTime: D.T }, null);
    }
    // scenes that put their own things in the page hide them while they are not on screen
    for (const s of D.scenes) if (s.hide && !D.seen.has(s)) s.hide();
    if (sc.sound) sc.sound(st, A);
  }

  // ---------- main loop ----------
  function allProgs() {
    return [D.finalP, ...Object.values(D.trP), ...D.scenes.flatMap((s) => s.progs)];
  }

  // While the show runs, the later scenes finish getting ready in the background, one thing at a time
  // (a noise volume is painted in one go, so it happens now, not at the moment its scene is needed).
  let warmAt = 0;
  function warmUp() {
    if (D.T < warmAt || D.trans) return;
    warmAt = D.T + 0.4;
    allProgs().find((p) => !p.ready());
  }

  function start() {
    D.started = true;
    D.T = 0;
    D.firstFrameMs = Math.round(performance.now());
    console.info(`[deck] first frame after ${D.firstFrameMs} ms`);
    $('#load').classList.add('done');
    setTimeout(() => $('#load').remove(), 1000);
    enterBeat(D.bi, D.bi > 0);
    const hint = $('#hint');
    hint.classList.add('on');
    setTimeout(() => hint.classList.remove('on'), 5000);
  }

  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(((now - (D.last || now)) / 1000), 0.1);
    D.last = now;
    G.tick();
    if (!D.started) {
      const ps = allProgs();
      const done = ps.filter((p) => p.ready()).length;
      $('#bar').style.width = Math.round((done / ps.length) * 100) + '%';
      const need = [D.finalP, ...D.scenes[D.sc].progs];
      if (need.some((p) => p.failed)) { fail('Не получилось подготовить графику. Откройте презентацию в свежем Chrome или Edge.'); D.started = true; return; }
      if (!need.every((p) => p.ready())) return;
      start();
    }
    if (D.failed) return;
    warmUp();
    D.dt = dt;
    D.T += dt;
    D.bt = D.holdBt ?? D.bt + dt;   // holdBt: a test hook that stops the beat's clock at one moment
    const sc = D.scenes[D.sc];
    const b = sc.beats[D.bi];
    if (!D.textShown && D.bt >= b.delay + b.ta) { showText(sc, D.bi); D.textShown = true; }
    typeTick();
    if (D.wantNext >= 0 && !D.trans && D.wantNext === D.sc + 1) startTransition(D.wantNext);
    // autoplay waits for the typing to end and leaves time to read
    if (D.auto && !D.trans && D.bt > b.delay + b.dur + b.hold && D.textShown && !TW.active && D.T - TW.doneAt > 2.5) D.next();
    D.fade += ((D.black ? 1 : 0) - D.fade) * Math.min(1, dt * 6);
    A.frame();
    render();
    A.endFrame();
    counters();
  }

  function fail(s) {
    D.failed = true;
    const m = $('#msg');
    m.textContent = s;
    m.classList.add('on');
    $('#load')?.remove();
  }

  // ---------- boot ----------
  D.boot = () => {
    const touch = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
    if (touch) return fail('Эта презентация сделана для компьютера. Откройте её на ноутбуке или ПК.');
    const cv = $('#stage');
    if (!G.init(cv)) return fail('Браузер не поддерживает WebGL 2. Откройте презентацию в свежем Chrome, Edge или Firefox.');
    D.finalP = G.program('final', FINAL);
    for (const s of D.scenes) s.init(G);
    // the scene to show first compiles first; transitions after it
    D.trP = {};
    for (const k in TRANS) D.trP[k] = G.program('tr-' + k, TR_HEAD + TRANS[k]);
    D.tA = G.target(1, 1); D.tB = G.target(1, 1); D.tM = G.target(1, 1);
    gpu.ext = G.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    resize();
    addEventListener('resize', resize);

    // #ocean-2 opens scene "ocean" at its second beat
    const m = /^#([\w-]+?)(?:-(\d+))?$/.exec(location.hash);
    if (m) {
      const i = D.scenes.findIndex((s) => s.id === m[1]);
      if (i >= 0) { D.sc = i; D.bi = Math.min(Math.max((+m[2] || 1) - 1, 0), D.scenes[i].beats.length - 1); }
    }

    addEventListener('keydown', key);
    cv.addEventListener('click', () => { A.start(); D.next(); cv.focus(); });
    $('#over').addEventListener('click', () => toggleOverview(false));
    let idle = 0;
    addEventListener('mousemove', () => { document.body.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.add('idle'), 2500); });
    document.addEventListener('visibilitychange', () => A.suspend(document.hidden));
    cv.focus();
    requestAnimationFrame(loop);
  };
})();
