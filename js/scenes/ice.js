// Scene "Ледник": down into a crevasse of blue glacier ice, then up toward the light where the icicles drip.
(() => {
  const FRAG = `
precision highp sampler3D;
uniform vec3 uCam;
uniform mat3 uRot;
uniform float uTan;
uniform vec3 uSun;
uniform float uMelt;      // 0 deep cold, 1 warm: wet walls, dripping icicles
uniform vec4 uHero[3];    // three icicles near the camera: x, z, length, radius
uniform vec4 uDrop[3];    // drops: centre and radius (radius 0: none)
uniform float uDropS[3];  // how far each drop is stretched along its fall (motion blur)
uniform int uSteps;
uniform sampler3D tVol;

const float PI = 3.14159265;

float cx(float z){ return sin(z * 0.13) * 0.9 + sin(z * 0.31 + 1.0) * 0.3; }   // the crack wanders
float halfW(float y){ return max(0.04, 1.7 + 0.13 * y); }                        // wide at the top, closing far below

// distance to the ice, positive in the air (inside the crack or above the glacier).
// The top edge is a smooth lip that hangs out over the crack; under it the walls step back,
// and below that they are rough, in horizontal layers of old snow.
// the noise read smoothly between its cells: plain reading leaves flat facets that glint like tiles
vec4 tsm(vec3 p){
  vec3 q = p * 64.0 - 0.5, i = floor(q), f = q - i;
  return texture(tVol, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 64.0);
}
float walls(vec3 p){
  float rough = smoothstep(-0.2, -0.9, p.y);
  float n = tsm(p * vec3(0.07, 0.15, 0.07)).g;
  // (read along skewed axes, so its cells never line up into rows along the crack)
  float n2 = tsm(vec3(p.x * 0.24 + p.z * 0.18, p.y * 0.5 + p.z * 0.11, p.z * 0.24 - p.x * 0.18)).r;
  float under = smoothstep(-0.22, -0.75, p.y) * 0.72;
  float crack = halfW(p.y) + under - abs(p.x - cx(p.z)) + ((n - 0.5) * 0.75 + (n2 - 0.5) * 0.18) * rough + (n2 - 0.5) * 0.05;
  float top = p.y + (n2 - 0.5) * 0.08;
  return max(crack, top) * 0.7;
}
float cone(vec3 q, float L, float R, float seed){
  float k = clamp(-q.y / L, 0.0, 1.0);
  float rings = 1.0 + 0.1 * sin(q.y * 55.0 + seed * 20.0) * (1.0 - k);   // little rings of refrozen drips
  float d = length(q.xz + vec2(0.03, 0.0) * k * k * (seed - 0.5)) - (R * (1.0 - k) * rings + 0.002);
  return max(d, max(q.y - 0.1, -q.y - L)) * 0.8;
}
// icicles hanging from both lips (their tops are frozen into the lip), plus three close ones the drops fall from
const float TOPY = -0.14;
float icicles(vec3 p){
  const float S = 0.36;
  float id = floor(p.z / S), zc = (id + 0.5) * S;
  float side = sign(p.x - cx(zc));
  float h = hash12(vec2(id, side));
  float xc = cx(zc) + side * (1.78 + (h - 0.5) * 0.1);
  float d = cone(p - vec3(xc, TOPY, zc), 0.2 + 1.1 * h * h, 0.035 + 0.04 * h, h);
  for(int i = 0; i < 3; i++) d = min(d, cone(p - vec3(uHero[i].x, TOPY, uHero[i].y), uHero[i].z, uHero[i].w, float(i) * 0.3 + 0.2));
  return d;
}
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
// the icicles grow out of the ice: a little fillet where they meet it
float map(vec3 p){ return smin(walls(p), icicles(p), 0.05); }

vec3 nrm(vec3 p){
  const vec2 e = vec2(0.004, -0.004);
  return normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
}

vec3 sky(vec3 rd){
  vec3 c = mix(vec3(0.7, 0.82, 1.0), vec3(0.12, 0.32, 0.8), smoothstep(0.0, 0.7, rd.y)) * 2.0;
  // far mountains, white and hazy, along the horizon
  float az = atan(rd.x, -rd.z);
  float m = 0.035 + noise(vec2(az * 5.0, 0.0)) * 0.07 + noise(vec2(az * 17.0, 3.0)) * 0.02;
  c = mix(c, mix(vec3(0.75, 0.82, 0.95), vec3(0.45, 0.55, 0.75), smoothstep(0.0, m, rd.y)) * 1.6, step(rd.y, m) * 0.85);
  c = mix(c, c * vec3(1.1, 1.0, 0.88), uMelt);
  float s = max(dot(rd, uSun), 0.0);
  vec3 sc = mix(vec3(1.0, 0.92, 0.8), vec3(1.0, 0.78, 0.5), uMelt);
  c += sc * (pow(s, 6.0) * 0.6 * uMelt + pow(s, 30.0) * 1.2 + smoothstep(0.9997, 0.99995, s) * 25.0) * (0.6 + 0.5 * uMelt);
  return c;
}

// the deep blue haze that fills the crack
vec3 fogCol(float y){ return mix(vec3(0.0, 0.008, 0.035), vec3(0.06, 0.26, 0.55), exp(min(y, 0.0) * 0.4)); }

// what clear ice or water shows of the world in a direction, from inside the crack at height y
vec3 envAt(vec3 d, float y){
  vec3 walls_ = mix(fogCol(y - 1.5), vec3(0.18, 0.5, 0.85) * 0.9, smoothstep(-0.6, 0.15, d.y));
  return d.y > 0.15 ? sky(d) : mix(walls_, sky(normalize(vec3(d.x, 0.15, d.z))), smoothstep(-0.1, 0.15, d.y) * smoothstep(-1.5, 0.0, y));
}

vec3 iceShade(vec3 p, vec3 n, vec3 rd, bool icicle){
  float F = 0.03 + 0.97 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
  vec3 r = reflect(rd, n);
  if(icicle){
    // clear ice: the world seen through it, bent and tinted; dark bands where the light bends most,
    // a bright core, the sky mirrored at the edges and a hot glint where wet
    float fc = abs(dot(rd, n));
    vec3 ice = vec3(0.4, 0.7, 0.86);
    vec3 tdir = refract(rd, n, 1.0 / 1.31);
    vec3 bk = envAt(normalize(mix(tdir, rd, 0.3)), p.y);
    vec3 c = mix(ice * 0.32, bk * ice * 0.7, 0.5) * (1.0 - F);
    c *= mix(0.4, 1.0, smoothstep(0.2, 0.8, fc));
    c += vec3(0.75, 0.92, 1.0) * smoothstep(0.8, 1.0, fc) * 0.22;
    c += envAt(r, p.y) * F * 0.9;
    c += vec3(0.85, 0.95, 1.0) * pow(max(dot(rd, uSun), 0.0), 6.0) * 0.4;   // the sun shining through
    c += vec3(1.0, 0.94, 0.82) * pow(max(dot(r, uSun), 0.0), 300.0) * (4.0 + 14.0 * uMelt);
    c *= 1.0 + 0.12 * sin(p.y * 55.0);
    return c;
  }
  // the snow on the glacier's top
  if(!icicle && n.y > 0.72 && p.y > -0.1){
    float sun = max(dot(n, uSun), 0.0);
    float drift = noise(p.xz * vec2(0.8, 3.0)) * 0.6 + noise(p.xz * 7.0) * 0.4;   // wind-carved snow
    vec3 c = vec3(0.95, 0.97, 1.0) * (sun * 1.25 * vec3(1.0, 0.95, 0.88) * (0.75 + 0.35 * drift) + vec3(0.3, 0.45, 0.75) * 0.5);
    c += vec3(1.0) * step(0.997, hash13(floor(p * 90.0))) * sun * 2.0;          // glitter
    return c;
  }
  float depth = max(-p.y, 0.0);
  // daylight soaks down through the ice: red fades first, then green, leaving blue
  vec3 tr = exp(-vec3(0.62, 0.2, 0.075) * (depth * 1.1 + 0.4));
  // thin ice lets more of it through
  float thin = clamp(1.0 + map(p - n * 0.22) * 5.0, 0.0, 1.0);
  // layers of old snow, a year each, with dust between
  float n1 = texture(tVol, p * vec3(0.06, 0.02, 0.06)).r;
  float band = 0.5 + 0.5 * sin(p.y * 7.0 + p.z * 0.25 + n1 * 3.0);
  float dust = smoothstep(0.95, 0.998, band) * 0.6;
  float glow = (0.55 + thin * 1.3 + (icicle ? 0.3 : 0.0)) * (0.55 + 0.6 * max(n.y, 0.0) + 0.3 * n1);
  vec3 c = vec3(0.5, 0.82, 1.0) * tr * glow * (1.0 - dust * 0.25);
  // milky clouds of tiny trapped bubbles inside the clear ice
  c *= 0.82 + 0.36 * tsm(p * vec3(0.8, 2.2, 0.8)).b;
  // the surface: polished and, when it melts, wet with running water
  float wet = uMelt * smoothstep(0.55, 0.85, noise(vec2((p.z + p.x) * 3.0, p.y * 0.7 + uTime * 0.9)));
  // deep in the crack a wall mirrors mostly the other wall: the sky only through the narrow slit above
  float slit = depth / sqrt(depth * depth + 2.9);
  vec3 other = vec3(0.5, 0.82, 1.0) * tr * 0.9;
  vec3 env = mix(mix(fogCol(p.y + 2.0), other, smoothstep(-0.4, 0.3, r.y)), sky(r), smoothstep(slit - 0.08, slit + 0.12, r.y));
  c += env * F * (0.6 + 1.6 * wet);
  // the sun's glint: only where the sun itself can be seen through the slit
  c += vec3(1.0, 0.92, 0.8) * pow(max(dot(r, uSun), 0.0), 120.0) * (2.0 + 10.0 * wet) * smoothstep(slit - 0.05, slit + 0.1, r.y);
  return c;
}

void main(){
  vec2 uv = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
  vec3 rd = normalize(uRot * vec3(uv * uTan, 1.0));
  vec3 ro = uCam;

  float t = 0.02, d = 1.0;
  bool hit = false;
  for(int i = 0; i < uSteps; i++){
    vec3 p = ro + rd * t;
    d = map(p);
    if(d < 0.001 * t){ hit = true; break; }
    t += d;
    if(t > 70.0 || (p.y > 3.0 && rd.y > 0.0)) break;
  }
  vec3 col;
  vec3 pe = ro + rd * t;
  // deep in the crack the blue haze swallows everything: the farther, the more
  float deep = 1.0 - smoothstep(-2.5, -0.4, min(pe.y, ro.y + 0.3));
  if(hit){
    vec3 n = nrm(pe);
    col = iceShade(pe, n, rd, icicles(pe) < walls(pe));
    col = mix(col, fogCol(pe.y), (1.0 - exp(-t * 0.07)) * mix(0.35, 1.0, deep) * (1.0 - smoothstep(-0.6, 0.3, pe.y)));
    if(pe.y > -0.5) col = mix(col, sky(normalize(vec3(rd.x, 0.02, rd.z))) * 0.8, 1.0 - exp(-t * 0.012));   // the far glacier fades into the haze
  } else if(pe.y < -0.3) {
    col = fogCol(pe.y);                       // still in the crack when the steps ran out: lost in blue
  } else if(rd.y < 0.0 && ro.y > -0.3){
    col = sky(normalize(vec3(rd.x, 0.02, rd.z))) * 0.8;   // far, flat snow under the haze
  } else {
    col = rd.y > -0.05 ? sky(rd) : fogCol(-10.0);
  }

  // drops falling from the icicles
  for(int k = 0; k < 3; k++){
    if(uDrop[k].w <= 0.0) continue;
    // an ellipsoid stretched vertically: squash space, hit a sphere, unsquash the normal
    vec3 S = vec3(1.0, uDropS[k], 1.0);
    vec3 oc = (ro - uDrop[k].xyz) / S, rs = rd / S;
    float A = dot(rs, rs), b = dot(oc, rs), c = dot(oc, oc) - uDrop[k].w * uDrop[k].w, h = b * b - A * c;
    if(h < 0.0) continue;
    float td = (-b - sqrt(h)) / A;
    if(td < 0.0 || (hit && td > t)) continue;
    vec3 N = normalize((oc + rs * td) / S);
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, N), 0.0), 5.0);
    // a drop is a tiny lens: it shows the world behind it upside down, the sky on its rim, a hot glint
    vec3 tdir = refract(rd, N, 1.0 / 1.33);
    vec3 dc = envAt(reflect(tdir, vec3(0.0, 1.0, 0.0)) * vec3(-1.0, 1.0, -1.0), uDrop[k].y) * 0.85 * (1.0 - F) + envAt(reflect(rd, N), uDrop[k].y) * F;
    dc *= 1.0 - 0.6 * pow(1.0 - abs(dot(rd, N)), 3.0);   // the dark ring around its edge
    dc += vec3(1.0, 0.95, 0.85) * pow(max(dot(reflect(rd, N), uSun), 0.0), 300.0) * 20.0;
    col = mix(col, dc, 1.0 / uDropS[k] * 0.6 + 0.4);
  }
  fragColor = vec4(col * uEnc, 1.0);
}`;

  const deg = D.deg;
  const cx = (z) => Math.sin(z * 0.13) * 0.9 + Math.sin(z * 0.31 + 1.0) * 0.3;
  const SUN = (() => { const v = [-0.55, 0.42, -0.72], l = Math.hypot(...v); return v.map((x) => x / l); })();

  // Camera, by scene clock: tau, position (z, height, sideways from the crack's middle),
  // what it looks at (z, height, sideways), view (degrees).
  const K = [
    [0, 9.0, 3.2, 0.3, -8.0, -0.6, 0, 60],
    [4.5, 2.0, 1.0, 0.0, -6.0, -3.5, 0, 62],
    [9, -6.0, -4.8, 0.0, -14.0, -8.0, 0, 64],
    [12.5, -8.3, -1.5, -0.25, -10.3, -0.35, -1.75, 62],
    [17, -8.8, -1.2, -0.2, -10.6, -0.3, -1.8, 58],
  ];
  // three icicles above where we look up, the drops fall from their tips
  const TOPY = -0.14;   // where the icicles' tops are frozen into the lip
  const HERO = [[-9.9, 0.75, 0.06], [-10.5, 1.15, 0.075], [-11.15, 0.9, 0.06]].map(([z, L, R]) => [cx(z) - 1.76, z, L, R]);
  const PERIOD = [2.3, 3.1, 2.7];
  let lastFall = [0, 0, 0], lastCrack = 0;

  D.scene({
    id: 'ice',
    title: 'Ледник',
    station: 2,
    enter: 'frost',
    enterDur: 2.0,
    beats: [
      {
        dur: 9, hold: 6, ta: 3.2,
        text: '<p class="q">Сколько капля может пролежать во&nbsp;льду?</p><h1 class="big"><span data-count="1200000">1&nbsp;200&nbsp;000</span> лет</h1><p class="after">Такой древний лёд достали из&nbsp;Антарктиды с&nbsp;глубины почти 3&nbsp;километров.</p>',
        notes: 'Снег на леднике не тает годами. Слой за слоем он прессуется в лёд и может пролежать очень долго. В Антарктиде учёные пробурили лёд на глубину около 2,8 километра и достали лёд возрастом не меньше 1,2 миллиона лет. В пузырьках этого льда до сих пор хранится воздух того времени.',
      },
      {
        dur: 8, hold: 5, ta: 3.0, lin: false,
        text: '<p class="q">А когда приходит тепло?</p><h1>Лёд тает.</h1><p class="after">Капли бегут в&nbsp;ручьи, а&nbsp;ручьи&nbsp;— в&nbsp;реки.</p>',
        notes: 'Летом ледники подтаивают. Талая вода собирается в ручьи, ручьи сливаются в реки. Многие большие реки, например Ганг или Инд, получают воду от горных ледников. Так капля, которая пролежала во льду сотни лет, снова отправляется в путь.',
      },
    ],
    init(G) {
      this.P = G.program('ice', G.COMMON + FRAG);
      this.vol = G.noiseVolume();
      this.progs = [this.P, this.vol];
    },
    frame(st) {
      const tau = st.tau, T = st.T;
      const k = D.track(K, tau);
      const pos = [cx(k[0]) + k[2] + Math.sin(T * 0.17) * 0.03, k[1] + Math.sin(T * 0.23) * 0.02, k[0]];
      const tgt = [cx(k[3]) + k[5], k[4], k[3]];
      const dx = tgt[0] - pos[0], dy = tgt[1] - pos[1], dz = tgt[2] - pos[2], dl = Math.hypot(dx, dy, dz);
      const yaw = Math.atan2(-dx / dl, -dz / dl) + Math.sin(T * 0.13) * 0.8 * deg;
      const pitch = Math.asin(dy / dl) + Math.sin(T * 0.19) * 0.5 * deg;
      const rot = D.basis(yaw, pitch, Math.sin(T * 0.11) * 1.2 * deg);
      const tan = Math.tan((k[6] / 2) * deg);
      const melt = D.smooth(9.5, 14, tau);
      this.melt = melt;
      // drops: each hero icicle lets one go every few seconds, only once it is warm
      const drops = [];
      this.fell = [];
      this.dropS = [1, 1, 1];
      HERO.forEach(([x, z, L], i) => {
        const tip = TOPY - L;
        let dr = [0, 0, 0, 0];
        if (melt > 0.5) {
          const ph = (T + i * 0.9) % PERIOD[i];
          const grow = 1.1;                            // the drop swells at the tip, then lets go
          if (ph < grow) { dr = [x, tip - 0.014 - 0.014 * ph / grow, z, 0.01 + 0.02 * (ph / grow)]; this.dropS[i] = 1 + 0.25 * ph / grow; }
          else { const a = ph - grow; dr = [x, tip - 0.035 - 0.5 * 9.8 * 0.22 * a * a, z, 0.026]; this.dropS[i] = 1.3 + Math.min(9.8 * 0.22 * a * 2.2, 6); }
          this.fell[i] = ph >= grow ? Math.floor((T + i * 0.9) / PERIOD[i]) : -1;
        }
        drops.push(...dr);
      });
      st.exp = D.mix(0.62, 0.5, melt);
      st.shade = Math.max(D.smooth(-0.8, 1.2, pos[1]), 0.35, melt);   // the snowfield and the sky are bright
      st.focus = D.project([cx(-10.6), 0.4, -10.6], pos, rot, tan);
      return {
        uCam: pos, uRot: rot, uTan: tan, uSun: SUN, uTime: T, uMelt: melt,
        uHero: HERO.flat(), uDrop: drops, uDropS: this.dropS, uSteps: 140, tVol: this.vol,
      };
    },
    sound(st, A) {
      if (!A.ctx) return;
      const T = st.T, melt = this.melt ?? 0;
      A.bed('crevasse', { buf: 'brown', type: 'lowpass', freq: 320, send: 0.4 });
      A.bed('icewind', { buf: 'pink', type: 'bandpass', freq: 1100, q: 2.5, send: 0.5 });
      A.bed('trickle', { buf: 'white', type: 'bandpass', freq: 2400, q: 1.2, send: 0.3 });
      A.drone('deepice', [73.42, 110.0, 146.83, 220.0], { type: 'sine', detune: 6, freq: 700, send: 0.6 });
      A.set('crevasse', 0.32 * (1 - 0.5 * melt), 260 + 80 * Math.sin(T * 0.21));
      A.set('icewind', (0.06 + 0.04 * Math.sin(T * 0.31)) * (1 - 0.6 * melt), 900 + 300 * Math.sin(T * 0.13));
      A.set('trickle', 0.1 * melt * (0.7 + 0.3 * Math.sin(T * 1.7)), 2000 + 700 * Math.sin(T * 0.9));
      A.set('deepice', 0.07 * (1 - melt * 0.3));
      // the glacier groans now and then
      if (melt < 0.5 && T - lastCrack > 5.5 && st.tau > 1) { lastCrack = T; A.hit('crack', { gain: 0.7, pan: Math.random() - 0.5 }); }
      // a drip each time a drop lets go
      (this.fell || []).forEach((n, i) => {
        if (n >= 0 && n !== lastFall[i]) { lastFall[i] = n; A.hit('drip', { gain: 1.1, pan: [-0.4, 0.3, 0.6][i] }); }
      });
    },
  });
})();
