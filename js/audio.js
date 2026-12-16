// Sound made in the browser: looping noise beds shaped by filters, and short one-shot effects. No audio files.
(() => {
  const A = (window.A = { ctx: null, muted: false, vol: 0.85, beds: {}, touched: new Set() });

  function noiseBuffer(ctx, kind) {
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (kind === 'white') d[i] = w * 0.5;
        else if (kind === 'pink') {
          b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
          d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11;
        } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
      }
    }
    return buf;
  }

  function impulse(ctx, seconds, decay) {
    const len = Math.round(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  // Audio may only start after the person presses a key or clicks.
  A.start = () => {
    if (A.ctx) { if (A.ctx.state === 'suspended' && !document.hidden) A.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    let ctx;
    try { ctx = A.ctx = new AC(); } catch (e) { return; }
    A.out = ctx.createGain();
    A.out.gain.value = A.muted ? 0 : A.vol;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.3;
    A.out.connect(comp).connect(ctx.destination);
    A.comp = comp;
    A.buf = { white: noiseBuffer(ctx, 'white'), pink: noiseBuffer(ctx, 'pink'), brown: noiseBuffer(ctx, 'brown') };
    A.verb = ctx.createConvolver();
    A.verb.buffer = impulse(ctx, 3.2, 2.6);
    A.send = ctx.createGain();
    A.send.gain.value = 0.55;
    A.send.connect(A.verb).connect(A.out);
    A.tw = typewriterBank(ctx);
  };

  A.setMuted = (m) => {
    A.muted = m;
    if (A.out) A.out.gain.setTargetAtTime(m ? 0 : A.vol, A.ctx.currentTime, 0.15);
  };

  A.suspend = (hidden) => {
    if (!A.ctx) return;
    if (hidden) A.ctx.suspend(); else A.ctx.resume();
  };

  // A bed is created on first use and fades out by itself when no scene sets it.
  A.bed = (name, o = {}) => {
    if (!A.ctx) return null;
    let b = A.beds[name];
    if (!b) {
      const ctx = A.ctx;
      const src = ctx.createBufferSource();
      src.buffer = A.buf[o.buf || 'pink'];
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = o.type || 'lowpass';
      f.frequency.value = o.freq || 800;
      f.Q.value = o.q ?? 0.7;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(A.out);
      if (o.send) { const s = ctx.createGain(); s.gain.value = o.send; g.connect(s).connect(A.send); }
      src.start(0, Math.random() * 3.5);
      b = A.beds[name] = { src, f, g };
    }
    return b;
  };

  A.set = (name, gain, freq) => {
    const b = A.beds[name];
    if (!b) return;
    const t = A.ctx.currentTime;
    b.g.gain.setTargetAtTime(Math.max(0, gain), t, 0.12);
    if (freq != null) b.f.frequency.setTargetAtTime(freq, t, 0.12);
    A.touched.add(name);
  };

  A.frame = () => A.touched.clear();
  A.endFrame = () => {
    if (!A.ctx) return;
    for (const n in A.beds) if (!A.touched.has(n)) A.beds[n].g.gain.setTargetAtTime(0, A.ctx.currentTime, 0.4);
  };

  function env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  // Short effects by name.
  A.hit = (kind, o = {}) => {
    if (!A.ctx || A.muted) return;
    const ctx = A.ctx, t = ctx.currentTime, gain = o.gain ?? 1;
    if (kind === 'splash') {
      const s = ctx.createBufferSource(); s.buffer = A.buf.white;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.7;
      f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(260, t + 1.1);
      const g = ctx.createGain(); env(g, t, 0.9 * gain, 0.015, 1.3);
      s.connect(f).connect(g).connect(A.out); g.connect(A.send);
      s.start(t, Math.random() * 2); s.stop(t + 1.6);
    } else if (kind === 'bubble') {
      const o1 = ctx.createOscillator(); o1.type = 'sine';
      const f0 = 260 + Math.random() * 520;
      o1.frequency.setValueAtTime(f0, t); o1.frequency.exponentialRampToValueAtTime(f0 * (2 + Math.random()), t + 0.09);
      const g = ctx.createGain(); env(g, t, 0.07 * gain, 0.004, 0.1);
      const p = ctx.createStereoPanner(); p.pan.value = Math.random() * 1.6 - 0.8;
      o1.connect(g).connect(p).connect(A.out); p.connect(A.send);
      o1.start(t); o1.stop(t + 0.15);
    } else if (kind === 'whoosh') {
      const s = ctx.createBufferSource(); s.buffer = A.buf.pink;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.1;
      f.frequency.setValueAtTime(250, t); f.frequency.exponentialRampToValueAtTime(1600, t + 0.7); f.frequency.exponentialRampToValueAtTime(400, t + 1.6);
      const g = ctx.createGain(); env(g, t, 0.35 * gain, 0.6, 1.1);
      s.connect(f).connect(g).connect(A.out); g.connect(A.send);
      s.start(t, Math.random() * 2); s.stop(t + 1.9);
    } else if (kind === 'step') {
      const o1 = ctx.createOscillator(); o1.type = 'sine';
      o1.frequency.setValueAtTime(880, t); o1.frequency.exponentialRampToValueAtTime(660, t + 0.12);
      const g = ctx.createGain(); env(g, t, 0.025 * gain, 0.005, 0.35);
      o1.connect(g).connect(A.out); g.connect(A.send);
      o1.start(t); o1.stop(t + 0.45);
    } else if (kind === 'clock') {
      // a wall clock in a quiet classroom: tick (o.tock: the lower tock)
      noiseHit(t, 'bandpass', o.tock ? 2600 : 3400, 2.5, 0.0005, 0.006, 0.22 * gain, 0.0, o.pan ?? 0.35);
      toneHit(t, o.tock ? 1650 : 2150, o.tock ? 1650 : 2150, 0.018, 0.05 * gain, 0.05, o.pan ?? 0.35);
    } else if (kind === 'mouse') {
      noiseHit(t, 'bandpass', 4200, 1.5, 0.0005, 0.004, 0.35 * gain, 0.02, 0);
      toneHit(t, 1250, 1100, 0.012, 0.08 * gain, 0.02, 0);
      noiseHit(t + 0.075, 'bandpass', 3600, 1.5, 0.0005, 0.003, 0.18 * gain, 0.02, 0);
    } else if (kind === 'clack') {
      // a piece of the slide hitting the floor and bouncing once
      const f = 600 + Math.random() * 500;
      for (const [dt, k] of [[0, 1], [0.09 + Math.random() * 0.05, 0.35]]) {
        noiseHit(t + dt, 'bandpass', 1800 + Math.random() * 900, 1.6, 0.0008, 0.012, 0.5 * gain * k, 0.12, o.pan ?? 0);
        toneHit(t + dt, f, f * 0.9, 0.035, 0.12 * gain * k, 0.12, o.pan ?? 0);
      }
    } else if (kind === 'thud') {
      // something big and wooden lands: low boom, body knock, a long room tail
      toneHit(t, 95, 48, 0.45, 0.9 * gain, 0.5, 0);
      toneHit(t, 190, 150, 0.09, 0.35 * gain, 0.5, 0);
      noiseHit(t, 'lowpass', 420, 0.8, 0.002, 0.16, 0.9 * gain, 0.6, 0);
    } else if (kind === 'swell') {
      // something is about to change: air rising, a faint shimmer on top
      const s = ctx.createBufferSource(); s.buffer = A.buf.white;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8;
      f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(5000, t + 2.6);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22 * gain, t + 2.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
      s.connect(f).connect(g).connect(A.out); g.connect(A.send);
      s.start(t, Math.random() * 2); s.stop(t + 3.5);
      for (const fr of [1318.5, 1975.5, 2637]) toneHit(t + 1.2 + Math.random() * 0.6, fr, fr, 2.2, 0.025 * gain, 0.8, Math.random() - 0.5, 1.0);
    } else if (kind === 'slosh') {
      const s = ctx.createBufferSource(); s.buffer = A.buf.pink;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.4;
      f.frequency.setValueAtTime(500, t);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 5.5;
      const lg = ctx.createGain(); lg.gain.value = 280; lfo.connect(lg).connect(f.frequency);
      const g = ctx.createGain(); env(g, t, 0.5 * gain, 0.25, 1.3);
      s.connect(f).connect(g).connect(A.out); g.connect(A.send);
      s.start(t, Math.random() * 2); s.stop(t + 1.8); lfo.start(t); lfo.stop(t + 1.8);
    } else if (kind === 'plink' || kind === 'drip') {
      // a drop into water: the trapped air bubble rings with a rising pitch
      const small = kind === 'drip';
      const f0 = (small ? 1100 : 650) * (0.9 + Math.random() * 0.2);
      toneHit(t, f0, f0 * (small ? 2.2 : 2.6), small ? 0.06 : 0.11, (small ? 0.16 : 0.32) * gain, 0.35, o.pan ?? 0);
      noiseHit(t, 'highpass', 2200, 0.7, 0.001, small ? 0.03 : 0.07, (small ? 0.06 : 0.18) * gain, 0.2, o.pan ?? 0);
    } else if (kind === 'thunder') {
      // a crack if close, then a long rolling rumble
      const s = ctx.createBufferSource(); s.buffer = A.buf.brown;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.5;
      f.frequency.setValueAtTime(1400, t); f.frequency.exponentialRampToValueAtTime(110, t + 3.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1.0 * gain, t + 0.06);
      for (let k = 1; k <= 6; k++) g.gain.exponentialRampToValueAtTime((0.35 + Math.random() * 0.55) * gain * Math.exp(-k * 0.35), t + k * 0.55);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 5.2);
      s.connect(f).connect(g).connect(A.out); g.connect(A.send);
      s.start(t, Math.random() * 2); s.stop(t + 5.3);
      if (o.close) noiseHit(t, 'bandpass', 2400, 0.8, 0.001, 0.06, 0.6 * gain, 0.4, 0);
    } else if (kind === 'crack') {
      // ice splitting: a sharp snap and a deep boom travelling through the glacier
      noiseHit(t, 'highpass', 1500, 0.7, 0.0005, 0.012, 0.6 * gain, 0.5, o.pan ?? 0);
      toneHit(t, 140, 45, 0.7, 0.55 * gain, 0.7, o.pan ?? 0);
      toneHit(t + 0.02, 900, 380, 0.25, 0.05 * gain, 0.7, o.pan ?? 0);
    } else if (kind === 'bird') {
      // a bird far off: two or three quick rising whistles
      const n = 2 + ((Math.random() * 2) | 0), f = 2600 + Math.random() * 1400;
      for (let i = 0; i < n; i++) {
        const fi = f * (1 + 0.12 * Math.random());
        toneHit(t + i * (0.11 + Math.random() * 0.05), fi, fi * 1.32, 0.07, 0.035 * gain, 0.55, o.pan ?? 0, 0.006);
      }
    } else if (kind === 'chime') {
      // a crystal ringing (o.f: pitch)
      const f0 = o.f || 1760;
      toneHit(t, f0, f0, 1.6, 0.06 * gain, 0.7, o.pan ?? 0, 0.002);
      toneHit(t, f0 * 2.76, f0 * 2.76, 0.5, 0.015 * gain, 0.7, o.pan ?? 0, 0.002);
    }
  };

  // One sine (or other) blip gliding from f0 to f1, with a reverb share.
  function toneHit(t, f0, f1, dur, peak, wet, pan, attack = 0.002, type = 'sine') {
    const ctx = A.ctx;
    const o1 = ctx.createOscillator(); o1.type = type;
    o1.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o1.frequency.exponentialRampToValueAtTime(f1, t + Math.min(dur, 0.12));
    const g = ctx.createGain(); env(g, t, peak, attack, dur);
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    o1.connect(g).connect(p).connect(A.out);
    if (wet) { const s = ctx.createGain(); s.gain.value = wet; p.connect(s).connect(A.send); }
    o1.start(t); o1.stop(t + attack + dur + 0.05);
  }
  // A filtered burst of noise.
  function noiseHit(t, type, freq, q, attack, dur, peak, wet, pan) {
    const ctx = A.ctx;
    const s = ctx.createBufferSource(); s.buffer = A.buf.white;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); env(g, t, peak, attack, dur);
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    s.connect(f).connect(g).connect(p).connect(A.out);
    if (wet) { const w = ctx.createGain(); w.gain.value = wet; p.connect(w).connect(A.send); }
    s.start(t, Math.random() * 3); s.stop(t + attack + dur + 0.05);
  }

  // A soft chord that holds while a scene sets it (like a bed): sines through a low-pass.
  A.drone = (name, freqs, o = {}) => {
    if (!A.ctx) return null;
    let b = A.beds[name];
    if (!b) {
      const ctx = A.ctx;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.freq || 1800; f.Q.value = 0.5;
      const g = ctx.createGain(); g.gain.value = 0;
      f.connect(g).connect(A.out);
      if (o.send) { const s = ctx.createGain(); s.gain.value = o.send; g.connect(s).connect(A.send); }
      const oscs = freqs.map((fr, i) => {
        const osc = ctx.createOscillator(); osc.type = o.type || 'sine';
        osc.frequency.value = fr; osc.detune.value = (i % 2 ? 1 : -1) * (o.detune ?? 4);
        const og = ctx.createGain(); og.gain.value = 1 / freqs.length;
        osc.connect(og).connect(f); osc.start();
        return osc;
      });
      b = A.beds[name] = { src: oscs, f, g };
    }
    return b;
  };

  // ---------- typewriter ----------
  // Each sound is drawn sample by sample once, at start, then played back with small random changes.

  // A two-pole filter run sample by sample (RBJ cookbook): 'lp', 'hp' or 'bp'.
  function filt(type, f, q, sr) {
    const w = (2 * Math.PI * f) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q);
    let b0, b1, b2;
    if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; }
    else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2; }
    else { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2; }
    const a0 = 1 + al, a1 = -2 * cs, a2 = 1 - al;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (x) => {
      const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      return y;
    };
  }

  function draw(ctx, sec, fn, top = 7000) {
    const sr = ctx.sampleRate, n = Math.round(sr * sec);
    const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
    const lp = filt('lp', top, 0.6, sr); // no hiss above this: a metal-and-wood machine, not a spray
    for (let i = 0; i < n; i++) d[i] = lp(fn(i / sr, Math.random() * 2 - 1));
    let pk = 0;
    for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(d[i]));
    const tail = Math.min(n, Math.round(sr * 0.004));
    for (let i = 0; i < n; i++) d[i] *= (0.9 / (pk || 1)) * Math.min(1, (n - 1 - i) / tail);
    return buf;
  }

  function typewriterBank(ctx) {
    const sr = ctx.sampleRate;

    // A letter: the type bar hits the paper on the roller (sharp clack), the machine body answers (thock),
    // the bar rings a little, and the carriage moves one step (a small click a moment later).
    const key = (heavy) => {
      const clack = filt('bp', 1700 + Math.random() * 1300, 1.5, sr);
      const body = filt('lp', heavy ? 700 : 1000, 0.8, sr);
      const esc = filt('bp', 3800 + Math.random() * 900, 2.2, sr);
      const f0 = (heavy ? 140 : 200) + Math.random() * 60;
      const ring = [2800 + Math.random() * 500, 4300 + Math.random() * 700, 6600 + Math.random() * 900];
      const t2 = 0.017 + Math.random() * 0.012;
      let ph = 0;
      return draw(ctx, 0.16, (t, w) => {
        let s = clack(w) * Math.exp(-t / 0.0045) * 3.2;
        s += body(w) * Math.exp(-t / 0.012) * (heavy ? 1.5 : 0.8);
        ph += (2 * Math.PI * f0 * (1 - 0.35 * Math.min(t / 0.04, 1))) / sr;
        s += Math.sin(ph) * Math.exp(-t / 0.028) * (heavy ? 0.6 : 0.3);
        for (let k = 0; k < 3; k++) s += Math.sin(2 * Math.PI * ring[k] * t) * Math.exp(-t / (0.018 - k * 0.004)) * 0.04;
        const e = esc(w);
        if (t > t2) s += e * Math.exp(-(t - t2) / 0.003) * 1.6;
        return s;
      });
    };

    // The space bar: a dull wooden knock and the carriage step.
    const space = () => {
      const lp = filt('lp', 650, 0.8, sr), hp = filt('bp', 3200, 2, sr);
      let ph = 0;
      return draw(ctx, 0.14, (t, w) => {
        let s = lp(w) * Math.exp(-t / 0.018) * 1.6;
        ph += (2 * Math.PI * 105 * (1 - 0.3 * Math.min(t / 0.05, 1))) / sr;
        s += Math.sin(ph) * Math.exp(-t / 0.04) * 0.5;
        const h = hp(w);
        if (t > 0.013) s += h * Math.exp(-(t - 0.013) / 0.003) * 0.55;
        return s;
      });
    };

    // Carriage return: the ratchet clicks faster and faster as the carriage slides, then hits the stop.
    const ret = () => {
      const hp = filt('bp', 3300, 2.5, sr), slide = filt('bp', 900, 0.7, sr), bang = filt('lp', 550, 0.9, sr);
      const clicks = [];
      for (let tc = 0.03, gap = 0.032; tc < 0.4; tc += gap, gap = Math.max(0.011, gap * 0.88)) clicks.push(tc);
      const tb = 0.43;
      let ph = 0;
      return draw(ctx, 0.7, (t, w) => {
        const win = t < tb ? Math.sin((Math.PI * t) / tb) : 0;
        let s = slide(w) * 0.22 * win;
        const h = hp(w);
        let e = 0;
        for (const c of clicks) { const u = t - c; if (u >= 0 && u < 0.015) e += Math.exp(-u / 0.0022); }
        s += h * e * 0.9;
        const b = bang(w);
        if (t >= tb) {
          ph += (2 * Math.PI * 82) / sr;
          s += b * Math.exp(-(t - tb) / 0.03) * 2.4 + Math.sin(ph) * Math.exp(-(t - tb) / 0.07) * 0.9;
        }
        return s;
      });
    };

    // The little bell at the end of a line.
    const bell = () => {
      const hp = filt('hp', 3000, 0.7, sr);
      const parts = [[2350, 1, 0.9], [5450, 0.3, 0.4], [3610, 0.16, 0.6]];
      return draw(ctx, 1.5, (t, w) => {
        let s = hp(w) * Math.exp(-t / 0.003) * 0.25;
        for (const [f, a, dcy] of parts) s += Math.sin(2 * Math.PI * f * t) * a * Math.exp(-t / dcy);
        return s * Math.min(1, t / 0.001);
      }, 12000);
    };

    // One click of a counter's wheel.
    const tick = () => {
      const bp = filt('bp', 3600, 1.8, sr);
      return draw(ctx, 0.03, (t, w) => bp(w) * Math.exp(-t / 0.0018) * 2 + Math.sin(2 * Math.PI * 1900 * t) * Math.exp(-t / 0.006) * 0.3);
    };

    return {
      keys: Array.from({ length: 7 }, () => key(false)),
      heavy: Array.from({ length: 4 }, () => key(true)),
      space: [space(), space()],
      ret: ret(),
      bell: bell(),
      tick: tick(),
    };
  }

  const pick = (a) => a[(Math.random() * a.length) | 0];
  // 'key' (o.heavy for big letters), 'space', 'return', 'bell', 'tick'; o.pan places it left or right
  A.type = (kind, o = {}) => {
    if (!A.ctx || A.muted || !A.tw) return;
    const ctx = A.ctx, t = ctx.currentTime, tw = A.tw;
    let buf, gain, rate = 1, wet = 0.1;
    if (kind === 'key') { buf = pick(o.heavy ? tw.heavy : tw.keys); gain = o.heavy ? 0.56 : 0.47; rate = 0.93 + Math.random() * 0.14; }
    else if (kind === 'space') { buf = pick(tw.space); gain = 0.3; rate = 0.94 + Math.random() * 0.12; }
    else if (kind === 'return') { buf = tw.ret; gain = 0.4; }
    else if (kind === 'bell') { buf = tw.bell; gain = 0.1; wet = 0.45; }
    else { buf = tw.tick; gain = 0.13; rate = 0.9 + Math.random() * 0.2; wet = 0.05; }
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain * (o.gain ?? 1);
    const p = ctx.createStereoPanner();
    if (kind === 'return') { p.pan.setValueAtTime(0.55, t); p.pan.linearRampToValueAtTime(-0.55, t + 0.43); }
    else p.pan.value = o.pan ?? 0;
    const send = ctx.createGain();
    send.gain.value = wet;
    s.connect(g).connect(p).connect(A.out);
    p.connect(send).connect(A.send);
    s.start(t);
  };
})();
