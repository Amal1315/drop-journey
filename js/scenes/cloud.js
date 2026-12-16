// Scene "Облако": out of the sea's haze we rise above a sea of clouds at sunset; a tall cloud boils up
// ahead of us and grows into a thunderstorm. The clouds are marched through two noise volumes (G.volume).
// The same shader draws the dive through the clouds at the end (finale.js), so it lives in window.CLOUD.
(() => {
  const FRAG = `
precision highp sampler3D;
uniform vec3 uCam;
uniform mat3 uRot;
uniform float uTan;
uniform vec3 uSun;
uniform float uCov;     // how much of the sea of clouds is cloud
uniform float uTower;   // how far the tall cloud has grown (0: not there)
uniform float uStorm;   // 0 a fair evening, 1 a thunderstorm at dusk
uniform vec4 uFlash;    // lightning inside the tall cloud: where, how bright
uniform vec4 uBolt;     // a bolt down its side: x, z, seed, how bright
uniform vec3 uWind;     // how far the wind has carried the clouds
uniform vec4 uDrop;     // a drop of water in front of us (radius 0: none)
uniform int uSteps;
uniform float uDtK;   // step length scale: smaller for a close look straight down
uniform sampler3D tVol;
uniform sampler3D tDet;

const float DB = 1.0;             // the sea of clouds: flat bottom and highest tops, km
const float DT = 2.1;
const float TOP = 11.0;           // nothing above this
const vec2 TW = vec2(0.0, -14.0); // where the tall cloud stands
const float TR = 6.5;             // and how far it reaches sideways
const float SIG = 42.0;           // light lost per km inside thick cloud
const float PI = 3.14159265;

vec3 sunCol(){ return mix(vec3(1.0, 0.64, 0.38) * 3.2, vec3(0.9, 0.5, 0.35) * 0.1, uStorm); }

// the evening sky: deep blue overhead, warm toward the low sun, cool and a little pink away from it
vec3 skyBase(vec3 rd){
  float y = max(rd.y, 0.0);
  float az = dot(normalize(rd.xz + vec2(1e-6, 0.0)), normalize(uSun.xz)) * 0.5 + 0.5;
  vec3 hz = mix(vec3(0.33, 0.35, 0.5), vec3(1.05, 0.63, 0.36), az * az * az);
  vec3 c = mix(hz, vec3(0.02, 0.06, 0.2), pow(smoothstep(-0.02, 0.6, y), 0.5));
  float s = max(dot(rd, uSun), 0.0);
  c += vec3(1.0, 0.56, 0.28) * (pow(s, 5.0) * 0.38 + pow(s, 50.0) * 1.0);
  vec3 dusk = mix(vec3(0.045, 0.05, 0.075), vec3(0.004, 0.008, 0.02), smoothstep(-0.02, 0.5, y));
  return mix(c, dusk, uStorm * 0.93);
}
vec3 sky(vec3 rd){
  float s = max(dot(rd, uSun), 0.0);
  return skyBase(rd) + vec3(1.0, 0.85, 0.62) * smoothstep(0.99965, 0.9999, s) * 50.0 * (1.0 - uStorm);
}
vec3 haze(vec3 rd){ return skyBase(normalize(vec3(rd.x, 0.0, rd.z))); }

// far below, through gaps in the clouds: dusky land lost in haze
vec3 below(vec3 ro, vec3 rd){
  float t = -ro.y / min(rd.y, -1e-4);
  vec3 g = mix(vec3(0.012, 0.016, 0.02), vec3(0.002, 0.003, 0.005), uStorm);
  return mix(g, haze(rd), 1.0 - exp(-t / 40.0));
}

#ifdef CLOUD_PASS
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }

// the tall cloud: a broad foot in the sea of clouds and a column of big round heads that climb as it grows;
// in the storm its top spreads into a flat anvil
// the tall cloud is a heap of round heads: wide ones low down, smaller ones climbing on top (x, y, z, radius in km;
// each grows in turn, rising out of the sea of clouds)
const vec4 HEADS[12] = vec4[12](
  vec4(0.0, 2.3, 0.0, 2.5), vec4(-2.3, 2.5, 1.0, 1.7), vec4(2.4, 2.6, -0.6, 1.8), vec4(0.7, 2.7, 2.3, 1.5),
  vec4(-1.0, 2.9, -2.1, 1.6), vec4(0.3, 4.2, 0.4, 2.0), vec4(-1.2, 4.9, 0.9, 1.5), vec4(1.4, 5.2, -0.4, 1.45),
  vec4(0.4, 6.4, 0.2, 1.6), vec4(-0.5, 7.3, 0.5, 1.2), vec4(0.9, 7.6, -0.2, 1.15), vec4(0.4, 8.5, 0.1, 1.0));
float towerSD(vec3 q){
  float g = uTower, a = smoothstep(0.0, 1.0, uStorm);
  float d = 1e3;
  for(int i = 0; i < 12; i++){
    vec4 h = HEADS[i];
    float k = clamp(g * 1.6 - float(i) * 0.05, 0.0, 1.0);   // how far this head has grown
    if(k <= 0.0) break;
    float hi = smoothstep(4.0, 8.0, h.y) * a;                  // in the storm the upper heads swell, spread and flatten
    float y = mix(DT - 0.3, h.y * mix(1.0, 1.08, a), k);
    vec3 c = vec3(h.x + 0.12 * (y - DT) + hi * 1.3, y, h.z);  // the upper heads lean with the wind
    float r = h.w * mix(0.55, 1.0, k) * (1.0 + hi * 0.5);
    d = smin(d, length((q - c) / vec3(1.0, mix(0.92, 0.72, hi), 1.0)) - r, 0.35);
  }
  if(uStorm > 0.0){
    // the anvil: the top spreads flat under the ceiling of the weather, drawn out downwind
    vec3 an = q - vec3(mix(1.5, 2.6, a), 9.3, 0.3);
    vec2 rad = vec2(mix(1.5, 4.6, a), mix(1.5, 3.4, a));
    float flat_ = max(length(an.xz / rad) - 1.0, abs(an.y) - 0.55) * 0.8;   // a thick flat top under the ceiling of the weather
    d = smin(d, flat_, 1.7);
  }
  return max(d, DB - q.y);
}

// how much cloud there is at p (0..1); fine: with the small billows that carve the edges
float dens(vec3 p, bool fine){
  float f = 0.0;
  vec3 w = p + uWind;
  // the sea of clouds: lumps whose tops are higher the stronger they are
  if(p.y > DB && p.y < DT + 0.05){
    float h = (p.y - DB) / (DT - DB);
    float s = texture(tVol, w * vec3(0.045, 0.07, 0.045)).a * 0.66 + texture(tDet, w * vec3(0.12, 0.15, 0.12)).r * 0.34;
    float sh = (s - (1.0 - uCov)) / uCov;
    f = clamp((sh - h * h) * 5.0, 0.0, 1.0) * smoothstep(0.0, 0.18, h);
  }
  float ft = 0.0;
  // the tall cloud, with heads on heads: big billows, then smaller ones on them
  vec3 q = p - vec3(TW.x, 0.0, TW.y);
  if(uTower > 0.0 && dot(q.xz, q.xz) < TR * TR && p.y > DB){
    float sd = towerSD(q);
    if(sd < 1.3){
      vec3 wt = w - vec3(0.0, uTime * 0.03, 0.0);   // the billows rise as it boils
      float n1 = texture(tDet, wt * 0.12).r;
      float n2 = fine ? texture(tDet, wt * 0.37 + 0.3).r : 0.42;
      float smooth_ = mix(1.0, 0.3, smoothstep(8.0, 9.0, p.y) * uStorm);   // the anvil is smooth, not lumpy
      sd += ((0.42 - n1) * 0.8 + (0.42 - n2) * 0.38) * smooth_;
      // and the smallest heads of all, only where we look (the light does not need them)
      if(fine) sd += (0.42 - texture(tDet, wt * 1.1 + 0.6).g) * 0.13 * smooth_;
      ft = clamp(-sd * 4.5, 0.0, 1.0);
    }
  }
  if(f > 0.0){
    // the sea of clouds: its edges bitten into soft lumps (the light sees the average bite)
    if(fine){
      float det = texture(tDet, w * 0.42 - vec3(0.0, uTime * 0.01, 0.0)).r;
      float e = (1.0 - det) * 0.45;
      f = clamp((f - e) / (1.0 - e), 0.0, 1.0);
    } else f = clamp((f - 0.2) / 0.8, 0.0, 1.0);
  }
  return max(f, ft);
}

float hg(float c, float g){ float g2 = g * g; return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }

// the clouds along the ray: their colour, and how much of what lies behind still shows (a)
vec4 clouds(vec3 ro, vec3 rd){
  float tA, tB;
  if(abs(rd.y) > 1e-5){
    float ta = (DB - ro.y) / rd.y, tb = (TOP - ro.y) / rd.y;
    tA = max(min(ta, tb), 0.0); tB = min(max(ta, tb), 110.0);
  } else { if(ro.y < DB || ro.y > TOP) return vec4(0.0, 0.0, 0.0, 1.0); tA = 0.0; tB = 110.0; }
  if(tB <= tA) return vec4(0.0, 0.0, 0.0, 1.0);
  // where the ray passes the tall cloud's cylinder
  vec2 tc = vec2(1e9, -1e9);
  if(uTower > 0.0){
    vec2 o = ro.xz - TW, dd = rd.xz;
    float a = dot(dd, dd), b = dot(o, dd), c = dot(o, o) - TR * TR, h = b * b - a * c;
    if(h > 0.0 && a > 1e-8){ h = sqrt(h); tc = vec2((-b - h) / a, (-b + h) / a); }
  }
  float ct = dot(rd, uSun);
  float ph = mix(hg(ct, 0.72), hg(ct, -0.2), 0.42) * 4.0 * PI;
  vec3 SC = sunCol();
  vec3 skyL = mix(vec3(0.13, 0.21, 0.42), vec3(0.025, 0.035, 0.065), uStorm);  // light from the blue sky above
  vec3 bounce = mix(vec3(0.3, 0.24, 0.2), vec3(0.01, 0.012, 0.02), uStorm);    // light thrown up by the sunlit sea of clouds
  vec3 hz = haze(rd);
  vec3 col = vec3(0.0);
  float T = 1.0;
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + fract(uTime * 7.31) * 0.618);
  // every pixel starts its steps at its own offset, so the steps never line up into contour lines
  float t = tA + jit * clamp(tA * 0.006, 0.015, 0.16) * uDtK;
  for(int i = 0; i < uSteps; i++){
    if(t > tB || T < 0.012) break;
    vec3 p = ro + rd * t;
    // clear air above the sea of clouds and away from the tall cloud: jump ahead
    if(p.y > DT + 0.05 && (t < tc.x || t > tc.y)){
      float nt = 1e9;
      if(rd.y < 0.0) nt = (DT + 0.04 - ro.y) / rd.y;
      if(tc.x > t) nt = min(nt, tc.x);
      if(nt >= tB) break;
      t = max(nt, t + 0.01) + jit * clamp(nt * 0.006, 0.015, 0.16) * uDtK;
      continue;
    }
    float dt = clamp(t * 0.006, 0.015, 0.16) * uDtK;
    float d = dens(p, true) * smoothstep(0.0, 0.03, t);
    if(d > 0.004){
      // sunlight that reaches this point: a few ever longer steps toward the sun
      // (the sea of clouds is thin: three steps do; near the tall cloud, four)
      float od = 0.0, s = 0.0, ds = 0.07;
      int nl = (t > tc.x && t < tc.y) ? 4 : 3;
      for(int j = 0; j < nl; j++){ od += dens(p + uSun * (s + ds * 0.5), false) * ds; s += ds; ds *= 2.7; }
      od *= SIG;
      // light bounced many times inside reaches deeper: a few softer copies of the direct light
      float L = exp(-od) * ph + 0.3 * exp(-od * 0.25) * mix(ph, 1.0, 0.6) + 0.07 * exp(-od * 0.08);
      // the thin outer skin on the sunny side looks darker against the dense heart ("powder")
      L *= mix(1.0, 1.0 - exp(-d * 9.0), 0.4);
      float hl = clamp((p.y - DB) / 7.0, 0.0, 1.0);
      vec3 S = SC * L + skyL * (0.3 + 0.7 * hl) * (0.55 + 0.45 * (1.0 - d)) + bounce * (1.0 - hl) * 0.45 * exp(-od * 0.05);
      // lightning lights the cloud from inside
      S += vec3(0.62, 0.68, 1.0) * uFlash.w * 7.0 * exp(-length(p - uFlash.xyz) * 0.85);
      S = mix(S, hz, 1.0 - exp(-t / 55.0));   // far clouds fade into the evening haze
      float ab = 1.0 - exp(-d * SIG * dt);
      col += T * ab * S;
      T *= 1.0 - ab;
    } else dt *= 2.5;
    t += dt;
  }
  return vec4(col, T);
}
#endif

// a bolt down the tall cloud's side: a jagged line of light
vec3 bolt(vec3 ro, vec3 rd){
  if(uBolt.w <= 0.0) return vec3(0.0);
  vec2 o = ro.xz - uBolt.xy, d = rd.xz;
  float tt = -dot(o, d) / max(dot(d, d), 1e-6);
  if(tt <= 0.0) return vec3(0.0);
  vec3 p = ro + rd * tt;
  if(p.y < DT - 0.1 || p.y > 5.2) return vec3(0.0);
  float y = p.y, sd = uBolt.z;
  vec2 jag = (vec2(noise(vec2(y * 4.0, sd)), noise(vec2(y * 4.0, sd + 7.0))) - 0.5) * 0.8
           + (vec2(noise(vec2(y * 19.0, sd + 3.0)), noise(vec2(y * 19.0, sd + 9.0))) - 0.5) * 0.2;
  vec2 side = normalize(vec2(-rd.z, rd.x));
  float dist = abs(dot(p.xz - uBolt.xy, side) - dot(jag, side));
  float px = tt * uTan * 2.0 / uRes.y;
  return vec3(0.8, 0.85, 1.0) * uBolt.w * (exp(-dist / (px * 1.6 + 0.004)) * 9.0 + exp(-dist * 2.0) * 0.4);
}

#ifdef CLOUD_PASS
// pass 1, at half size: the clouds alone, and how much of the world behind them shows
void main(){
  vec2 uv = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
  vec3 rd = normalize(uRot * vec3(uv * uTan, 1.0));
  vec4 cl = clouds(uCam, rd);
  fragColor = vec4(cl.rgb * uEnc, cl.a);
}
#else
// pass 2, full size: the sky and the lightning, the clouds laid over them, and the drop in front
uniform sampler2D tClouds;
void main(){
  vec2 uv = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
  vec3 rd = normalize(uRot * vec3(uv * uTan, 1.0));
  vec3 ro = uCam;
  vec3 bg = rd.y < 0.0 ? below(ro, rd) : sky(rd);
  bg += bolt(ro, rd);
  bg += vec3(0.22, 0.24, 0.32) * uFlash.w * 0.3 * smoothstep(-0.1, 0.4, rd.y);   // each flash lights the sky a little
  vec4 cl = texture(tClouds, vUv);
  vec3 col = cl.rgb / uEnc + cl.a * bg;
  if(uDrop.w > 0.0){
    vec3 oc = ro - uDrop.xyz;
    float b = dot(oc, rd), h = b * b - dot(oc, oc) + uDrop.w * uDrop.w;
    if(h > 0.0){
      float td = -b - sqrt(h);
      if(td > 0.0){
        // a drop is a little lens: through it, the very clouds behind it, upside down and squeezed small
        vec3 p = ro + rd * td, n = normalize(p - uDrop.xyz);
        vec3 cv = transpose(uRot) * (uDrop.xyz - ro);
        vec2 cs = cv.xy / cv.z / uTan;                              // the drop's middle on screen
        vec2 sp = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
        vec2 q = cs - (sp - cs) * 0.55;
        vec3 rq = normalize(uRot * vec3(q * uTan, 1.0));
        vec4 cq = texture(tClouds, clamp(vec2(q.x * uRes.y / uRes.x, q.y) * 0.5 + 0.5, 0.0, 1.0));
        vec3 through = cq.rgb / uEnc + cq.a * (rq.y < 0.0 ? below(ro, rq) : sky(rq));
        float F = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
        vec3 rf = reflect(rd, n);
        col = through * (1.0 - F) * vec3(0.92, 0.97, 1.0) + skyBase(rf) * F;
        col *= 1.0 - 0.55 * pow(1.0 - abs(dot(rd, n)), 3.0);       // the dark ring at its edge
        col += sunCol() * 6.0 * pow(max(dot(rf, uSun), 0.0), 400.0);
      }
    }
  }
  fragColor = vec4(col * uEnc, 1.0);
}
#endif
`;

  const deg = D.deg;
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  // the sun low on the left and a little ahead: the clouds' left sides glow, their right sides fall into blue shade
  const SUN = norm([-0.9, 0.15, 0.22]);
  const TW = [0, -14];

  let P = null, PC = null, vol = null, det = null, half = null;
  // Everything the shader needs, for a camera (pos, rot, tan) and the weather; the finale uses it too.
  const uniforms = (o) => ({
    uCam: o.pos, uRot: o.rot, uTan: o.tan, uSun: SUN, uTime: o.T,
    uCov: o.cov ?? 0.74, uTower: o.tower ?? 0, uStorm: o.storm ?? 0,
    uFlash: o.flash || [0, 0, 0, 0], uBolt: o.bolt || [0, 0, 0, 0],
    uWind: o.wind || [o.T * 0.03, 0, 0], uDrop: o.drop || [0, 0, 0, 0],
    uSteps: o.steps ?? 150, uDtK: o.dtk ?? 1, tVol: vol, tDet: det,
  });
  // Draw: the clouds at half size first, then everything at full size with them laid in.
  const draw = (u, target) => {
    G.size(half, target.w * 0.5, target.h * 0.5);
    G.draw(P, u, half);
    u.tClouds = half;
    G.draw(PC, u, target);
  };
  window.CLOUD = { uniforms, draw, SUN, get progs() { return [P, PC, vol, det]; } };

  // Camera path, by scene clock: tau, position (x, y, z in km), what it looks at (x, y, z), view (degrees).
  const K = [
    [0, 3.4, 2.25, 4.2, 0.4, 2.8, -14, 50],
    [4, 3.0, 2.9, 2.0, 0.3, 3.4, -14, 50],
    [8, 2.5, 3.4, -0.4, 0.1, 4.0, -14, 50],
    [12, 3.6, 3.8, -3.6, 0.0, 4.8, -14, 50],
    [16, 4.6, 4.1, -5.6, 0.0, 5.3, -14, 50],
    [20.5, 5.4, 4.5, -3.0, 0.2, 5.8, -14, 56],
    [25, 4.4, 3.3, -0.6, 0.2, 3.2, -14, 60],
  ];

  // Lightning in the storm beat, by the beat's own (real) time: flashes every few seconds, every other one with a bolt.
  const FL = Array.from({ length: 12 }, (_, k) => {
    const h = (x) => { const s = Math.sin(k * 127.1 + x * 311.7) * 43758.5453; return s - Math.floor(s); };
    return {
      at: 3.6 + k * 2.8 + Math.sin(k * 12.9) * 0.6,
      w: 0.65 + 0.35 * h(1),
      pos: [TW[0] + (h(2) - 0.5) * 2.4, 3.2 + h(3) * 3.4, TW[1] + (h(4) - 0.5) * 1.8 + 0.6],
      bolt: k % 2 === 1 ? [TW[0] + 2.2 + h(5) * 1.2, TW[1] + 1.4 + h(6) * 1.0, k * 3.7] : null,
      delay: 0.5 + h(7) * 0.9,
    };
  });
  // two quick pulses, then gone: at most two flashes within a second
  const pulse = (x) => (x < -0.05 || x > 0.4 ? 0 : Math.exp(-((x / 0.045) ** 2)) + 0.6 * Math.exp(-(((x - 0.16) / 0.06) ** 2)));

  let lastBt = 0, lastBi = -1;

  D.scene({
    id: 'cloud',
    title: 'Облако',
    station: 1,
    enter: 'rise',
    enterDur: 2.2,
    beats: [
      {
        dur: 8, hold: 4, ta: 2.2,
        text: '<p class="q">Куда девается пар?</p><h1>Наверху холодно.</h1><p class="after">Там пар остывает в&nbsp;крошечные капельки. Миллиарды таких капелек&nbsp;— это облако.</p>',
        notes: 'Пар поднимается вместе с тёплым воздухом. Чем выше, тем холоднее: на каждый километр вверх воздух остывает примерно на 6–10 градусов. Холодный воздух не может удержать столько пара, и пар оседает на пылинках крошечными капельками. Капельки такие маленькие, что не падают, а парят. Из них и состоит облако.',
      },
      {
        dur: 8, hold: 5, ta: 3.0,
        text: '<p class="q">Сколько весит такое облако?</p><h1 class="big">около <span data-count="500">500</span> тонн</h1><p class="after">Как сто слонов, которые висят у&nbsp;нас над&nbsp;головой.</p>',
        notes: 'В каждом кубометре кучевого облака — около половины грамма воды. А в кубическом километре таких кубометров миллиард, вот и выходит примерно 500 тонн, как сто слонов. Облако не падает, потому что вода разделена на миллиарды крошечных капелек, а их держит поднимающийся тёплый воздух.',
      },
      {
        dur: 9, hold: 6, ta: 3.6,
        text: '<p class="q">Сколько капля живёт в&nbsp;небе?</p><h1 class="big">около <span data-count="10">10</span> дней</h1><p class="after">Потом капельки сливаются, тяжелеют и&nbsp;падают вниз.</p>',
        notes: 'В воздухе капля проводит в среднем около 10 дней — это самая быстрая часть её пути. В облаке капельки сталкиваются и сливаются. Когда капля становится слишком тяжёлой для восходящего воздуха, она падает: идёт дождь. Иногда мелкие капли собираются в грозовую тучу — тогда и молнии.',
      },
    ],
    init(G) {
      P = G.program('cloud', G.COMMON + '#define CLOUD_PASS 1\n' + FRAG);
      PC = G.program('cloud-sky', G.COMMON + FRAG);
      vol = G.noiseVolume();
      det = G.detailVolume();
      half = G.target(1, 1);
      this.progs = [P, PC, vol, det];
    },
    render(st, target) { draw(this.frame(st), target); },
    frame(st) {
      const tau = st.tau, T = st.T;
      const k = D.track(K, tau);
      const pos = [k[0] + Math.sin(T * 0.13) * 0.03, k[1] + Math.sin(T * 0.21) * 0.02, k[2]];
      const dx = k[3] - pos[0], dy = k[4] - pos[1], dz = k[5] - pos[2], dl = Math.hypot(dx, dy, dz);
      const yaw = Math.atan2(-dx / dl, -dz / dl) + Math.sin(T * 0.17) * 0.5 * deg;
      const pitch = Math.asin(dy / dl) + Math.sin(T * 0.23) * 0.35 * deg;
      const rot = D.basis(yaw, pitch, Math.sin(T * 0.19) * 0.6 * deg);
      const tan = Math.tan((k[6] / 2) * deg);

      // the storm beat keeps real time, so the lightning goes on while the presenter talks
      const sb = st.bi === 2 ? st.bt - this.beats[2].delay : st.bi > 2 ? 99 : -1;
      let flash = [0, 0, 0, 0], bolt = [0, 0, 0, 0];
      if (sb > 0) for (const f of FL) {
        const v = pulse(sb - f.at) * f.w;
        if (v > 0.001 && v > flash[3]) {
          flash = [...f.pos, v];
          if (f.bolt) bolt = [...f.bolt, v];
        }
      }
      st.sb = sb;
      const storm = D.smooth(16, 19.5, tau);
      st.exp = D.mix(0.62, 1.7, storm);
      st.shade = 0.55 * (1 - storm);
      st.focus = D.project([TW[0], 2.0, TW[1]], pos, rot, tan);
      this.mood = { storm, tau };
      return uniforms({
        pos, rot, tan, T, cov: 0.8,
        tower: D.smooth(-3, 13, tau), storm, flash, bolt,
        wind: [T * 0.02 + tau * 0.06, 0, T * 0.01],
      });
    },
    sound(st, A) {
      if (!A.ctx || !this.mood) return;
      const { storm, tau } = this.mood, T = st.T;
      A.bed('altwind', { buf: 'pink', type: 'bandpass', freq: 500, q: 2.0, send: 0.25 });
      A.bed('hiss', { buf: 'white', type: 'highpass', freq: 5000 });
      A.bed('rumble', { buf: 'brown', type: 'lowpass', freq: 110, send: 0.3 });
      A.drone('cloudpad', [146.83, 220.0, 277.18, 329.63, 440.0], { type: 'sine', detune: 5, freq: 1400, send: 0.7 });
      const gust = 0.5 + 0.5 * Math.sin(T * 0.37) * Math.sin(T * 0.11 + 2.0);
      A.set('altwind', (0.17 + 0.1 * gust) * (1 + 0.6 * storm), 360 + 260 * gust + 120 * storm);
      A.set('hiss', 0.012 + 0.01 * gust);
      A.set('cloudpad', 0.09 * D.smooth(0, 3, tau) * (1 - storm * 0.85), 900 + 600 * D.smooth(4, 14, tau));
      A.set('rumble', 0.35 * storm);
      // thunder follows each flash a moment later; a close crack when a bolt strikes
      const sb = st.sb ?? -1;
      if (st.bi !== lastBi) { lastBi = st.bi; lastBt = sb; }
      for (const f of FL) {
        const t = f.at + f.delay;
        if (lastBt < t && sb >= t && sb - lastBt < 0.5) A.hit('thunder', { gain: f.bolt ? 1.3 : 0.8, close: !!f.bolt });
      }
      lastBt = sb;
    },
  });
})();
