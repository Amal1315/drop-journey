// Scene "Океан": open sea at sunset, a dive under the surface, then the sun lifts the water as vapour.
(() => {
  const FRAG = `
uniform vec3 uCam;
uniform mat3 uRot;
uniform float uTan;
uniform vec3 uSun;
uniform float uMist;
uniform float uBub;
uniform float uPix;
uniform int uGeo;
uniform int uRef;
uniform int uNrm;
uniform int uSteps;

const float AMP = 1.7;
const float TOP = 0.86;
const float BOT = -0.66;
const vec3 SUNC = vec3(1.0, 0.55, 0.26);
const vec3 SIG = vec3(0.32, 0.075, 0.048);   // how fast water swallows red, green, blue light, per metre

// ---- waves: directional swells with sharp crests, each pulling the next along its slope
vec2 wdx(vec2 p, vec2 d, float f, float t){
  float x = dot(d, p) * f + t;
  float w = exp(sin(x) - 1.0);
  return vec2(w, -w * cos(x));
}
float wav(vec2 p, int n){
  p *= 0.105;
  float a = 0.7, f = 1.0, amp = 1.0, sh = 0.0, sa = 0.0, t = uTime * 1.1;
  for(int i = 0; i < n; i++){
    vec2 d = vec2(sin(a), cos(a));
    vec2 r = wdx(p, d, f, t);
    p += d * r.y * amp * 0.30;
    sh += r.x * amp; sa += amp;
    amp *= 0.81; f *= 1.19; t *= 1.075; a += 1232.399963;
  }
  return sh / sa;
}
float surf(vec2 p, int n){ return (wav(p, n) - 0.5) * AMP; }
vec3 nrm(vec2 p, float e, int n){
  float h = surf(p, n);
  return normalize(vec3(h - surf(p + vec2(e, 0.0), n), e, h - surf(p + vec2(0.0, e), n)));
}

// ---- sky
// 0 facing away from the sun, 1 facing it (compass only)
float azim(vec3 rd){ return dot(normalize(rd.xz + 1e-5), normalize(uSun.xz)) * 0.5 + 0.5; }
vec3 skyBase(vec3 rd){
  float y = max(rd.y, 0.0);
  float az = azim(rd);
  float sd = max(dot(rd, uSun), 0.0);
  vec3 hor = mix(vec3(0.17, 0.13, 0.21), vec3(1.3, 0.47, 0.15), pow(az, 3.0));
  vec3 mid = mix(vec3(0.04, 0.07, 0.17), vec3(0.40, 0.18, 0.17), pow(az, 5.0));
  vec3 c = mix(hor, mid, smoothstep(0.0, 0.16, y));
  c = mix(c, vec3(0.010, 0.022, 0.065), smoothstep(0.1, 0.62, y));
  c += vec3(1.0, 0.36, 0.09) * pow(sd, 8.0) * exp(-y * 6.0) * 0.9;
  c += vec3(1.0, 0.55, 0.25) * pow(sd, 120.0) * 1.6;
  c += vec3(1.0, 0.75, 0.45) * pow(sd, 1500.0) * 6.0;
  return c;
}
vec4 cloud(vec3 rd){
  if(rd.y < 0.004) return vec4(0.0);
  vec2 q = rd.xz / rd.y * vec2(0.45, 1.1) + vec2(uTime * 0.004, uTime * 0.0015);
  float d = fbm(q);
  float d2 = fbm(q + normalize(uSun.xz) * 0.14);
  float cov = smoothstep(0.47, 0.76, d) * smoothstep(0.0, 0.07, rd.y) * (1.0 - smoothstep(0.35, 0.8, rd.y) * 0.6);
  float lit = clamp((d - d2) * 6.0 + 0.25, 0.0, 1.0);
  float az = azim(rd);
  float sd = max(dot(rd, uSun), 0.0);
  vec3 col = mix(vec3(0.03, 0.03, 0.065), vec3(0.15, 0.075, 0.10), az);
  col += vec3(1.35, 0.50, 0.16) * lit * pow(az, 2.5) * 0.85;
  col += vec3(1.3, 0.62, 0.26) * pow(sd, 10.0) * lit * 2.6;
  return vec4(col, cov * 0.95);
}
vec3 sky(vec3 rd, float disc){
  vec3 c = skyBase(rd);
  vec4 cl = cloud(rd);
  c = mix(c, cl.rgb, cl.a);
  c += SUNC * vec3(1.0, 0.92, 0.8) * 45.0 * smoothstep(0.99955, 0.99978, dot(rd, uSun)) * (1.0 - cl.a) * disc;
  return c;
}

// ---- find where a ray from above meets the water: coarse steps, then secant refinement
float trace(vec3 ro, vec3 rd){
  if(rd.y >= -0.0005) return -1.0;
  float t0 = max((TOP - ro.y) / rd.y, 0.0);
  float t1 = min((BOT - ro.y) / rd.y, 700.0);
  float ta = t0;
  vec3 pa = ro + rd * ta;
  float da = pa.y - surf(pa.xz, uGeo);
  if(da < 0.0) return ta;
  float fs = float(uSteps);
  for(int i = 1; i <= uSteps; i++){
    float tb = mix(t0, t1, pow(float(i) / fs, 1.8));
    vec3 pb = ro + rd * tb;
    float db = pb.y - surf(pb.xz, uGeo);
    if(db < 0.0){
      for(int j = 0; j < 5; j++){
        float tm = ta + (tb - ta) * da / (da - db);
        vec3 pm = ro + rd * tm;
        float dm = pm.y - surf(pm.xz, uRef);
        if(dm < 0.0){ tb = tm; db = dm; } else { ta = tm; da = dm; }
      }
      return ta + (tb - ta) * da / (da - db);
    }
    ta = tb; da = db;
  }
  return t1;
}

// ---- the sea seen from above
vec3 water(vec3 ro, vec3 rd, float t){
  vec3 P = ro + rd * t;
  float e = 0.012 + t * 0.0035;
  int n = int(mix(float(uNrm), 8.0, smoothstep(0.0, 260.0, t)));
  vec3 N = nrm(P.xz, e, n);
  // capillary ripples on top of the swell: they make the glitter
  float rw = 1.0 - smoothstep(4.0, 140.0, t);
  if(rw > 0.0){
    // a few short wind-driven wavelets in different directions, their phase bent by noise
    vec2 g = vec2(0.0);
    float warp = noise(P.xz * 0.6) * 5.0;
    float ang = 0.4;
    for(int k = 0; k < 4; k++){
      vec2 dir = vec2(cos(ang), sin(ang));
      float f = 7.0 + float(k) * 4.3;
      float ph = dot(P.xz, dir) * f + uTime * sqrt(9.8 * f) * 0.6 + warp * (1.0 + float(k) * 0.3);
      g += dir * cos(ph) * (0.016 / (1.0 + float(k) * 0.5));
      ang += 2.1;
    }
    N = normalize(N - vec3(g.x, 0.0, g.y) * rw);
  }
  N = normalize(mix(N, vec3(0.0, 1.0, 0.0), smoothstep(60.0, 600.0, t) * 0.7));
  vec3 V = -rd;
  float nv = max(dot(N, V), 0.0);
  float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
  vec3 R = reflect(rd, N); R.y = abs(R.y);
  vec3 refl = sky(R, 0.0);
  float hh = clamp((P.y - BOT) / (TOP - BOT), 0.0, 1.0);
  float fwd = pow(azim(rd), 4.0);
  vec3 body = vec3(0.002, 0.010, 0.018) + vec3(0.02, 0.24, 0.21) * pow(hh, 3.0) * (0.06 + 1.2 * fwd) * 0.5;
  vec3 col = mix(body, refl, F);
  // sun glitter
  vec3 H = normalize(uSun + V);
  float a = 0.032 + smoothstep(0.0, 400.0, t) * 0.11, a2 = a * a;
  float nh = max(dot(N, H), 0.0);
  float dd = nh * nh * (a2 - 1.0) + 1.0;
  float Dg = a2 / (3.14159 * dd * dd);
  float Fh = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  float nl = max(dot(N, uSun), 0.0);
  col += SUNC * 10.0 * Dg * Fh * 0.25 / max(nv, 0.15) * min(nl * 5.0, 1.0);
  // foam on the highest crests, close by
  float fo = smoothstep(0.80, 0.97, hh) * smoothstep(0.35, 0.8, noise(P.xz * 1.7 + uTime * 0.4)) * (1.0 - smoothstep(40.0, 160.0, t));
  col = mix(col, mix(vec3(0.20, 0.16, 0.20), vec3(0.9, 0.55, 0.38), fwd), fo * 0.45);
  // haze towards the horizon
  vec3 fog = skyBase(normalize(vec3(rd.x, 0.015, rd.z)));
  return mix(col, fog, 1.0 - exp(-t * 0.0022));
}

// ---- small things drifting in the water: world-anchored points tested against the ray
float pts(vec3 ro, vec3 rd, float cs, float rad, float rise, float seed, float keep, float ring){
  float acc = 0.0;
  vec3 last = vec3(-1e5);
  for(int i = 0; i < 14; i++){
    float tt = 0.35 + float(i) * cs * 0.5;
    vec3 p = ro + rd * tt;
    vec3 g = p / cs; g.y -= uTime * rise / cs;
    vec3 id = floor(g);
    if(id == last) continue;
    last = id;
    vec3 o = vec3(hash13(id + seed), hash13(id + seed + 1.7), hash13(id + seed + 3.1));
    vec3 c = (id + 0.2 + o * 0.6) * cs; c.y += uTime * rise;
    vec3 w = c - ro;
    float al = dot(w, rd);
    if(al < 0.45) continue;
    float d = length(w - rd * al);
    float px = al * uPix;
    if(o.y > keep) continue;
    float r = rad * (0.5 + o.x);
    float disc = smoothstep(r + px, max(r - px, 0.0), d);
    float core = smoothstep(r * 0.75, r * 0.35, d) * ring;  // bubbles: bright rim, clear middle
    acc += (disc - core) * exp(-al * 0.18);
  }
  return acc;
}

float caus(vec2 p, float t){
  vec2 q = p + vec2(noise(p * 0.8 + t * 0.35), noise(p * 0.8 - t * 0.3 + 4.7)) * 1.1;
  float a = noise(q * 1.9 + vec2(t * 0.25, 0.0));
  float b = noise(q * 2.72 - vec2(0.0, t * 0.3) + 11.0);
  return pow(clamp(1.0 - abs(a - b) * 3.2, 0.0, 1.0), 5.0);
}

// ---- the sea seen from inside
vec3 under(vec3 ro, vec3 rd, vec2 fc){
  float depth = max(-ro.y, 0.0);
  vec3 lw = refract(-uSun, vec3(0.0, 1.0, 0.0), 1.0 / 1.333);   // sunlight after it enters the water
  float toSun = max(dot(rd, -lw), 0.0);
  vec3 inC = (vec3(0.002, 0.034, 0.066) * exp(-depth * 0.05) + vec3(0.0, 0.003, 0.009)) * (0.8 + 3.0 * pow(toSun, 6.0));
  vec3 col; float dist;
  if(rd.y > 0.0){
    float ts = -ro.y / rd.y;
    vec3 sp = ro + rd * ts;
    for(int i = 0; i < 2; i++){ ts = (surf(sp.xz, 10) - ro.y) / rd.y; sp = ro + rd * ts; }
    vec3 Nu = nrm(sp.xz, 0.04 + ts * 0.004, 16);
    vec3 tr = refract(rd, -Nu, 1.333);
    if(dot(tr, tr) < 0.5){
      col = inC * 0.9;                              // total internal reflection: a mirror of the deep
    } else {
      float F = 0.02 + 0.98 * pow(1.0 - max(dot(rd, Nu), 0.0), 5.0);
      col = sky(normalize(tr), 1.0) * (1.0 - F) + inC * F;
    }
    dist = ts;
  } else {
    col = inC * 0.55 * (1.0 + rd.y);
    dist = 90.0;
  }
  vec3 att = exp(-SIG * dist);
  col = col * att + inC * (1.0 - att);
  // shafts of light: march through the water, asking how much sunlight the surface lets down to each point
  float j = hash12(fc + fract(uTime) * 37.0);
  float md = min(dist, 30.0);
  float stp = md / 18.0;
  float acc = 0.0;
  for(int i = 0; i < 18; i++){
    float tq = (float(i) + j) * stp;
    vec3 q = ro + rd * tq;
    if(q.y > 0.0) break;
    float k = q.y / lw.y;
    vec2 s = q.xz - lw.xz * k;
    float c = caus(s * 0.45, uTime * 0.6);
    acc += c * c * exp(-0.09 * (k + tq));
  }
  float g = 0.72;
  float ph = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * toSun, 1.5);
  col += vec3(0.30, 0.70, 0.66) * acc * stp * ph * 0.016 * exp(-depth * 0.03);
  // marine snow and bubbles
  col += vec3(0.4, 0.7, 0.75) * pts(ro, rd, 0.8, 0.006, 0.02, 0.0, 0.7, 0.0) * 0.05;
  if(uBub > 0.0) col += vec3(0.7, 0.92, 1.0) * pts(ro, rd, 0.6, 0.009, 0.85, 7.0, 0.35, 1.0) * 0.32 * uBub;
  return col;
}

// ---- rising vapour: heat shimmer and faint wisps over the water
vec3 mist(vec3 ro, vec3 rd, float tmax, vec3 col, vec2 fc){
  float acc = 0.0;
  float j = hash12(fc + 7.0);
  for(int i = 0; i < 8; i++){
    float t = 1.5 + (float(i) + j) * 3.6;
    if(t > tmax) break;
    vec3 p = ro + rd * t;
    if(p.y > 7.0) continue;
    // tall, slow columns: stretched upright and carried upward
    float d = fbm3(p * vec3(0.34, 0.11, 0.34) + vec3(0.0, -uTime * 0.16, uTime * 0.04));
    acc += smoothstep(0.50, 0.74, d) * exp(-max(p.y, 0.0) * 0.32) * smoothstep(-0.4, 0.6, p.y);
  }
  float fwd = pow(max(dot(rd, uSun), 0.0), 5.0);
  vec3 mc = SUNC * (0.2 + 3.2 * fwd) * pow(azim(rd), 2.0) + vec3(0.08, 0.07, 0.10);
  return mix(col, mc, clamp(acc * 0.14 * uMist, 0.0, 0.5));
}

void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 uv = (fc * 2.0 - uRes) / uRes.y;
  if(uMist > 0.0){
    vec2 sn = vec2(noise(uv * vec2(14.0, 26.0) + vec2(0.0, -uTime * 2.4)), noise(uv * vec2(14.0, 26.0) + vec2(7.3, 3.1 - uTime * 2.4))) - 0.5;
    uv += sn * 0.007 * uMist * smoothstep(0.35, -0.2, uv.y);
  }
  vec3 rd = normalize(uRot * vec3(uv * uTan, 1.0));
  vec3 ro = uCam;
  // which side of the surface the lens is on, decided just in front of it
  float side;
  if(ro.y > TOP + 0.3) side = 1.0;
  else if(ro.y < BOT - 0.3) side = -1.0;
  else { vec3 pn = ro + rd * 0.15; side = pn.y - surf(pn.xz, 12); }
  vec3 col;
  if(side < 0.0){
    col = under(ro, rd, fc);
  } else {
    float t = trace(ro, rd);
    col = t < 0.0 ? sky(rd, 1.0) : water(ro, rd, t);
    if(uMist > 0.0) col = mist(ro, rd, t < 0.0 ? 60.0 : t, col, fc);
  }
  // the waterline on the lens
  float wl = exp(-abs(side) * 70.0) * step(abs(side), 0.5);
  col = mix(col, col * 0.3 + vec3(0.03, 0.09, 0.1), wl * 0.75);
  fragColor = vec4(col * uEnc, 1.0);
}`;

  const deg = Math.PI / 180;

  // Camera path, by scene clock: tau, x, y, z, yaw, pitch, roll, fov (degrees).
  const K = [
    [0, 0, 2.7, 0, 0, -3, 0, 52],
    [6, 0.4, 2.1, -8, -4, -5, 1, 52],
    [7.6, 0.6, 1.0, -11, -5, -18, 0, 54],
    [9.0, 0.6, -1.6, -13, -4, -32, -1, 58],
    [11.0, 0.4, -5.0, -14.5, -2, 4, 0, 60],
    [14.0, 0.0, -7.5, -16, 0, 36, 0, 62],
    [16.5, -0.3, -5.2, -17.5, 2, 28, 0, 60],
    [18.6, -0.5, -1.4, -19, 3, 10, 0, 56],
    [19.6, -0.5, 0.5, -19.8, 3, 3, 0, 54],
    [22.0, -0.6, 4.6, -22, 4, -9, 1, 50],
  ];

  // The same waves as the shader, so the camera can ride them.
  function surfJS(x, z, T, n = 10) {
    let px = x * 0.105, pz = z * 0.105;
    let a = 0.7, f = 1, amp = 1, sh = 0, sa = 0, t = T * 1.1;
    for (let i = 0; i < n; i++) {
      const dx = Math.sin(a), dz = Math.cos(a);
      const ph = (dx * px + dz * pz) * f + t;
      const w = Math.exp(Math.sin(ph) - 1);
      const dw = -w * Math.cos(ph);
      px += dx * dw * amp * 0.3; pz += dz * dw * amp * 0.3;
      sh += w * amp; sa += amp;
      amp *= 0.81; f *= 1.19; t *= 1.075; a += 1232.399963;
    }
    return (sh / sa - 0.5) * 1.7;
  }

  const sunRaw = [0.27, Math.sin(3.8 * deg), -Math.cos(3.8 * deg)];
  const sl = Math.hypot(...sunRaw);
  const SUN = sunRaw.map((v) => v / sl);

  let drift = 0, lastSide = 1, bubbleClock = 0;
  const cam = { under: 0, mist: 0, bub: 0 };

  D.scene({
    id: 'ocean',
    title: 'Океан',
    station: 0,
    enter: 'lens',
    beats: [
      {
        dur: 6, hold: 4, ta: 1.6,
        text: '<p class="q">Если всю воду Земли поделить на&nbsp;100 капель,</p><h1>почти 97 окажутся здесь.</h1><p class="after">И пить их нельзя: они солёные.</p>',
        notes: 'Представьте, что всю воду планеты разлили на сто одинаковых капель. Почти 97 из них — в океанах и морях. Эта вода солёная, поэтому пить её нельзя. Пресной воды — меньше трёх капель из ста, и большая её часть спрятана во льдах.',
      },
      {
        dur: 8, hold: 5, ta: 4.2,
        text: '<p class="q">Сколько капля живёт в&nbsp;океане?</p><h1 class="big">около <span data-count="3000">3000</span> лет</h1><p class="after">Нырнёт сегодня&nbsp;— вынырнет примерно в&nbsp;5000&nbsp;году.</p>',
        notes: 'Под водой капля путешествует очень долго: течения носят её по всей планете. В среднем она остаётся в океане около трёх тысяч лет, в разных источниках называют от 3000 до 3500. Если бы капля нырнула сегодня, вынырнула бы примерно в пятитысячном году.',
      },
      {
        dur: 8, hold: 5, ta: 4.4,
        text: '<p class="q">Как капле выбраться из&nbsp;океана?</p><h1>Стать паром.</h1><p class="after">Соль останется в&nbsp;море, а&nbsp;в&nbsp;небо капля улетит пресной.</p>',
        notes: 'Солнце нагревает воду, и самые быстрые молекулы отрываются и улетают вверх. Это испарение. Соль улететь не может и остаётся в море, поэтому пар всегда пресный. Сам пар невидим: дымка над водой — это уже крошечные капельки. За год с океана испаряется около 420 тысяч кубических километров воды, это примерно 18 озёр Байкал.',
      },
    ],
    init(G) {
      this.P = G.program('ocean', G.COMMON + FRAG);
      this.progs = [this.P];
    },
    frame(st) {
      const k = D.track(K, st.tau);
      drift += st.dt * 0.45; // the camera never quite stops
      const T = st.T;
      const x = k[0] + Math.sin(T * 0.11) * 0.6;
      const z = k[2] - drift;
      let y = k[1];
      const s = surfJS(x, z, T);
      const ride = D.smooth(-0.3, 1.2, k[1]) * (1 - D.smooth(2.6, 5.0, k[1]));
      y += s * 0.8 * ride;
      if (k[1] > 0.9) y = Math.max(y, s + 0.45);
      const near = 1 - D.smooth(1.5, 4, Math.abs(y));
      const yaw = (k[3] + Math.sin(T * 0.17) * 2.0) * deg;
      const pitch = (k[4] + Math.sin(T * 0.53) * 0.7 * near) * deg;
      const roll = (k[5] + Math.sin(T * 0.71) * 1.4 * near) * deg;
      const side = y - s;
      cam.under = D.smooth(0.25, -0.25, side);
      cam.side = side;
      cam.mist = D.smooth(15.5, 20.5, st.tau);
      cam.bub = D.smooth(8.3, 9.3, st.tau) * (1 - D.smooth(11.5, 13.5, st.tau)) + D.smooth(17.6, 18.6, st.tau) * (1 - D.smooth(19.4, 20.2, st.tau));
      const tan = Math.tan((k[6] / 2) * deg);
      st.exp = 0.85 + 0.45 * cam.under;
      st.shade = 0.55 * (1 - cam.under);   // the bright sea and sky under the words
      return {
        uCam: [x, y, z],
        uRot: D.basis(yaw, pitch, roll),
        uTan: tan,
        uSun: SUN,
        uMist: cam.mist,
        uBub: cam.bub,
        uPix: (2 * tan) / D.tA.h,
        uTime: T,
        uGeo: 9, uRef: 12, uNrm: 30, uSteps: 40,
      };
    },
    sound(st, A) {
      if (!A.ctx) return;
      A.bed('surf', { buf: 'brown', type: 'lowpass', freq: 800, send: 0.12 });
      A.bed('foam', { buf: 'white', type: 'bandpass', freq: 2600, q: 0.6 });
      A.bed('wind', { buf: 'pink', type: 'bandpass', freq: 600, q: 1.1 });
      A.bed('deep', { buf: 'brown', type: 'lowpass', freq: 200, send: 0.45 });
      A.bed('steam', { buf: 'white', type: 'highpass', freq: 3800 });
      const T = st.T, u = cam.under;
      const swell = 0.5 + 0.5 * Math.sin(T * 0.62) * Math.sin(T * 0.23 + 1.3);
      A.set('surf', (0.5 + 0.4 * swell) * (1 - u), 420 + 700 * swell * (1 - u));
      A.set('foam', 0.09 * swell * swell * (1 - u));
      A.set('wind', 0.10 * (1 - u), 480 + 220 * Math.sin(T * 0.13));
      A.set('deep', 0.85 * u, 170 + 50 * Math.sin(T * 0.31));
      A.set('steam', 0.06 * cam.mist * (1 - u));
      // a splash whenever the lens crosses the surface
      const side = Math.sign(cam.side || 1);
      if (side !== lastSide) A.hit('splash', { gain: side < 0 ? 1 : 0.6 });
      lastSide = side;
      bubbleClock -= st.dt;
      if (u > 0.5 && bubbleClock <= 0) {
        A.hit('bubble', { gain: 0.6 + cam.bub * 1.4 });
        bubbleClock = (cam.bub > 0.2 ? 0.05 : 0.5) + Math.random() * (cam.bub > 0.2 ? 0.12 : 1.4);
      }
    },
  });
})();
