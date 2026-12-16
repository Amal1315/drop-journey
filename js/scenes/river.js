// Scene "Река": flying down a valley at sunset; the river shines like a ribbon of gold and runs out into the sea.
(() => {
  const FRAG = `
precision highp sampler3D;
uniform vec3 uCam;
uniform mat3 uRot;
uniform float uTan;
uniform vec3 uSun;
uniform int uSteps, uShadow;
uniform sampler3D tVol;

const float COAST = -100.0;
const vec3 SUNC = vec3(1.0, 0.7, 0.42) * 3.0;
const vec3 SKYC = vec3(0.32, 0.42, 0.6);

float rx(float z){ return 7.0 * sin(z * 0.031) + 3.0 * sin(z * 0.083 + 1.3) + 0.7 * sin(z * 0.23 + 2.0); }
float rxd(float z){ return 7.0 * 0.031 * cos(z * 0.031) + 3.0 * 0.083 * cos(z * 0.083 + 1.3) + 0.7 * 0.23 * cos(z * 0.23 + 2.0); }
float n2(vec2 p, float layer){ return texture(tVol, vec3(p, layer)).r; }
// the same noise read smoothly (a cubic B-spline over its cells, from four reads): the big slopes come out
// round, without the flat facets and steps a plain read leaves
float n2c(vec2 p, float layer){
  vec2 q = p * 64.0 - 0.5, i = floor(q), f = q - i;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (-f3 + 3.0 * f2 - 3.0 * f + 1.0) / 6.0, w1 = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0;
  vec2 w2 = (-3.0 * f3 + 3.0 * f2 + 3.0 * f + 1.0) / 6.0, w3 = f3 / 6.0;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 h0 = (i - 0.5 + w1 / g0) / 64.0, h1 = (i + 1.5 + w3 / g1) / 64.0;
  return g0.y * (g0.x * texture(tVol, vec3(h0.x, h0.y, layer)).r + g1.x * texture(tVol, vec3(h1.x, h0.y, layer)).r)
       + g1.y * (g0.x * texture(tVol, vec3(h0.x, h1.y, layer)).r + g1.x * texture(tVol, vec3(h1.x, h1.y, layer)).r);
}

// the land: x height, y how far from the water's edge (negative in the river), z forest, w how close the sea is
vec4 terr(vec2 p){
  float z = p.y;
  float up = smoothstep(-40.0, 45.0, z);
  float nm = n2c(p * 0.027, 0.61);
  float coast = smoothstep(COAST + 16.0, COAST - 6.0, z + (nm - 0.5) * 26.0);   // 0 inland, 1 in the sea
  float w = mix(2.3, 0.55, smoothstep(-90.0, 40.0, z)) * (1.0 + 2.5 * coast);         // the mouth opens wide
  float nb = n2(p * 0.11, 0.13);
  float e = abs(p.x - rx(z)) - w * (1.0 + (nb - 0.5) * 0.6);
  float n1 = n2c(p * 0.0065, 0.37);
  float ridge = 1.0 - abs(n1 * 2.0 - 1.0);
  float rough = n2(p * 0.09, 0.77) - 0.5 + (n2(p * 0.31, 0.19) - 0.5) * 0.35;
  float hills = (nm - 0.38) * mix(3.0, 7.0, up) + mix(max(n1 - 0.3, 0.0) * 12.0, ridge * ridge * 17.0, up) + rough * mix(0.6, 3.0, up);
  float h = mix(-0.08 - 0.5 * smoothstep(0.0, w, -e), 0.1 + (nb - 0.5) * 0.16 + max(e, 0.0) * 0.012, smoothstep(-0.1, 0.25, e));
  h += max(hills, 0.0) * smoothstep(0.5, mix(16.0, 12.0, up) + nm * 8.0, e);
  float forest = smoothstep(0.44, 0.58, nm) * smoothstep(0.4, 1.6, e) * (1.0 - smoothstep(5.0, 10.0, h));
  float trees = texture(tVol, vec3(p * 0.21, 0.5)).b;
  h += forest * smoothstep(0.35, 0.8, trees) * 0.22;
  // the coast: the land slopes gently under the sea; a few sandbars lie in the mouth
  h = mix(h, -1.6, coast);
  float bw = (1.0 - smoothstep(0.3, 0.9, coast)) * smoothstep(0.0, 0.2, coast);
  h = max(h, (smoothstep(0.64, 0.76, nb) * 0.3 - 0.15) * bw - (1.0 - bw) * 9.0);
  return vec4(h, e, forest, coast);
}
float H(vec2 p){ return terr(p).x; }

vec3 sky(vec3 rd, float disc){
  float y = max(rd.y, 0.0);
  vec3 c = mix(vec3(1.0, 0.6, 0.34) * 1.5, vec3(0.13, 0.25, 0.55), pow(smoothstep(0.0, 0.4, y), 0.5));
  float s = max(dot(rd, uSun), 0.0);
  c += vec3(1.0, 0.58, 0.28) * (pow(s, 8.0) * 1.1 + pow(s, 64.0) * 2.2) + vec3(1.0, 0.86, 0.6) * smoothstep(0.99985, 0.99992, s) * 60.0 * disc;
  if(rd.y > 0.0){
    // thin streaks of cloud, lit from below by the low sun
    vec2 cp = rd.xz / (rd.y + 0.06) * 0.05 + vec2(uTime * 0.002, 0.0);
    float cl = smoothstep(0.48, 0.78, n2(cp * vec2(0.6, 1.8), 0.71));
    c = mix(c, vec3(1.0, 0.55, 0.38) * (0.8 + 2.4 * pow(s, 4.0)), cl * 0.65 * smoothstep(0.0, 0.08, rd.y));
  }
  return c;
}
vec3 haze(vec3 rd){
  float s = max(dot(rd, uSun), 0.0);
  return mix(vec3(0.52, 0.44, 0.42), vec3(1.0, 0.62, 0.34) * 1.25, pow(s, 3.0));
}

float shadow(vec3 p){
  float s = 1.0, tt = 0.35;
  for(int i = 0; i < uShadow; i++){
    vec3 q = p + uSun * tt;
    s = min(s, 5.0 * (q.y - H(q.xz)) / tt);
    tt *= 1.6;
  }
  return clamp(s, 0.0, 1.0);
}

vec3 land(vec3 p, vec3 n, vec4 T, bool sh){
  float h = T.x, e = T.y, forest = T.z;
  float nm = n2(p.xz * 0.027, 0.61), nf = n2(p.xz * 0.35, 0.29);
  vec3 grass = mix(vec3(0.1, 0.15, 0.04), vec3(0.17, 0.19, 0.06), nf);
  // fields in the plain, each with its own crop
  vec2 fq = mat2(0.94, 0.34, -0.34, 0.94) * p.xz * vec2(0.45, 0.28);
  vec2 cell = floor(fq), fr = fract(fq);
  float fh = hash12(cell);
  vec3 crop = mix(vec3(0.2, 0.19, 0.07), vec3(0.08, 0.14, 0.04), fh) * (0.85 + 0.3 * hash12(cell + 7.0));
  float edge = smoothstep(0.0, 0.06, min(min(fr.x, 1.0 - fr.x), min(fr.y, 1.0 - fr.y)));
  float fields = smoothstep(1.5, 3.0, e) * (1.0 - smoothstep(0.6, 1.6, h)) * smoothstep(20.0, 0.0, p.z) * step(0.25, fh) * (1.0 - forest) * (1.0 - T.w);
  vec3 c = mix(grass, crop * mix(0.6, 1.0, edge), fields);
  vec3 trees = vec3(0.03, 0.065, 0.025) * (0.7 + 0.6 * texture(tVol, vec3(p.xz * 0.21, 0.5)).b);
  c = mix(c, trees, forest);
  c = mix(c, vec3(0.16, 0.145, 0.13) * (0.6 + 0.6 * nf), smoothstep(0.78, 0.55, n.y + (nf - 0.5) * 0.2) * (1.0 - forest));   // rock on steep slopes
  c = mix(c, vec3(0.1, 0.095, 0.07) * (0.8 + 0.4 * nf), smoothstep(0.1 + nf * 0.15, 0.0, e) * smoothstep(-0.1, 0.0, e)); // wet mud at the water
  c = mix(c, vec3(0.45, 0.4, 0.3), smoothstep(0.35, 0.05, h) * smoothstep(0.0, 0.15, T.w));   // the beaches by the sea
  // snow on the peaks: only where it can lie (it slides off the steep rock), broken up by the wind
  float snow = smoothstep(12.0, 14.5, h + nm * 5.0 + (nf - 0.5) * 1.2) * smoothstep(0.66, 0.84, n.y + (nf - 0.5) * 0.1);
  c = mix(c, vec3(0.62, 0.66, 0.74), snow);
  float dif = max(dot(n, uSun), 0.0) * (sh ? shadow(p + n * 0.02) : 1.0);
  float amb = 0.55 + 0.45 * n.y;
  return c * (SUNC * dif + SKYC * amb * 0.55);
}

// smooth random bumps with their slopes (value noise, quintic): x the height, yz its slope
vec3 noised(vec2 p){
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = hash12(i), b = hash12(i + vec2(1.0, 0.0)), c = hash12(i + vec2(0.0, 1.0)), d = hash12(i + vec2(1.0, 1.0));
  float k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * (vec2(k1, k2) + k4 * u.yx));
}

// The water's surface: random wavelets of many sizes, each size turned its own way and drifting at its own speed,
// so no pattern ever repeats. Wavelets too small for a pixel at this distance are left out, and turn into a
// rougher, wider sun glitter instead.
vec3 waves(vec2 q, float fp, float calm, out float rough){
  // gusts of wind: rough patches and glassy calm ones drift over the water
  calm *= mix(0.45, 1.3, smoothstep(0.25, 0.75, n2c(q * 0.045 + vec2(uTime * 0.004, 0.0), 0.83)));
  vec2 g = vec2(0.0);
  float a = 0.0075 * calm, f = 2.3;
  mat2 R = mat2(1.0, 0.0, 0.0, 1.0);
  const mat2 M = mat2(0.8, 0.6, -0.6, 0.8);
  rough = 0.0004;
  for(int i = 0; i < 7; i++){
    vec3 nd = noised(R * q * f + vec2(0.0, uTime * (0.5 + 0.35 * float(i))) + float(i) * 13.7);
    vec2 sl = a * f * (nd.yz * R);
    float keep = clamp(1.0 / f / (fp * 3.0) - 0.5, 0.0, 1.0);
    g += sl * keep;
    rough += (a * f) * (a * f) * 1.2 * (1.0 - keep);
    R = M * R; a *= 0.5; f *= 2.03;
  }
  return normalize(vec3(-g.x, 1.0, -g.y));
}

// what the water mirrors: march the bounced ray a short way, so the real banks and hills show upside down
vec3 mirror(vec3 p, vec3 rf){
  if(rf.y > 0.35) return sky(rf, 0.0);
  float t = 0.05;
  for(int i = 0; i < 40; i++){
    vec3 q = p + rf * t;
    float dy = q.y - H(q.xz);
    if(dy < 0.003 * t){
      float e = 0.03 + t * 0.003, h0 = H(q.xz);
      vec3 n = normalize(vec3(h0 - H(q.xz + vec2(e, 0.0)), e, h0 - H(q.xz + vec2(0.0, e))));
      vec3 c = land(q, n, terr(q.xz), false);
      return mix(c, haze(rf), 1.0 - exp(-t * 0.006));
    }
    t += max(dy * 0.55, 0.02 + t * 0.012);
    if(t > 160.0 || q.y > 30.0) break;
  }
  return sky(rf, 0.0);
}

vec3 water(vec3 p, vec3 rd, float t){
  vec4 T = terr(p.xz);
  float depth = max(-T.x, 0.0);
  float sea = smoothstep(COAST + 10.0, COAST - 10.0, p.z);
  // the river runs to the sea and carries its wavelets with it; on the open sea they come in from far away
  vec2 fl = normalize(vec2(-rxd(p.z), -1.0));
  vec2 q = p.xz - fl * uTime * 0.35 * (1.0 - sea) + vec2(0.0, uTime * 0.05) * sea;
  float fp = t * uTan * 2.0 / uRes.y / max(abs(rd.y), 0.08);   // a pixel's footprint on the water
  float rough;
  vec3 n = waves(q * mix(1.0, 0.45, sea), fp, mix(0.8, 1.6, sea), rough);
  vec3 rf = reflect(rd, n);
  if(rf.y < 0.005) rf = normalize(vec3(rf.x, 0.005, rf.z));
  float F = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
  // the water itself: dark and clear; in the shallows the bottom shows through
  vec3 body = mix(vec3(0.018, 0.03, 0.022), vec3(0.008, 0.024, 0.04), sea) * (SKYC + SUNC * 0.08);
  vec3 bed = vec3(0.13, 0.11, 0.075) * (SKYC * 0.6 + SUNC * 0.25);
  body = mix(bed, body, 1.0 - exp(-depth * 14.0));
  vec3 c = mix(body, mirror(p + vec3(0.0, 0.01, 0.0), rf), F);
  // the sun on the water: one hot glint per wavelet near, a long trembling path of gold far away
  float sh = 2.0 / (rough + 0.0015) - 2.0;
  vec3 hv = normalize(uSun - rd);
  float spec = pow(max(dot(n, hv), 0.0), sh) * (sh + 8.0) / 25.0;
  c += SUNC * spec * F * 4.0 * shadow(p + vec3(0.0, 0.02, 0.0));
  // a thin line of surf on the beaches
  c += vec3(0.7) * smoothstep(0.1, 0.0, depth) * smoothstep(0.5, 0.8, sin(p.z * 3.0 - uTime * 1.2 + p.x) * 0.5 + 0.5) * smoothstep(0.5, 0.8, T.w) * 0.3;
  return c;
}

// a few birds gliding over the valley
float birds(vec2 uv, vec3 ro){
  float m = 0.0;
  for(int i = 0; i < 5; i++){
    float fi = float(i);
    vec3 b = vec3(rx(-6.0) + 1.5 + sin(fi * 2.1) * 2.0 - uTime * 0.9, 3.2 + sin(fi * 1.7) * 0.6, -6.0 - fi * 1.3 - uTime * 1.1);
    vec3 lc = transpose(uRot) * (b - ro);
    if(lc.z < 0.5) continue;
    vec2 sp = lc.xy / lc.z;
    float sz = 0.16 / lc.z;
    vec2 d = (uv * uTan - sp) / sz;
    float flap = sin(uTime * 9.0 + fi * 2.0) * 0.35;
    d.x = abs(d.x);
    float wing = abs(d.y - d.x * (0.35 + flap) * (1.0 - d.x * 0.5)) - 0.05 * (1.0 - d.x);
    m = max(m, smoothstep(0.08, 0.0, wing) * step(d.x, 1.0));
  }
  return m;
}

void main(){
  vec2 uv = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
  vec3 rd = normalize(uRot * vec3(uv * uTan, 1.0));
  vec3 ro = uCam;
  const float FAR = 700.0;
  float tw = rd.y < 0.0 ? -ro.y / rd.y : 1e9;
  float tend = min(FAR, tw);
  float t = 0.3;
  bool hit = false, out_ = false;
  for(int i = 0; i < uSteps; i++){
    vec3 p = ro + rd * t;
    float dy = p.y - H(p.xz);
    if(dy < 0.0015 * t){ hit = true; break; }
    t += max(dy * mix(0.45, 0.7, smoothstep(30.0, 200.0, t)), 0.004 * t);
    if(t > tend){ out_ = true; break; }
  }
  // ran out of steps while still skimming over the land far away: it is land there, not sky or sea
  if(!hit && !out_) hit = true;
  vec3 col;
  if(hit){
    vec3 p = ro + rd * t;
    float e = 0.02 + t * 0.002;
    float h0 = H(p.xz);
    vec3 n = normalize(vec3(h0 - H(p.xz + vec2(e, 0.0)), e, h0 - H(p.xz + vec2(0.0, e))));
    col = land(p, n, terr(p.xz), t < 250.0);
  } else if(tw < FAR){
    t = tw;
    col = water(ro + rd * tw, rd, tw);
  } else {
    col = sky(rd, 1.0);
    t = 1e4;
  }
  // the air: warm haze, thick down low and thin up high, plus evening mist lying in the valley
  if(t < 1e4){
    const float HS = 7.0;
    // optical depth of air that thins out with height, averaged along the ray
    float ya = max(ro.y, 0.0), yb = max(ro.y + rd.y * t, 0.0);
    float avg = abs(yb - ya) < 1e-3 ? exp(-ya / HS) : HS * (exp(-ya / HS) - exp(-yb / HS)) / (yb - ya);
    float fog = 1.0 - exp(-0.012 * t * avg - t * 0.0011);
    float lowMist = (1.0 - exp(-t * 0.02)) * exp(-max(ro.y + rd.y * min(t, 40.0) * 0.5, 0.0) * 0.5) * 0.15;
    col = mix(col, haze(rd), clamp(fog + lowMist, 0.0, 1.0));
  }
  col = mix(col, vec3(0.03, 0.025, 0.03), birds(uv, ro) * 0.9);
  fragColor = vec4(col * uEnc, 1.0);
}`;

  const deg = D.deg;
  const rx = (z) => 7 * Math.sin(z * 0.031) + 3 * Math.sin(z * 0.083 + 1.3) + 0.7 * Math.sin(z * 0.23 + 2.0);
  const SUN = (() => { const v = [0.34, 0.1, -1.0], l = Math.hypot(...v); return v.map((x) => x / l); })();

  // Camera, by scene clock: tau, z, height, sideways from the river, look-at z, look-at height, view (degrees).
  const K = [
    [0, 50, 44, 0.0, 14, 0.0, 50],
    [4.5, 24, 15, 0.6, -6, 0.3, 55],
    [9, -14, 1.3, 0.6, -36, 0.2, 60],
    [13, -50, 7.0, 0.2, -82, -1.0, 58],
    [17, -70, 22, 0.0, -110, -5, 55],
  ];
  let lastBird = 0;

  D.scene({
    id: 'river',
    title: 'Река',
    station: 3,
    enter: 'melt',
    enterDur: 2.4,
    beats: [
      {
        dur: 9, hold: 6, ta: 2.6,
        text: '<p class="q">Сколько воды во&nbsp;всех реках мира?</p><h1>Меньше 2 капель из&nbsp;миллиона.</h1><p class="after">Зато реки не&nbsp;стоят на&nbsp;месте: капля доплывает до&nbsp;моря за&nbsp;недели или месяцы.</p>',
        notes: 'Реки кажутся огромными, но в них очень мало воды: меньше двух капель из каждого миллиона капель на Земле. Зато эта вода всё время в движении. Обычно капля проводит в реке от нескольких недель до нескольких месяцев, а потом попадает в море.',
      },
      {
        dur: 8, hold: 5, ta: 3.0, ring: 4,
        text: '<p class="q">И&nbsp;куда она спешит?</p><h1>Обратно в&nbsp;океан.</h1><p class="after">Круг замкнулся.</p>',
        notes: 'Река впадает в море, и капля снова оказывается в океане, там, откуда начался её путь. Этот круговорот повторяется миллиарды лет: солнце снова поднимет каплю паром, и всё начнётся сначала.',
      },
    ],
    init(G) {
      this.P = G.program('river', G.COMMON + FRAG);
      this.vol = G.noiseVolume();
      this.progs = [this.P, this.vol];
    },
    frame(st) {
      const tau = st.tau, T = st.T;
      const k = D.track(K, tau);
      const z = k[0] - Math.min(st.idle, 8) * 0.5;
      const pos = [rx(z) + k[2] + Math.sin(T * 0.13) * 0.08, k[1] + Math.sin(T * 0.21) * 0.05, z];
      const lz = k[3] - Math.min(st.idle, 8) * 0.5;
      const tgt = [rx(lz), k[4], lz];
      const dx = tgt[0] - pos[0], dy = tgt[1] - pos[1], dz = tgt[2] - pos[2], dl = Math.hypot(dx, dy, dz);
      // banking a little into each bend of the river
      const bank = (rx(z - 6) - rx(z)) * 1.2 * deg;
      const rot = D.basis(Math.atan2(-dx / dl, -dz / dl) + Math.sin(T * 0.11) * 0.6 * deg, Math.asin(dy / dl) + Math.sin(T * 0.17) * 0.4 * deg, bank);
      const tan = Math.tan((k[5] / 2) * deg);
      st.exp = 0.74;
      st.shade = 1.0;
      st.focus = D.project([rx(-100), 0, -100], pos, rot, tan);
      this.alt = pos[1];
      return { uCam: pos, uRot: rot, uTan: tan, uSun: SUN, uTime: T, uSteps: 200, uShadow: 9, tVol: this.vol };
    },
    sound(st, A) {
      if (!A.ctx) return;
      const T = st.T, alt = this.alt ?? 5;
      const low = 1 - D.smooth(1.5, 8, alt);
      A.bed('river', { buf: 'pink', type: 'bandpass', freq: 900, q: 0.9, send: 0.25 });
      A.bed('riverlow', { buf: 'brown', type: 'lowpass', freq: 400, send: 0.2 });
      A.bed('highwind', { buf: 'pink', type: 'bandpass', freq: 600, q: 1.8, send: 0.5 });
      A.drone('valley', [196.0, 293.66, 392.0, 493.88, 587.33], { type: 'triangle', detune: 5, freq: 1600, send: 0.8 });
      // the river gets loud as we drop down to it, the wind takes over up high
      A.set('river', (0.05 + 0.2 * low) * (0.85 + 0.15 * Math.sin(T * 2.3) * Math.sin(T * 0.7)), 700 + 500 * low + 150 * Math.sin(T * 1.1));
      A.set('riverlow', 0.12 + 0.18 * low);
      A.set('highwind', (0.1 + 0.16 * (1 - low)) * (0.8 + 0.2 * Math.sin(T * 0.3)), 500 + 200 * Math.sin(T * 0.19));
      A.set('valley', (0.075 + 0.03 * (1 - low)) * D.smooth(0, 3, st.tau));
      if (T - lastBird > 2.2 + Math.random() * 3 && st.tau < 15) { lastBird = T; A.hit('bird', { gain: 0.8, pan: Math.random() * 1.4 - 0.7 }); }
    },
  });
})();
