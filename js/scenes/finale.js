// Scene "Финал": a drop of water comes out of the starlight, and we follow it all the way down:
// from space to the Earth, through the sea of clouds at sunset, and into the very glass we began with.
// It reuses the other scenes' pictures (window.SPACE, window.CLOUD, window.GLASS): nothing new to build.
(() => {
  const { cam, uniforms: glassU, LV } = window.GLASS;
  const deg = D.deg;
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const add = (a, b, s = 1) => a.map((x, i) => x + b[i] * s);
  const mixv = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // a camera looking along f, its top toward up
  const lookRot = (f, up) => {
    const r = norm(cross(f, up));
    return [...r, ...cross(r, f), ...f];
  };

  // ---- the chase's timing (beat 1 runs on real time) ----
  const SPACE_END = 3.4, CLOUD_IN = 4.6;    // space → clouds, crossfaded
  const CLOUD_END = 8.8, GLASS_IN = 9.8;    // inside the cloud, all white → the room
  const DROP_T0 = 9.4, DROP_Y0 = 3.0, G_FALL = 0.9;
  const HIT = DROP_T0 + Math.sqrt((2 * (DROP_Y0 - LV)) / G_FALL);

  // ---- 1. space: from the last view of the space scene (toward the star) down to a spot at sunset ----
  // where on the Earth we fall: the western Pacific near the equator, where the sun is setting over scattered clouds
  const GP = norm([0.521, 0.315, 0.793]);
  const NORTH = norm(add([0, 1, 0], GP, -GP[1]));           // the way "up" along the ground there
  const SIDE = norm(cross(GP, NORTH));
  function spaceShot(tau) {
    const k = window.SPACE.endKey();
    const P0 = k.slice(0, 3), L0 = norm(add(k.slice(3, 6), P0, -1));
    // height above the ground, in Earth radii: falls away exponentially, from 1.6 down to about 10 km
    const s = D.clamp((tau - 0.6) / 4.0);
    const u = 0.65 * s + 0.35 * s * s * (3 - 2 * s);
    const a = 1.6 * Math.pow(0.0025 / 1.6, u);
    // coming in at a slant, more and more straight down
    const Pd = add(add(GP, GP, a), SIDE, a * 0.7);
    const b = D.smooth(0.4, 2.6, tau);
    const pos = mixv(P0, Pd, b);
    const down = D.smooth(2.0, 4.2, tau);
    const fd = norm(mixv(norm(add(GP, pos, -1)), GP.map((x) => -x), down));
    const f = norm(mixv(L0, fd, D.smooth(0.3, 2.8, tau)));
    const up = norm(mixv([0, 1, 0], NORTH, down));
    const rot = lookRot(f, up);
    const tan = Math.tan(D.mix(50, 46, b) / 2 * deg);
    // the drop: out of the starlight it comes up close, then falls with us, just below the middle of the picture
    const dn = a * 0.11;
    const dist = D.mix(0.6, dn, D.smooth(0.2, 2.4, tau));
    const drop = add(add(pos, f, dist), rot.slice(3, 6), -dist * 0.14);
    return { pos, rot, tan, drop: [...drop, dn * 0.075], a };
  }

  // ---- 2. the sea of clouds (the cloud scene's sky, far from its thunderstorm), seen from above ----
  function cloudShot(tau, T) {
    const v = D.smooth(SPACE_END, CLOUD_END, tau);
    const y = 1.5 + 51.5 * Math.exp(-1.06 * (tau - SPACE_END));   // km: from 50 km down, slowing, into the cloud
    const yaw = (35 + tau * 7) * deg;                       // turning slowly as we fall
    const pos = [30 + Math.sin(T * 0.3) * 0.02, y, 10];
    const tilt = D.mix(10, 2, v) * deg;
    const f = norm([-Math.sin(yaw) * Math.sin(tilt), -Math.cos(tilt), -Math.cos(yaw) * Math.sin(tilt)]);
    const rot = lookRot(f, [-Math.sin(yaw), 0, -Math.cos(yaw)]);
    const tan = Math.tan(46 / 2 * deg);
    const dd = 0.03 + (y - 1.5) * 0.02;
    const drop = add(add(pos, f, dd), rot.slice(3, 6), -dd * 0.14);
    return { pos, rot, tan, drop: [...drop, dd * 0.075] };
  }

  // ---- 3. the glass: from straight above we follow the drop down into it, then swing round to look at it ----
  // keys: tau, composition, look-at height, half the visible height there, yaw, pitch, view (as in the glass scene)
  const KG = [
    [CLOUD_END, 0, DROP_Y0, 0.25, 20, -86, 40],
    [HIT, 0, LV, 0.28, 24, -85, 40],
    [HIT + 1.4, 0.1, LV, 0.36, 24, -66, 40],
    [16, 0.6, 0.66, 0.5, 18, -16, 40],
    [26, 0.45, 0.62, 0.8, 2, -6, 28],
  ];
  function dropY(tl) {
    if (tl < DROP_T0) return DROP_Y0;
    return Math.max(DROP_Y0 - 0.5 * G_FALL * (tl - DROP_T0) ** 2, LV);
  }
  function glassShot(tau, tl, T) {
    const k = D.track(KG, tau);
    const y = dropY(tl);
    if (tl < HIT) k[1] = y;                                  // keep the falling drop in the middle
    const c = cam(k, T, D.smooth(HIT, 16, tau));
    // the drop, and after it goes in, the little jet of water that kicks back up
    let drop = [0, 0, 0, 0];
    if (tl < HIT) drop = [0, y, 0, 0.03];
    const a = tl - HIT;
    if (a > 0.15 && a < 0.75) drop = [0, LV + 0.07 * Math.sin((Math.PI * (a - 0.15)) / 0.6), 0, 0.013];
    return { c, drop, ring: [tl - HIT, 1] };
  }

  let tX = null, tY = null, lastTl = 0, lastBi = -1, lastTau = 0;

  D.scene({
    id: 'finale',
    title: 'Финал',
    enter: 'fade',
    enterDur: 0.9,
    beats: [
      {
        dur: 16, hold: 5, ta: 12.2, lin: true,
        text: '<p class="q">Посмотри ещё раз на&nbsp;этот стакан.</p><h1>Эта вода была океаном,<br>облаком, льдом и&nbsp;рекой.</h1><p class="after">И&nbsp;ещё не&nbsp;раз ими станет.</p>',
        notes: 'Капля из межзвёздного облака падает на Землю: сквозь атмосферу, сквозь облака — и прямо в наш стакан. Капля в нём прошла весь круг: испарилась из океана, стала облаком, снежинкой и льдом, растаяла, пробежала по реке и вернулась в море. Этот круговорот никогда не останавливается.',
      },
      {
        dur: 8, hold: 0, ta: 1.6,
        text: '<h1 class="big">Береги её.</h1><p class="after">Спасибо!</p>',
        notes: 'Новой воды на Земле не появляется: мы пользуемся той же водой, что и миллионы лет назад. Поэтому её важно беречь: не тратить зря и не загрязнять. Спасибо за внимание!',
      },
    ],
    init(G) {
      this.G = G;
      tX = G.target(1, 1);
      tY = G.target(1, 1);
      // the other scenes' programs: already being built for them
      this.progs = [...window.SPACE.progs, ...window.CLOUD.progs, D.scenes.find((s) => s.id === 'glass').P];
    },
    render(st, target) {
      const G = this.G, tau = st.tau, T = st.T;
      const b = this.beats[st.bi];
      const tl = st.bi === 0 ? b.start + st.bt - b.delay : tau;   // the chase keeps real time
      st.tl = tl;
      this.tl = tl;
      // what to draw: one picture, or two being crossfaded
      const parts = [];
      if (tau < CLOUD_IN) parts.push('space');
      if (tau > SPACE_END && tau < GLASS_IN) parts.push('cloud');
      if (tau > CLOUD_END) parts.push('glass');
      const drawPart = (name, to) => {
        if (name === 'space') {
          const s = spaceShot(tau);
          G.draw(window.SPACE.P, window.SPACE.uniforms({
            pos: s.pos, rot: s.rot, tan: s.tan, T, spin: window.SPACE.spinAt(26 + tl),
            balls: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...s.drop], glow: D.mix(1, 0.3, D.smooth(0.5, 3, tau)),
          }), to);
          st.focus = D.project(s.drop, s.pos, s.rot, s.tan);
        } else if (name === 'cloud') {
          const s = cloudShot(tau, T);
          window.CLOUD.draw(window.CLOUD.uniforms({ pos: s.pos, rot: s.rot, tan: s.tan, T, cov: 0.8, drop: s.drop, steps: 190, dtk: 0.4 }), to);
          st.focus = D.project(s.drop, s.pos, s.rot, s.tan);
        } else {
          const g = glassShot(tau, tl, T);
          G.draw(D.scenes.find((s) => s.id === 'glass').P, glassU(g.c, { drop: g.drop, ring: g.ring, warm: D.mix(1.0, 1.15, D.smooth(16, 22, tau)) }), to);
          st.focus = D.project([0, Math.max(dropY(tl), LV), 0], g.c.pos, g.c.rot, g.c.tan);
        }
      };
      if (parts.length === 1) drawPart(parts[0], target);
      else {
        G.size(tX, target.w, target.h);
        G.size(tY, target.w, target.h);
        drawPart(parts[0], tX);
        drawPart(parts[1], tY);
        const p = parts[0] === 'space' ? D.smooth(SPACE_END, CLOUD_IN, tau) : D.smooth(CLOUD_END, GLASS_IN, tau);
        G.draw(D.trP.fade, { tA: tX, tB: tY, uP: p, uC: [0.5, 0.5], uTime: T }, target);
      }
      // the light: dark space, the glowing evening sky, the warm room
      const wC = D.smooth(SPACE_END, CLOUD_IN, tau), wG = D.smooth(CLOUD_END, GLASS_IN, tau);
      // (inside the cloud it is bright white all round: open up)
      st.exp = D.mix(D.mix(1.0, D.mix(0.7, 1.15, D.smooth(6.8, 8.6, tau)), wC), D.mix(1.1, 1.0, D.smooth(16, 22, tau)), wG);
      st.shade = 0.3 * wG;
    },
    sound(st, A) {
      const tl = this.tl ?? st.tau, prevL = lastTl, tau = st.tau, prevT = lastTau;
      lastTl = tl; lastTau = tau;
      if (!A.ctx) return;
      const room = D.smooth(CLOUD_END, GLASS_IN + 0.5, tau);
      // the wind of the fall: rising as we drop through the air, gone in the quiet room
      A.bed('fall', { buf: 'pink', type: 'bandpass', freq: 500, q: 0.7, send: 0.35 });
      A.bed('room', { buf: 'brown', type: 'lowpass', freq: 240, send: 0.1 });
      A.bed('air', { buf: 'pink', type: 'bandpass', freq: 1300, q: 0.6 });
      A.drone('home', [130.81, 196.0, 261.63, 329.63, 392.0], { type: 'sine', detune: 5, freq: 1400, send: 0.8 });
      A.set('fall', 0.28 * D.smooth(1.5, 5, tau) * (1 - room), 300 + 1300 * D.smooth(1, CLOUD_END, tau));
      A.set('room', 0.2 * room);
      A.set('air', 0.025 * room);
      A.set('home', (0.04 + 0.03 * room + 0.04 * D.smooth(16, 20, tau)));
      if (prevT < 0.4 && tau >= 0.4 && tau - prevT < 0.5) A.hit('chime', { f: 1318.51, gain: 1.1, pan: -0.3 });
      if (prevT < CLOUD_END && tau >= CLOUD_END && tau - prevT < 0.5) A.hit('whoosh', { gain: 0.7 });
      if (prevL < HIT && tl >= HIT && tl - prevL < 0.5) A.hit('plink', { gain: 1.2 });
      if (st.bi === 1 && lastBi !== 1) A.hit('swell', { gain: 0.7 });
      lastBi = st.bi;
    },
  });
})();
