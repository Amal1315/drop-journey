// Scene "Космос": the whole Earth, and beside it all of its water gathered into balls, true to scale.
// Then the camera turns away to a bright star: some of this water is older than the Sun.
(() => {
  const FRAG = `
precision highp sampler3D;
uniform vec3 uCam;
uniform mat3 uRot;
uniform float uTan;
uniform vec3 uSun;
uniform mat3 uE;          // world to the Earth's own frame (tilt and spin)
uniform vec4 uBall[4];    // the water balls: centre and radius (0: not there yet); the 4th is the falling drop
uniform vec3 uStar;       // the bright star we fly to at the end
uniform float uStarGlow;
uniform sampler3D tVol;
uniform sampler2D tDay, tCloud, tNight;   // NASA's world maps
uniform float uTex;                        // 1 once they are loaded (without them: a plain blue planet)

const vec3 SUNC = vec3(1.0, 0.96, 0.9) * 2.6;

vec2 sph(vec3 ro, vec3 rd, vec3 c, float r){
  vec3 oc = ro - c;
  float b = dot(oc, rd), h = b * b - dot(oc, oc) + r * r;
  if(h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

vec3 sky(vec3 rd){
  vec3 c = vec3(0.0);
  // the Milky Way: a faint band of dust and stars
  vec3 ax = normalize(vec3(0.35, 0.8, 0.45));
  float band = exp(-pow(dot(rd, ax) / 0.2, 2.0));
  float mw = texture(tVol, rd * 0.7 + 0.2).r;
  float dust = texture(tVol, rd * 2.1 + 0.6).g;
  c += (vec3(0.45, 0.5, 0.7) * smoothstep(0.35, 0.8, mw) * 0.06 + vec3(0.5, 0.42, 0.36) * 0.018) * band * (1.0 - 0.3 * smoothstep(0.6, 0.85, dust));
  // stars, in two sizes
  for(int l = 0; l < 2; l++){
    vec3 g = rd * (150.0 + 170.0 * float(l));
    vec3 id = floor(g), f = fract(g) - 0.5;
    float h = hash13(id + float(l) * 7.3);
    float th = mix(0.985, 0.993, float(l)) - band * 0.02;
    if(h > th){
      vec3 o = vec3(hash13(id + 1.7), hash13(id + 4.1), hash13(id + 8.9)) - 0.5;
      float d = length(f - o * 0.6);
      float m = (h - th) / (1.0 - th);
      vec3 tint = mix(vec3(1.0, 0.78, 0.6), vec3(0.7, 0.82, 1.0), hash13(id + 2.3));
      c += tint * smoothstep(0.14, 0.0, d) * (0.15 + 2.2 * m * m) * (0.85 + 0.15 * sin(uTime * (2.0 + 5.0 * h) + h * 40.0));
    }
  }
  // the bright star, with a soft halo and four thin rays
  float s = dot(rd, uStar), w = max(1.0 - s, 0.0);
  vec3 sx = normalize(cross(uStar, vec3(0.0, 1.0, 0.0))), sy = cross(sx, uStar);
  vec2 q = vec2(dot(rd, sx), dot(rd, sy));
  float rays = (exp(-abs(q.x) * 2500.0) * exp(-abs(q.y) * 45.0) + exp(-abs(q.y) * 2500.0) * exp(-abs(q.x) * 45.0)) * step(0.0, s);
  c += vec3(0.8, 0.88, 1.0) * (exp(-w * 2.0e5) * 40.0 + exp(-w * 6000.0) * 0.7 + exp(-w * 400.0) * 0.06 + rays * 0.8) * uStarGlow;
  // the cloud of gas and ice dust where stars are born
  if(s > 0.45){
    vec3 nq = rd * 1.1 + 3.1;
    float neb = texture(tVol, nq).r * 0.7 + texture(tVol, nq * 2.7 + 1.3).r * 0.3;
    float lane = smoothstep(0.5, 0.75, texture(tVol, nq * 1.9 + 8.2).r);
    vec3 nc = mix(vec3(0.7, 0.22, 0.42), vec3(0.18, 0.45, 0.72), smoothstep(0.45, 0.65, neb + (1.0 - s) * 2.0));
    c += nc * smoothstep(0.38, 0.72, neb) * exp(-w * 14.0) * 0.22 * (1.0 - 0.75 * lane) * uStarGlow;
  }
  return c;
}

float gBlur = 1.0;   // seen through water the world is out of focus: read the maps softer

// ---- the Earth, from NASA's pictures (Blue Marble: land and sea, clouds; Black Marble: the lights at night) ----

// a direction in the Earth's own frame → where it falls on a flat world map (longitude, latitude)
vec2 ll(vec3 q){ return vec2(atan(-q.z, q.x) * 0.15915494 + 0.5, acos(clamp(q.y, -1.0, 1.0)) * 0.31830989); }
// read a world map without shimmer: pick its sharpness from how much ground one pixel covers
vec4 mapAt(sampler2D s, vec3 q, float fp){
  float w = float(textureSize(s, 0).x);
  return textureLod(s, ll(q), max(log2(fp * w * 0.15915494 + 1e-6), 0.0));
}

// The air: real Rayleigh and Mie scattering (sizes in Earth radii; the air made a little thicker than true
// so its glow shows, with the same total haze straight up as the real one)
const float RA = 1.03, HR = 0.0022, HM = 0.0005;
const vec3 BR = vec3(21.1, 49.2, 120.4);
const float BM = 50.0;
const vec3 SUNI = SUNC * 3.14159;

// how much air lies between p and the Sun (Rayleigh, Mie); the Earth's shadow is infinitely thick
vec2 sunDepth(vec3 p){
  if(sph(p, uSun, vec3(0.0), 0.999).x > 0.0) return vec2(1e4);
  float tA = sph(p, uSun, vec3(0.0), RA).y;
  vec2 od = vec2(0.0);
  float prev = 0.0;
  for(int i = 1; i <= 6; i++){
    float s = float(i) / 6.0, tt = tA * s * s, dt = tt - prev;   // steps short near the ground, long up high
    float h = max(length(p + uSun * (tt - dt * 0.5)) - 1.0, 0.0);
    od += vec2(exp(-h / HR), exp(-h / HM)) * dt;
    prev = tt;
  }
  return od;
}
vec3 extinct(vec2 od){ return exp(-(BR * od.x + BM * 1.1 * od.y)); }

// light scattered toward us by the air between t0 and t1 along the ray; trans: what shows through
vec3 airLight(vec3 ro, vec3 rd, float t0, float t1, out vec3 trans){
  // the air is densest where the ray comes lowest: put the steps close together there, sparse far from it
  float tl = clamp(-dot(ro, rd), t0, t1);
  vec2 od = vec2(0.0);
  vec3 sR = vec3(0.0), sM = vec3(0.0);
  for(int seg = 0; seg < 2; seg++){
    float a = seg == 0 ? t0 : tl, b = seg == 0 ? tl : t1;
    if(b - a < 1e-5) continue;
    float prev = a;
    for(int i = 1; i <= 9; i++){
      float s = float(i) / 9.0;
      float w = seg == 0 ? 1.0 - (1.0 - s) * (1.0 - s) : s * s;   // 0 → 1 across the piece, dense at its low end
      float tt = a + (b - a) * w, dt = tt - prev;
      vec3 p = ro + rd * (tt - dt * 0.5);
      float h = max(length(p) - 1.0, 0.0);
      vec2 d = vec2(exp(-h / HR), exp(-h / HM)) * dt;
      od += d * 0.5;
      vec3 T = extinct(od + sunDepth(p));
      sR += T * d.x; sM += T * d.y;
      od += d * 0.5;
      prev = tt;
    }
  }
  trans = extinct(od);
  float mu = dot(rd, uSun), g = 0.76;
  float pr = 0.0596831 * (1.0 + mu * mu);
  float pm = 0.1193662 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  return SUNI * (sR * BR * pr + sM * BM * pm);
}

// the ground (and the clouds over it) at a point of the surface, lit by the sun through the air
vec3 ground(vec3 p, vec3 rd, float t){
  vec3 n = p, q = uE * n, sE = uE * uSun;
  float mu = max(dot(-rd, n), 0.0);
  float fp = t * 2.0 * uTan / uRes.y / sqrt(max(mu, 0.04)) * gBlur;   // how much ground one pixel covers
  float near = smoothstep(0.004, 0.0012, fp) * step(gBlur, 1.5);                    // close enough for finer detail than the pictures hold
  vec3 alb = vec3(0.004, 0.012, 0.03);
  float water = 1.0, cm = 0.0, cs = 0.0;
  vec3 lights = vec3(0.0);
  if(uTex > 0.5){
    vec3 m = mapAt(tDay, q, fp).rgb;
    water = smoothstep(0.35, 0.6, (m.b - m.r) / (m.b + 0.01));
    // the open sea is deep and dark; over the shallow shelves a little turquoise shows
    vec3 sea = mix(vec3(0.0025, 0.009, 0.026), vec3(0.008, 0.04, 0.06), smoothstep(0.03, 0.22, m.b));
    alb = mix(m * (1.0 + (texture(tVol, q * 37.0).r - 0.5) * 0.5 * near), sea, water);
    // clouds, sharpened a little, with finer wisps up close
    float c0 = mapAt(tCloud, q, fp).r;
    c0 += (texture(tVol, q * 23.0 + vec3(uTime * 0.0004, 0.0, 0.0)).g - 0.5) * 0.35 * near * c0;
    cm = smoothstep(0.12, 0.85, c0);
    // their shadows on the ground, a little toward the sun's far side
    cs = smoothstep(0.12, 0.85, mapAt(tCloud, normalize(q - sE * 0.006), fp).r);
    lights = mapAt(tNight, q, fp).rgb;
  }
  float day = dot(n, uSun);
  vec3 Ts = extinct(sunDepth(p + n * 0.0005));
  vec3 sunL = SUNI * 0.318 * Ts;                                 // sunlight arriving here, reddened low in the sky
  vec3 c = alb * sunL * max(day, 0.0) * (1.0 - cs * 0.55);
  c += alb * vec3(0.04, 0.07, 0.14) * SUNC * 0.05 * smoothstep(-0.1, 0.3, day);   // the blue sky's own light
  // the sun's glitter on the sea: a wide soft patch, rough with waves
  vec3 r = reflect(rd, n);
  float F = 0.02 + 0.98 * pow(1.0 - mu, 5.0);
  c += water * (1.0 - cm) * Ts * SUNC * (pow(max(dot(r, uSun), 0.0), 220.0) * 9.0 + pow(max(dot(r, uSun), 0.0), 18.0) * 0.12) * step(0.0, day);
  c += water * F * vec3(0.05, 0.12, 0.3) * SUNC * 0.15 * smoothstep(-0.1, 0.3, day);
  // clouds: bright on the day side, softly lit at their edges by the low sun
  vec3 cl = vec3(0.82) * sunL * (max(day, 0.0) * 0.85 + 0.15 * smoothstep(-0.12, 0.25, day));
  c = mix(c, cl, cm);
  // the lights of towns on the night side, seen through thin cloud
  c += lights * vec3(1.0, 0.78, 0.5) * 0.9 * smoothstep(0.06, -0.14, day) * (1.0 - cm * 0.8);
  return c;
}

// the planet, or the space around it, seen along a ray
vec3 world(vec3 ro, vec3 rd){
  vec2 ha = sph(ro, rd, vec3(0.0), RA);
  if(ha.y <= 0.0) return sky(rd);                 // misses even the air
  vec2 hg = sph(ro, rd, vec3(0.0), 1.0);
  float t0 = max(ha.x, 0.0);
  bool hit = hg.x > 0.0;
  float t1 = hit ? hg.x : ha.y;
  vec3 trans;
  vec3 air = airLight(ro, rd, t0, t1, trans);
  vec3 behind = hit ? ground(ro + rd * hg.x, rd, hg.x) : sky(rd);
  return behind * trans + air;
}

void main(){
  vec2 uv = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
  vec3 rd = normalize(uRot * vec3(uv * uTan, 1.0));
  vec3 ro = uCam;

  // the nearest water ball in front of us, if any
  float tE = sph(ro, rd, vec3(0.0), 1.0).x;
  if(tE < 0.0) tE = 1e9;
  int k = -1; float tb = 1e9;
  for(int i = 0; i < 4; i++){
    if(uBall[i].w <= 0.0) continue;
    vec2 hb = sph(ro, rd, uBall[i].xyz, uBall[i].w);
    if(hb.x > 0.0 && hb.x < tb && hb.x < tE){ tb = hb.x; k = i; }
  }
  vec3 add = vec3(0.0), tint = vec3(1.0);
  if(k >= 0){
    vec3 c = uBall[k].xyz; float R = uBall[k].w;
    vec3 p = ro + rd * tb, n = (p - c) / R;
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
    vec3 rf = reflect(rd, n);
    // what the ball mirrors: the sunlit planet below it, or black space
    vec3 env = sph(p, rf, vec3(0.0), 1.0).x > 0.0 ? vec3(0.02, 0.05, 0.1) * SUNC * 0.5 * max(dot(normalize(p), uSun) + 0.2, 0.0) : sky(rf);
    add += F * env + SUNC * pow(max(dot(rf, uSun), 0.0), 400.0) * 6.0;
    // the light bends going in and out of the water
    vec3 r1 = refract(rd, n, 1.0 / 1.33);
    float tl = -2.0 * dot(p - c, r1);
    vec3 p2 = p + r1 * tl, n2 = (p2 - c) / R;
    vec3 r2 = refract(r1, -n2, 1.33);
    if(dot(r2, r2) < 0.5) r2 = reflect(r1, -n2);
    // a world-sized ball of water is deep and blue; a drop is clear
    float deep = k == 3 ? 0.03 : 1.0;
    tint = (1.0 - F) * exp(-vec3(1.3, 0.62, 0.38) * tl / R * deep) * mix(vec3(1.0), vec3(0.8, 0.9, 1.0), deep);
    add += (1.0 - F) * vec3(0.004, 0.025, 0.07) * SUNC * 0.3 * (0.3 + 0.7 * max(dot(n, uSun), 0.0)) * (1.0 - exp(-tl / R * 1.5)) * deep;
    gBlur = k == 3 ? 3.0 : 6.0;
    add += vec3(0.6, 0.8, 1.0) * pow(1.0 - max(dot(-rd, n), 0.0), 4.0) * 0.18 * max(dot(n, uSun) + 0.3, 0.0);
    ro = p2; rd = r2;
  }
  vec3 col = add + tint * world(ro, rd);
  fragColor = vec4(col * uEnc, 1.0);
}`;

  const deg = D.deg;
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const add = (a, b, s = 1) => a.map((x, i) => x + b[i] * s);
  const SUN = norm([-0.75, 0.3, 0.6]);
  const STAR = norm([-0.62, 0.3, -0.73]);
  // true sizes, the Earth's radius being 1 (6371 km): all water 1385 km, fresh water 273 km, rivers and lakes 56 km
  const RB = [1385 / 2 / 6371, 273 / 2 / 6371, 56 / 2 / 6371];
  // the balls rest on the day side, facing us
  const UP = [norm([0.12, 0.34, 1.0]), norm([0.3, 0.3, 1.0]), norm([0.345, 0.285, 1.0])];
  const C = UP.map((u, i) => u.map((x) => x * (1 + RB[i] * 1.06)));

  // Camera, by scene clock: tau, position, what it looks at, view (degrees).
  const near2 = add(C[1], [0.14, 0.1, 0.42]);
  const look2 = add(C[1], [-0.03, 0.0, 0.0]);
  const K = [
    [0, 0.35, 0.55, 1.6, 0.12, 0.34, 0.95, 48],
    [9, 1.25, 0.55, 3.7, -0.55, 0.15, 0.4, 32],
    [17, ...near2, ...look2, 34],
    [26, 0.75, 0.95, 2.3, ...add([0.75, 0.95, 2.3], norm(add(STAR, norm([-0.75, -0.95, -2.3]), 0.55)), 4), 50],
  ];

  let lastGrow = [0, 0, 0], lastTurn = false, sc = null;

  // The Earth turns slowly about its tilted axis: world → earth frame (untilt about z, then unspin about y), column-major.
  // (it turns by the scene's own clock, not the wall clock, so the same seas are always under us)
  const spinAt = (tau) => 2.2 + tau * 0.012;
  function earthFrame(a) {
    const tl = 23.4 * deg;
    const ca = Math.cos(a), sa = Math.sin(a), ct = Math.cos(tl), stl = Math.sin(tl);
    const rz = [[ct, stl, 0], [-stl, ct, 0], [0, 0, 1]];
    const ry = [[ca, 0, -sa], [0, 1, 0], [sa, 0, ca]];
    const m = ry.map((r) => [0, 1, 2].map((j) => r[0] * rz[0][j] + r[1] * rz[1][j] + r[2] * rz[2][j]));
    return [m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]];
  }
  // Everything the space picture needs, for this scene and for the finale's flight down to the Earth.
  function uniforms(o) {
    return {
      uCam: o.pos, uRot: o.rot, uTan: o.tan, uSun: SUN, uTime: o.T, uE: earthFrame(o.spin),
      uBall: o.balls || [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      uStar: STAR, uStarGlow: o.glow ?? 1, tVol: sc.vol,
      tDay: sc.day, tCloud: sc.cloud, tNight: sc.night, uTex: sc.day.ok && sc.cloud.ok && sc.night.ok ? 1 : 0,
    };
  }
  // where this scene's camera ends (its last key), for the finale to carry on from
  const endKey = () => D.track(K, 1e3);
  window.SPACE = { uniforms, SUN, STAR, endKey, spinAt, get P() { return sc && sc.P; }, get progs() { return sc ? sc.progs : []; } };

  D.scene({
    id: 'space',
    title: 'Космос',
    enter: 'pull',
    enterDur: 2.6,
    beats: [
      {
        dur: 9, hold: 6, ta: 3.0,
        text: '<p class="q">А&nbsp;если собрать всю воду Земли в&nbsp;один шар?</p><h1 class="big"><span data-count="1385">1&nbsp;385</span> км</h1><p class="after">Он меньше Луны. А&nbsp;в&nbsp;нём вся вода планеты: океаны, лёд, реки и&nbsp;пар.</p>',
        notes: 'Если собрать всю воду Земли — океаны, ледники, подземные воды, реки, озёра и пар в воздухе — получится шар диаметром около 1385 километров. Он меньше Луны (её диаметр около 3500 км). Шары нарисованы в настоящем масштабе по сравнению с Землёй.',
      },
      {
        dur: 8, hold: 6, ta: 3.0,
        text: '<p class="q">А&nbsp;пресная вода в&nbsp;озёрах, реках и&nbsp;под землёй?</p><h1 class="big"><span data-count="273">273</span> км</h1><p class="after">А&nbsp;вода всех рек и&nbsp;озёр уместится в&nbsp;шарик всего 56&nbsp;км.</p>',
        notes: 'Пресная жидкая вода — подземные воды, озёра, болота и реки — это шар всего 273 километра. А вода всех рек и озёр вместе — шарик около 56 километров. Именно этой водой люди пользуются чаще всего, поэтому её так важно беречь.',
      },
      {
        dur: 9, hold: 5, ta: 3.4,
        text: '<p class="q">А&nbsp;сколько лет этой воде?</p><h1>Часть её старше Солнца.</h1><p class="after">Она досталась Земле от&nbsp;ледяных пылинок облака, из&nbsp;которого родилась Солнечная система.</p>',
        notes: 'Учёные сравнили воду Земли и воду комет и выяснили: часть земной воды, возможно до половины, образовалась ещё до рождения Солнца, во льду на пылинках межзвёздного облака. Получается, что капля в стакане может быть старше Солнца.',
      },
    ],
    init(G) {
      this.P = G.program('space', G.COMMON + FRAG);
      this.vol = G.noiseVolume();
      this.day = G.image('assets/earth_day.jpg', true);
      this.cloud = G.image('assets/earth_clouds.jpg', false);
      this.night = G.image('assets/earth_night.jpg', true);
      this.progs = [this.P, this.vol, this.day, this.cloud, this.night];
      sc = this;
    },
    frame(st) {
      const tau = st.tau, T = st.T;
      const k = D.track(K, tau);
      const drift = Math.min(st.idle, 8);
      const pos = add(k.slice(0, 3), [Math.sin(T * 0.07) * 0.01, Math.sin(T * 0.09) * 0.008, -drift * (st.bi === 1 ? 0.004 : 0.012)]);
      const tgt = k.slice(3, 6);
      const d = norm(add(tgt, pos, -1));
      const rot = D.basis(Math.atan2(-d[0], -d[2]), Math.asin(d[1]), Math.sin(T * 0.05) * 0.4 * deg);
      const tan = Math.tan((k[6] / 2) * deg);
      // each ball swells into place once its number is on screen
      const grow = [D.smooth(2.2, 4.6, tau), D.smooth(10.6, 12.4, tau), D.smooth(12.6, 13.8, tau)];
      this.grow = grow;
      const balls = [];
      C.forEach((c, i) => balls.push(...c, RB[i] * grow[i]));
      st.exp = 1.0;
      st.shade = 0.15 + 0.85 * D.smooth(8.5, 11, tau) * (1 - D.smooth(17.5, 20, tau));   // close to the Earth, its clouds are under the words
      st.focus = D.project(add(pos, STAR, 10), pos, rot, tan);
      this.turn = tau > 17.5;
      balls.push(0, 0, 0, 0);
      return uniforms({ pos, rot, tan, T, spin: spinAt(tau), balls, glow: 0.35 + 0.65 * D.smooth(17, 24, tau) });
    },
    sound(st, A) {
      if (!A.ctx) return;
      const T = st.T;
      A.bed('void', { buf: 'brown', type: 'lowpass', freq: 140, send: 0.5 });
      A.bed('aurora', { buf: 'pink', type: 'bandpass', freq: 2400, q: 7, send: 0.9 });
      A.drone('cosmos', [55.0, 110.0, 164.81, 220.0, 329.63, 440.0], { type: 'sine', detune: 4, freq: 1800, send: 0.9 });
      A.set('void', 0.16);
      A.set('aurora', 0.025 + 0.015 * Math.sin(T * 0.21), 1800 + 900 * Math.sin(T * 0.11));
      A.set('cosmos', (0.085 + 0.03 * D.smooth(16, 19, st.tau)) * D.smooth(0, 3, st.tau));
      const g = this.grow || [0, 0, 0];
      g.forEach((x, i) => {
        if (lastGrow[i] < 0.02 && x >= 0.02 && x - lastGrow[i] < 0.2) {
          A.hit('swell', { gain: [0.9, 0.7, 0.5][i] });
          A.hit('chime', { f: [659.26, 987.77, 1318.51][i], gain: 1.4, pan: 0.3 });
        }
        lastGrow[i] = x;
      });
      if (this.turn && !lastTurn) A.hit('whoosh', { gain: 0.8 });
      lastTurn = this.turn;
    },
  });
})();
