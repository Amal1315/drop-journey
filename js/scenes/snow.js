// Scene "Снежинка": in a frozen cloud the drop becomes ice: a snowflake grows its six arms in front of us.
(() => {
  const FRAG = `
uniform vec3 uCam;
uniform mat3 uRot;
uniform float uTan;
uniform float uPix;
uniform vec3 uN;       // which way the flake faces
uniform vec3 uU;       // the flake's own x, turning slowly
uniform float uGrow;   // 0: a tiny hexagon, 1: a full star

const float PI = 3.14159265;
const vec3 LDIR = vec3(-0.45, 0.62, 0.64);

// six-fold: any point is folded into one half-arm (the arm runs along +x)
vec2 fold6(vec2 q){
  float a = atan(q.y, q.x), r = length(q);
  a = mod(a + PI / 6.0, PI / 3.0) - PI / 6.0;
  return r * vec2(cos(a), abs(sin(a)));
}
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
float sdHex(vec2 p, float r){
  const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
  p = abs(p); p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
  return length(p) * sign(p.y);
}

// the flake: a hexagonal heart, six arms, side branches that sprout once the tip has passed them
float flake(vec2 q, float g){
  vec2 p = fold6(q);
  float L = 0.1 + 0.9 * g;
  float d = sdHex(q, 0.08 + 0.08 * smoothstep(0.0, 0.25, g));
  d = min(d, sdSeg(p, vec2(0.0), vec2(L, 0.0)) - 0.036 * (1.0 - 0.5 * p.x / L));
  d = min(d, sdHex(p - vec2(L, 0.0), 0.045 * smoothstep(0.1, 0.4, g)));
  // side branches run parallel to the next arm; shorter than their distance from the heart, so they never meet
  for(int i = 0; i < 7; i++){
    float xi = 0.19 + float(i) * 0.1;
    float born = smoothstep(xi + 0.02, xi + 0.22, L);
    float li = born * min(0.25 - float(i) * 0.028, 0.8 * xi) * (0.85 + 0.3 * fract(sin(float(i) * 7.3) * 91.7));
    if(li < 0.002) continue;
    vec2 a = vec2(xi, 0.0), b = a + vec2(0.5, 0.866) * li;
    d = min(d, sdSeg(p, a, b) - 0.017 * (1.0 - 0.35 * born));
  }
  return d;
}

// a soft dark-blue world with blurred crystals of light
vec3 back(vec3 rd, vec2 sc){
  vec3 c = mix(vec3(0.004, 0.012, 0.03), vec3(0.02, 0.05, 0.11), smoothstep(-0.6, 0.8, rd.y + rd.x * 0.3));
  for(int l = 0; l < 3; l++){
    float s = 5.0 + float(l) * 3.0;
    vec2 b = sc * s + vec2(uTime * 0.03 * (1.0 + float(l)), -uTime * 0.05 * (1.0 + float(l)));
    vec2 id = floor(b), f = fract(b) - 0.5;
    vec2 o = hash22(id + float(l) * 17.0) - 0.5;
    float r = 0.09 + 0.15 * hash12(id + 3.0);
    float disc = smoothstep(r, r * 0.8, length(f - o * 0.5));   // (each disc stays inside its own cell: no cut edges)
    float on = step(0.86, hash12(id + 9.0 + float(l)));
    c += mix(vec3(0.3, 0.6, 1.0), vec3(0.8, 0.9, 1.0), hash12(id + 5.0)) * disc * on * (0.035 / (1.0 + float(l)));
  }
  return c;
}

void main(){
  vec2 sc = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
  vec3 rd = normalize(uRot * vec3(sc * uTan, 1.0));
  vec3 ro = uCam;
  vec3 col = back(rd, sc);

  // two more flakes far behind, out of focus
  for(int k = 0; k < 2; k++){
    vec3 c0 = k == 0 ? vec3(-3.4, 1.6, -7.0) : vec3(2.8, -2.2, -9.0);
    vec3 n = normalize(vec3(0.3 - float(k) * 0.5, 0.2, 1.0));
    float dn = dot(rd, n);
    float t = dot(c0 - ro, n) / dn;
    if(t > 0.0){
      vec3 P = ro + rd * t - c0;
      vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), n)), v = cross(n, u);
      float a = uTime * (0.04 + float(k) * 0.03);
      vec2 q = vec2(dot(P, u), dot(P, v)) * mat2(cos(a), -sin(a), sin(a), cos(a)) / 1.2;
      float d = flake(q, 1.0);
      col += vec3(0.35, 0.6, 1.0) * smoothstep(0.12, -0.05, d) * 0.045;
    }
  }

  // the flake itself, a thin plate of ice
  float dn = dot(rd, uN);
  float t = -dot(ro, uN) / dn;
  if(t > 0.0){
    vec3 P = ro + rd * t;
    vec3 V = cross(uN, uU);
    vec2 q = vec2(dot(P, uU), dot(P, V));
    float px = t * uPix * 1.2;
    float d = flake(q, uGrow);
    if(d < 0.06){
      float cover = smoothstep(px, -px, d);
      float e = 0.003;
      vec2 gr = vec2(flake(q + vec2(e, 0.0), uGrow) - d, flake(q + vec2(0.0, e), uGrow) - d) / e;
      float depth = clamp(-d / 0.025, 0.0, 1.0);
      // the plate is thickest along the middle of each branch: its faces tilt toward the edges
      vec3 nrm = normalize(uN * sign(-dn) * 1.0 + (uU * gr.x + V * gr.y) * (1.0 - depth) * 1.6);
      vec3 rf = reflect(rd, nrm);
      float spec = pow(max(dot(rf, LDIR), 0.0), 40.0);
      float fres = 0.04 + 0.96 * pow(1.0 - abs(dot(rd, nrm)), 5.0);
      vec2 p = fold6(q);
      // a ridge down the middle of each arm, and fine steps of growth that follow the outline (as in macro photos)
      float rib = exp(-p.y * 160.0) * step(p.x, 0.1 + 0.9 * uGrow);
      float steps = smoothstep(0.3, 0.9, 0.5 + 0.5 * cos(-d * 520.0)) * smoothstep(0.0, 0.006, -d) * (1.0 - depth * 0.6);
      float ring = smoothstep(0.6, 0.95, 0.5 + 0.5 * cos(sdHex(q, 0.0) * 260.0)) * smoothstep(0.17, 0.05, length(q));   // hexagons in the heart
      // clear ice: the dark world behind shows through, bent by the plate's tilted faces
      vec3 behind = back(normalize(rd + (uU * gr.x + V * gr.y) * 0.04), sc + gr * 0.04);
      vec3 c = behind * 0.9 + vec3(0.2, 0.38, 0.62) * 0.07 * (0.6 + 0.4 * depth);
      c += vec3(0.7, 0.88, 1.0) * (rib * 0.16 + steps * 0.07 + ring * 0.1);
      vec3 film = 0.6 + 0.4 * cos(6.2832 * (dot(nrm, rd) * 2.5 + vec3(0.0, 0.33, 0.67)));   // thin-ice rainbow
      c += vec3(0.75, 0.9, 1.0) * fres * 0.45 + film * spec * 1.6;
      c += vec3(0.7, 0.9, 1.0) * exp(-abs(d) / (0.0015 + px * 0.6)) * 0.45;     // crisp bright edges where the light catches
      col = mix(col, c, cover);
    }
  }
  // fine snow drifting past, close to the lens
  vec2 g = sc * 22.0 + vec2(uTime * 0.6, -uTime * 1.1);
  vec2 id = floor(g), f = fract(g) - 0.5;
  float s = step(0.93, hash12(id)) * smoothstep(0.12, 0.0, length(f - (hash22(id) - 0.5) * 0.6));
  col += vec3(0.7, 0.85, 1.0) * s * 0.35;
  fragColor = vec4(col * uEnc, 1.0);
}`;

  const deg = D.deg;
  const NOTES = [987.77, 1174.66, 1318.51, 1567.98, 1760.0, 1975.53, 2349.32];   // B5 D6 E6 G6 A6 B6 D7: a chime as each pair of branches starts
  let lastG = 0;

  D.scene({
    id: 'snow',
    title: 'Снежинка',
    station: 2,
    enter: 'fall',
    beats: [
      {
        dur: 9, hold: 5, ta: 2.4,
        text: '<p class="q">А если в&nbsp;облаке мороз?</p><h1>Капля станет снежинкой.</h1><p class="after">У&nbsp;неё шесть лучей: так молекулы воды выстраиваются во&nbsp;льду.</p>',
        notes: 'Если в облаке ниже нуля, вода замерзает на крошечных пылинках. Молекулы воды во льду соединяются шестиугольниками, поэтому у снежинки шесть лучей. Каждый луч растёт по-своему: форма зависит от температуры и влажности, через которые пролетает снежинка, поэтому двух одинаковых почти не бывает.',
      },
    ],
    init(G) {
      this.P = G.program('snow', G.COMMON + FRAG);
      this.progs = [this.P];
    },
    frame(st) {
      const tau = st.tau, T = st.T;
      const g = D.smooth(-0.5, 9, tau);
      this.g = g;
      const z = D.mix(4.3, 3.45, D.smooth(0, 9, tau)) - 0.03 * Math.min(st.idle, 5);
      const pos = [-0.95 + Math.sin(T * 0.11) * 0.04, Math.sin(T * 0.15) * 0.03, z];
      const rot = D.basis(Math.sin(T * 0.07) * 0.6 * deg, Math.sin(T * 0.09) * 0.5 * deg, Math.sin(T * 0.05) * 0.8 * deg);
      const tan = Math.tan(20 * deg);
      // the flake tilts slowly, so light runs across its faces
      const a = (14 * Math.sin(T * 0.21)) * deg, b = (22 * Math.sin(T * 0.13 + 1.0)) * deg;
      const N = [Math.sin(b) * Math.cos(a), Math.sin(a), Math.cos(b) * Math.cos(a)];
      const spin = T * 0.05;
      const up = [0, 1, 0];
      let u = [up[1] * N[2] - up[2] * N[1], up[2] * N[0] - up[0] * N[2], up[0] * N[1] - up[1] * N[0]];
      const ul = Math.hypot(...u); u = u.map((x) => x / ul);
      const v = [N[1] * u[2] - N[2] * u[1], N[2] * u[0] - N[0] * u[2], N[0] * u[1] - N[1] * u[0]];
      const U = u.map((x, i) => x * Math.cos(spin) + v[i] * Math.sin(spin));
      st.exp = 1.0;
      st.focus = D.project([0, 0, 0], pos, rot, tan);
      return { uCam: pos, uRot: rot, uTan: tan, uPix: (2 * tan) / D.tA.h, uTime: T, uN: N, uU: U, uGrow: g };
    },
    sound(st, A) {
      if (!A.ctx) return;
      A.bed('frost', { buf: 'pink', type: 'highpass', freq: 3200, send: 0.3 });
      A.bed('coldwind', { buf: 'pink', type: 'bandpass', freq: 800, q: 1.6, send: 0.3 });
      A.drone('icepad', [329.63, 493.88, 659.26, 987.77], { type: 'sine', detune: 7, freq: 2600, send: 0.8 });
      const T = st.T;
      A.set('frost', 0.035 + 0.015 * Math.sin(T * 0.4));
      A.set('coldwind', 0.12 + 0.05 * Math.sin(T * 0.23), 700 + 200 * Math.sin(T * 0.17));
      A.set('icepad', 0.05 * D.smooth(0, 2, st.tau));
      // a chime each time a new pair of branches starts to grow
      const g = this.g ?? 0;
      NOTES.forEach((f, i) => {
        const at = (0.19 + i * 0.1 + 0.07 - 0.1) / 0.9;
        if (lastG < at && g >= at && g - lastG < 0.1) A.hit('chime', { f, pan: (i / 6 - 0.5) * 0.8, gain: 1.3 });
      });
      lastG = g;
    },
  });
})();
