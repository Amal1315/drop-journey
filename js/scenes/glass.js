// Scene "Стакан": a dull school slide with a clip-art glass that turns into a real glass of water on a table.
// The same picture closes the deck (see finale.js), so the shader and camera live in window.GLASS.
(() => {
  const FRAG = `
uniform vec3 uCam;
uniform mat3 uRot;
uniform float uTan;
uniform float uPix;
uniform float uReal;   // how far the real picture has spread from the glass (0: clip-art everywhere)
uniform float uReal2;  // the same, over the fallen slide
uniform float uFall;   // the slide falling back onto the table: 0 standing, 1 lying flat
uniform float uSlosh;  // the water moving in the glass
uniform vec4 uDrop;    // a drop: centre and radius (radius 0: none)
uniform vec2 uRing;    // seconds since a drop hit the water (negative: none), strength
uniform float uWarm;   // strength of the window light
uniform int uIter;     // steps of light inside the glass

const float R = 0.34;     // glass: outer radius
const float RI = 0.322;   // inner radius
const float H = 0.95;     // height
const float BT = 0.075;   // thick bottom
const float LV = 0.66;    // water level
const float HZ = -0.62;   // the slide's hinge: back edge of the table's front part
const vec3 LD = vec3(0.55, 0.5, -0.67);   // towards the window: behind the glass, to the right
const vec3 LC = vec3(1.0, 0.70, 0.44);
const float PI = 3.14159265;

float fres(float c, float f0){ return f0 + (1.0 - f0) * pow(1.0 - clamp(c, 0.0, 1.0), 5.0); }

// ray against the endless upright cylinder of radius r around the y axis: (near, far), or (-1, -1)
vec2 cyl(vec3 ro, vec3 rd, float r){
  float a = dot(rd.xz, rd.xz);
  float b = dot(ro.xz, rd.xz);
  float c = dot(ro.xz, ro.xz) - r * r;
  float h = b * b - a * c;
  if(h < 0.0 || a < 1e-8) return vec2(-1.0);
  h = sqrt(h);
  return vec2((-b - h) / a, (-b + h) / a);
}
float sph(vec3 ro, vec3 rd, vec4 s){
  vec3 oc = ro - s.xyz;
  float b = dot(oc, rd), c = dot(oc, oc) - s.w * s.w, h = b * b - c;
  return h < 0.0 ? -1.0 : -b - sqrt(h);
}

// ---- the room: dark, a bright window out of focus behind the glass, a few soft lights
vec3 room(vec3 rd){
  vec3 c = mix(vec3(0.010, 0.008, 0.008), vec3(0.028, 0.022, 0.020), smoothstep(-0.3, 0.4, rd.y));
  vec3 w = normalize(vec3(LD.x, 0.2, LD.z));
  vec3 wu = normalize(cross(vec3(0.0, 1.0, 0.0), w)), wv = cross(w, wu);
  float fw = dot(rd, w);
  if(fw > 0.0){
    vec2 q = vec2(dot(rd, wu), dot(rd, wv)) / fw;
    float box = max(abs(q.x + 0.05) * 1.2, abs(q.y - 0.1) * 0.75);
    c += LC * smoothstep(0.42, 0.14, box) * 2.6 * uWarm;
    c += LC * exp(-length(q) * 2.0) * 0.5 * uWarm;
  }
  // a tall cool softbox behind the camera, on the left: only ever seen as a reflection on the glass
  vec3 sb = vec3(-0.78, 0.3, 0.55);
  float fs = dot(rd, sb);
  if(fs > 0.0){
    vec3 su = normalize(cross(vec3(0.0, 1.0, 0.0), sb)), sv = cross(sb, su);
    vec2 q = vec2(dot(rd, su), dot(rd, sv)) / fs;
    c += vec3(0.85, 0.93, 1.0) * smoothstep(0.3, 0.12, max(abs(q.x) * 1.5, abs(q.y) * 0.65)) * 1.2 * uWarm;
  }
  vec2 b = vec2(atan(rd.x, -rd.z) * 5.0, rd.y * 5.0);
  vec2 id = floor(b), f = fract(b) - 0.5;
  vec2 o = hash22(id) - 0.5;
  float rr = 0.15 + 0.14 * hash12(id + 3.1);
  float disc = smoothstep(rr, rr - 0.05, length(f - o * 0.45));
  float on = step(0.72, hash12(id + 7.7)) * smoothstep(-0.05, 0.25, rd.y);
  vec3 bc = mix(vec3(1.0, 0.62, 0.32), vec3(0.45, 0.62, 0.7), step(0.65, hash12(id + 1.3)));
  c += bc * disc * on * 0.08 * uWarm;
  return c;
}

vec3 wood(vec2 p){
  float g = fbm(vec2(p.x * 0.3, p.y * 6.0));
  float r = sin(p.y * 17.0 + g * 12.0 + noise(p * vec2(0.4, 1.5)) * 5.0) * 0.5 + 0.5;
  vec3 c = mix(vec3(0.075, 0.034, 0.016), vec3(0.17, 0.088, 0.042), r * 0.3 + g * 0.7);
  return c * (0.88 + 0.24 * noise(p * vec2(1.5, 70.0)));
}

// ---- water in the glass: still, sloshing, or with rings from a drop
float wh(vec2 p){
  float h = uSlosh * 0.012 * sin(p.x * 11.0 + uTime * 7.0) * cos(p.y * 9.0 - uTime * 5.0);
  if(uRing.x > 0.0){
    float r = length(p);
    for(int k = 0; k < 3; k++){
      float tk = uRing.x - float(k) * 0.22;
      if(tk <= 0.0) continue;
      float x = r - tk * 0.24;
      h += uRing.y * 0.0035 * sin(x * 95.0) * exp(-x * x * 260.0) * exp(-tk * 0.7) / (1.0 + r * 5.0);
    }
  }
  return h;
}
vec3 wnormal(vec2 p){
  float e = 0.003;
  float h0 = wh(p);
  return normalize(vec3(h0 - wh(p + vec2(e, 0.0)), e, h0 - wh(p + vec2(0.0, e))));
}

// light that reaches the table past the glass: a pale shadow, and a bright line where the water focuses it
vec3 glassLight(vec3 q){
  if(length(q.xz) < R) return vec3(0.7);   // right under the glass
  vec2 lx = normalize(LD.xz);
  float s = dot(-q.xz, lx);
  if(s < 0.0) return vec3(1.0);
  float off = length(q.xz + lx * s);
  float hgt = s / length(LD.xz) * LD.y;
  float soft = 0.012 + s * 0.05;                              // the shadow blurs as it gets longer
  float inside = smoothstep(R + soft, R - soft, off) * smoothstep(H + soft * 2.0, H - soft * 2.0, hgt);
  vec3 tr = vec3(0.8);
  if(hgt < LV){
    float f = 2.2 * R;
    float stir = uSlosh * 0.6 + (uRing.x > 0.0 ? uRing.y * exp(-uRing.x * 1.2) : 0.0);
    float wob = stir * 0.025 * sin(off * 50.0 - uTime * 9.0 + s * 20.0);
    float w = max(R * abs(1.0 - s / f), 0.012);
    float beam = smoothstep(w + soft, w * 0.4, off + wob);
    float I = min(R / w, 6.0) * 0.55 * exp(-max(s - f, 0.0) * 2.5);   // past the focus the light spreads and fades
    tr = mix(vec3(0.42, 0.47, 0.45), vec3(1.0, 0.96, 0.86) * max(I, 0.42), beam);
  }
  tr *= 1.0 - smoothstep(0.75, 1.0, off / R) * 0.4;
  return mix(vec3(1.0), tr, inside);
}

// the table (or the slide) lit by the window; qf: the point as if the slide lay flat
vec3 surfaceLit(vec3 qf, vec3 n, vec3 rd, float woodT){
  vec3 alb = mix(vec3(0.6), wood(qf.xz), woodT);
  float nl = max(dot(n, LD), 0.0);
  float pool = exp(-length(qf.xz - vec2(0.3, -0.2)) * 0.55);    // the window lights a patch of the table, the rest falls away
  vec3 sh = mix(vec3(1.0), glassLight(qf), smoothstep(0.9, 1.0, n.y));
  float ao = 1.0 - 0.5 * exp(-abs(length(qf.xz) - R) * 16.0) * smoothstep(0.9, 1.0, n.y);
  vec3 c = alb * (LC * 3.6 * uWarm * nl * pool * sh + vec3(0.03, 0.035, 0.045)) * ao;
  float F = fres(dot(-rd, n), 0.04);
  c += room(reflect(rd, n)) * F * woodT;
  return c;
}

// ---- the table's front half (up to the hinge) and the slide
float tableHit(vec3 ro, vec3 rd){
  if(rd.y >= -1e-5) return -1.0;
  float t = -ro.y / rd.y;
  vec3 p = ro + rd * t;
  if(p.z < HZ || p.z > 7.0 || abs(p.x) > 8.0) return -1.0;
  return t;
}
float slideHit(vec3 ro, vec3 rd, out float v, out vec3 n){
  float a = uFall * PI * 0.5;
  vec3 dv = vec3(0.0, cos(a), -sin(a));
  n = vec3(0.0, sin(a), cos(a));
  v = 0.0;
  float dn = dot(rd, n);
  if(abs(dn) < 1e-5) return -1.0;
  float t = dot(vec3(0.0, 0.0, HZ) - ro, n) / dn;
  if(t <= 0.0) return -1.0;
  vec3 p = ro + rd * t;
  v = dot(p - vec3(0.0, 0.0, HZ), dv);
  if(v < 0.0 || v > 7.5 || abs(p.x) > 8.0) return -1.0;
  return t;
}

// everything outside the glass, as the real picture
vec3 envReal(vec3 ro, vec3 rd){
  float v; vec3 n;
  float ts = slideHit(ro, rd, v, n);
  float tt = tableHit(ro, rd);
  if(tt < 0.0 && ts < 0.0) return room(rd);
  vec3 qf; float wt, paper = 0.0;
  if(tt > 0.0 && (ts < 0.0 || tt < ts)){ qf = ro + rd * tt; n = vec3(0.0, 1.0, 0.0); wt = 1.0; }
  else {
    vec3 q = ro + rd * ts; qf = vec3(q.x, 0.0, HZ - v); wt = smoothstep(0.3, 1.0, uFall) * uReal2;
    paper = 1.0 - uReal2;   // until it has landed and turned to wood, the slide stays a white sheet
  }
  vec3 c = surfaceLit(qf, n, rd, wt);
  return mix(c, vec3(0.92) * mix(1.0, 0.8, sin(uFall * PI * 0.5)), paper);
}

// ---- the real glass: walls, water, light bending at each surface.
// One look into the world per step (a single call site keeps the compiled shader small),
// and the loop's length comes from a uniform so the compiler does not unroll it.
vec3 glassReal(vec3 ro, vec3 rd, float tIn, bool fromTop){
  vec3 p = ro + rd * tIn;
  vec3 d = rd;
  vec3 col = vec3(0.0), thr = vec3(1.0);
  int med = 0;  // 0: air inside the glass, 1: water, 2: only through the wall
  vec3 TINT = vec3(0.93, 0.975, 0.96);
  if(!fromTop){
    vec3 N = normalize(vec3(p.x, 0.0, p.z));
    float c = dot(-d, N);
    float F = fres(c, 0.04);
    col += F * room(reflect(d, N));
    // the thick wall seen edge-on: the light behind runs along it
    float edge = 1.0 - c;
    col += LC * uWarm * pow(edge, 6.0) * (dot(normalize(vec3(-N.z, 0.0, N.x)), normalize(vec3(LD.x, 0.0, LD.z))) * 0.5 + 0.5) * 1.2;
    thr *= (1.0 - F) * TINT * (1.0 - pow(edge, 3.0) * 0.5);
    vec2 ci0 = cyl(p, d, RI);
    if(ci0.y < 0.0) med = 2;
    else {
      p += d * max(ci0.x, 0.0);   // through the wall's thickness, to the inside
      if(p.y < LV){ d = refract(d, normalize(vec3(p.x, 0.0, p.z)), 1.0 / 1.33); med = 1; }
    }
  }
  for(int i = 0; i < uIter; i++){
    vec3 eP = p, eD = d, eW = vec3(0.0);
    bool done = false;
    if(med == 2){ eP = p + d * 0.05; eW = thr * 0.5; done = true; }
    else {
      vec2 ci = cyl(p, d, RI);
      float tw = ci.y > 1e-4 ? ci.y : 1e9;
      float tsf = 1e9;
      if(abs(d.y) > 1e-5){ float ts = (LV - p.y) / d.y; if(ts > 1e-4) tsf = ts; }
      float tb = (med == 1 && d.y < 0.0) ? max((BT - p.y) / d.y, 0.0) : 1e9;
      float tt = (med == 0 && d.y > 0.0) ? max((H - p.y) / d.y, 0.0) : 1e9;
      float tm = min(min(tw, tsf), min(tb, tt));
      vec3 q = p + d * tm;
      if(tm == tb || tm == tt){
        // out through the open top, or down through the thick bottom onto the table (dim and greenish)
        eP = q; eW = thr * (tm == tb ? vec3(0.55, 0.75, 0.7) : vec3(1.0)); done = true;
      } else if(tm == tsf){
        vec3 Nw = wnormal(q.xz);
        if(med == 1){
          vec3 tr = refract(d, -Nw, 1.33);
          if(dot(tr, tr) < 0.01){ d = reflect(d, -Nw); thr *= 0.97; }   // the underside of the surface: a mirror
          else { thr *= 1.0 - fres(dot(d, Nw), 0.02); d = tr; med = 0; }
        } else {
          float F = fres(dot(-d, Nw), 0.02);
          eP = q; eD = reflect(d, Nw); eW = thr * F;
          col += thr * LC * uWarm * smoothstep(RI - 0.005, RI, length(q.xz)) * 0.35;   // where the water climbs the glass
          thr *= 1.0 - F;
          d = refract(d, Nw, 1.0 / 1.33); med = 1;
        }
        p = q;
      } else if(med == 1){
        // the far wall, from inside the water
        vec3 No = normalize(vec3(q.x, 0.0, q.z));
        vec3 tr = refract(d, -No, 1.33);
        if(dot(tr, tr) < 0.01) d = reflect(d, -No);
        else {
          float F = fres(dot(d, No), 0.02);
          eP = q; eD = tr; eW = thr * (1.0 - F) * TINT;
          thr *= F; d = reflect(d, -No);
        }
        p = q;
      } else { eP = q; eW = thr * TINT; done = true; }
    }
    if(eW.x + eW.y + eW.z > 0.003) col += eW * envReal(eP, eD);
    if(done) return col;
  }
  return col + thr * vec3(0.01, 0.02, 0.02);
}

// ---- the same glass as school clip-art: flat colours, a white gloss stripe, dark outlines
vec3 toonGlass(vec3 ro, vec3 rd, float t){
  vec3 p = ro + rd * t;
  float dAx = abs(ro.x * rd.z - ro.z * rd.x) / max(length(rd.xz), 1e-5);
  float px = t * uPix;
  float side = dot(p.xz, normalize(uRot[0].xz)) / R;
  float wl = LV + uSlosh * 0.03 * sin(side * 4.0 + uTime * 8.0);
  vec3 c = p.y < wl ? vec3(0.13, 0.46, 0.88) : vec3(0.74, 0.86, 0.95);
  float gl = smoothstep(-0.8, -0.74, side) * smoothstep(-0.5, -0.56, side) * smoothstep(0.1, 0.16, p.y) * smoothstep(0.86, 0.8, p.y);
  c = mix(c, vec3(1.0), gl * 0.9);
  float line = smoothstep(2.6 * px, 1.3 * px, R - dAx);
  line = max(line, smoothstep(2.0 * px, 0.8 * px, abs(p.y - wl)));
  line = max(line, smoothstep(2.6 * px, 1.3 * px, p.y));
  line = max(line, smoothstep(2.6 * px, 1.3 * px, H - p.y));
  return mix(c, vec3(0.02, 0.05, 0.13), line);
}

vec3 dropCol(vec3 ro, vec3 rd, float t){
  vec3 p = ro + rd * t, N = normalize(p - uDrop.xyz);
  float F = fres(dot(-rd, N), 0.02);
  vec3 through = envReal(p, normalize(mix(rd, -N, 0.45)));   // a ball of water bends the world hard
  vec3 c = mix(through * 0.9, room(reflect(rd, N)), F);
  c += LC * 12.0 * pow(max(dot(reflect(rd, N), normalize(LD)), 0.0), 300.0);
  return c;
}

void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 uv = (fc * 2.0 - uRes) / uRes.y;
  vec3 rd = normalize(uRot * vec3(uv * uTan, 1.0));
  vec3 ro = uCam;

  // the nearest thing along the ray
  float tB = 1e9; int kind = 0;   // 0 room, 1 table, 2 slide, 3 glass side, 4 into the open top, 5 rim, 6 drop
  float v; vec3 sn;
  float tt = tableHit(ro, rd);
  if(tt > 0.0){ tB = tt; kind = 1; }
  float ts = slideHit(ro, rd, v, sn);
  if(ts > 0.0 && ts < tB){ tB = ts; kind = 2; }
  vec2 cg = cyl(ro, rd, R);
  if(cg.x > 0.0 && cg.x < tB){
    float y = ro.y + rd.y * cg.x;
    if(y >= 0.0 && y <= H){ tB = cg.x; kind = 3; }
  }
  if(rd.y < 0.0 && ro.y > H + 0.04){
    float th = (H - ro.y) / rd.y;
    float rh = length((ro + rd * th).xz);
    if(th < tB && rh < R){ tB = th; kind = rh < RI ? 4 : 5; }
  }
  if(uDrop.w > 0.0){
    float td = sph(ro, rd, uDrop);
    if(td > 0.0 && (td < tB || kind == 3 || kind == 4)){ tB = td; kind = 6; }   // inside the glass too
  }

  // the real picture
  vec3 real;
  if(kind <= 2) real = envReal(ro, rd);
  else if(kind <= 4) real = glassReal(ro, rd, tB, kind == 4);
  else if(kind == 5){
    // the rim's rounded top: mostly clear, lit along the arc that faces the window
    vec3 q = ro + rd * tB;
    float a = clamp((length(q.xz) - RI) / (R - RI), 0.0, 1.0);
    vec2 o = normalize(q.xz) * (a - 0.5) * 2.5;
    float arc = pow(max(dot(normalize(q.xz), normalize(LD.xz)), 0.0), 3.0);
    real = vec3(0.025, 0.03, 0.03) + room(reflect(rd, normalize(vec3(o.x, 1.0, o.y)))) * 0.6
         + LC * uWarm * (0.06 + 1.3 * arc) * sin(a * PI);
  }
  else real = dropCol(ro, rd, tB);

  // the clip-art picture: white paper and the flat glass
  vec3 toon = kind == 3 ? toonGlass(ro, rd, tB) : vec3(0.92);
  if(kind == 2) toon *= mix(1.0, 0.8, sin(uFall * PI * 0.5));   // the falling sheet catches a little shade

  // the real picture spreads out from the water in the glass
  vec3 P = ro + rd * min(tB, 30.0);
  // (distance squeezed into 0..1, so at the end it has reached everything, however far)
  float f = 1.0 - exp(-length(P - vec3(0.0, 0.35, 0.0)) * 0.5) + fbm(P.xz * 2.5 + P.y * 1.7) * 0.15;
  float m = smoothstep(f - 0.03, f + 0.03, uReal * 1.25);
  if(kind == 2) m = smoothstep(f - 0.05, f + 0.05, uReal2 * 1.25);
  if(kind == 0 || kind >= 4) m = 1.0;
  vec3 col = mix(toon, real, m);
  col += vec3(0.55, 0.85, 1.0) * (1.0 - abs(m * 2.0 - 1.0)) * 0.7 * step(float(kind), 3.0) * step(0.5, float(kind));
  fragColor = vec4(col * uEnc, 1.0);
}`;

  const deg = D.deg;

  // Camera keys: tau, composition (1: glass in the right third), look-at height, half the visible height
  // at the glass, yaw, pitch, vertical view (degrees). Same visible height with a wider view = the camera
  // comes closer: a flat slide turns into a deep scene.
  function cam(k, T, sway) {
    const [comp, ty, S, yaw0, pitch0, fov] = k;
    const yaw = (yaw0 + Math.sin(T * 0.21) * 1.2 * sway) * deg;
    const pitch = (pitch0 + Math.sin(T * 0.33) * 0.5 * sway) * deg;
    const tan = Math.tan((fov / 2) * deg);
    const rot = D.basis(yaw, pitch, Math.sin(T * 0.27) * 0.4 * sway * deg);
    const d = S / tan;
    const asp = innerWidth / innerHeight;
    const shift = -comp * 0.4 * S * asp;
    const t = [rot[0] * shift, ty + rot[1] * shift, rot[2] * shift];
    const pos = [t[0] - rot[6] * d, t[1] - rot[7] * d, t[2] - rot[8] * d];
    return { pos, rot, tan };
  }

  function uniforms(c, o) {
    return {
      uCam: c.pos, uRot: c.rot, uTan: c.tan, uPix: (2 * c.tan) / D.tA.h, uTime: D.T,
      uReal: o.real ?? 1, uReal2: o.real2 ?? 1, uFall: o.fall ?? 1, uSlosh: o.slosh ?? 0,
      uDrop: o.drop || [0, 0, 0, 0], uRing: o.ring || [-1, 0], uWarm: o.warm ?? 1, uIter: 5,
    };
  }

  // A drop that falls into the glass in slow motion at time t0 (scene clock), then the little jet that kicks back up.
  const LV = 0.66;
  function drop(tau, t0, y0) {
    const g = 0.9;   // slow motion
    const hitAt = t0 + Math.sqrt((2 * (y0 - LV)) / g);
    let dr = [0, 0, 0, 0];
    if (tau >= t0 && tau < hitAt) dr = [0, y0 - 0.5 * g * (tau - t0) ** 2, 0, 0.03];
    const a = tau - hitAt;
    if (a > 0.15 && a < 0.75) dr = [0, LV + 0.07 * Math.sin((Math.PI * (a - 0.15)) / 0.6), 0, 0.013];
    return { drop: dr, ring: [tau - hitAt, 1], hitAt };
  }

  window.GLASS = { FRAG, cam, uniforms, drop, LV };

  // ---------- the boring slide's own words, in the page ----------
  const SLIDE = `<h2>Круговорот воды в природе</h2>
<ul><li>Испарение</li><li>Конденсация</li><li>Осадки</li></ul>
<p class="cap">Рис. 1. Стакан воды</p><span class="pg">1</span>`;

  // tau when each piece flies in (bullets) and when it drops off (all of them)
  const FLY = [3.3, 4.1, 4.9];
  const DROP = { title: 9.0, b0: 8.3, b1: 8.5, b2: 8.7, cap: 9.15, pg: 9.3 };
  let el = null, parts = null, lastTau = 0, lastTl = 0;

  function fallOf(tau, t0, seed) {
    const a = tau - t0;
    if (a <= 0) return null;
    const y = 0.5 * 240 * a * a;                 // vh, under gravity
    const x = Math.sin(seed * 9.1) * 6 * a;       // drifts a little sideways
    const r = (seed % 2 ? 1 : -1) * (25 + seed * 7) * a * a;
    return { x, y, r };
  }

  const K = [
    [0, 1.0, 0.665, 1.27, 0, 0, 14],
    [6.0, 1.0, 0.665, 1.27, 0, 0, 14],
    [9.6, 1.0, 0.64, 1.25, 1.5, -1.5, 15],
    [13.0, 0.85, 0.56, 1.05, 12, -8, 32],
    [17.0, 0.72, 0.52, 0.92, 19, -10, 38],
    [20.2, 0.3, 0.7, 0.62, 24, -24, 40],
    [24.0, 0.12, 0.7, 0.52, 28, -30, 40],
  ];

  D.scene({
    id: 'glass',
    title: 'Стакан воды',
    beats: [
      {
        dur: 3, hold: 3,
        notes: 'Начинаем с самой обычной школьной презентации: заголовок, картинка, подпись. Нажмите «дальше», чтобы показать пункты.',
      },
      {
        dur: 3, hold: 3,
        notes: 'Три слова из учебника: испарение, конденсация, осадки. Звучит скучно? Давайте посмотрим на это по-настоящему.',
      },
      {
        dur: 11, hold: 4, ta: 7.6,
        text: '<p class="q">Обычный стакан воды из-под крана.</p><h1>Ей больше 4 миллиардов лет.</h1><p class="after">Возможно, её уже пил динозавр.</p>',
        notes: 'Вода на Земле очень древняя: океаны были на планете уже больше 4 миллиардов лет назад. Вода не исчезает, а ходит по кругу, поэтому капли из этого стакана могли побывать где угодно. Даже в динозавре.',
      },
      {
        dur: 7, hold: 3, ta: 4.0,
        text: '<p class="q">Как она сюда попала?</p><h1>Проследим путь одной капли.</h1><p class="after">Он начинается в океане.</p>',
        notes: 'Капля, которая сейчас упадёт в стакан, проделала долгий путь. Пройдём его вместе: океан, облако, лёд, река.',
      },
    ],
    init(G) {
      this.P = G.program('glass', G.COMMON + FRAG);
      this.progs = [this.P];
      el = D.html('slide', SLIDE, '#text'); // fixed markup written in this deck
      el.hidden = true;
      parts = {
        title: el.querySelector('h2'), cap: el.querySelector('.cap'), pg: el.querySelector('.pg'),
        b0: el.querySelectorAll('li')[0], b1: el.querySelectorAll('li')[1], b2: el.querySelectorAll('li')[2],
      };
    },
    hide() { if (el) el.hidden = true; },
    frame(st) {
      const tau = st.tau, T = st.T;
      // ---- the slide's words
      el.hidden = tau > 11;
      if (!el.hidden) {
        Object.entries(parts).forEach(([k, p], i) => {
          let tf = '', op = 1;
          const bi = k[0] === 'b' ? +k[1] : -1;
          if (bi >= 0) {
            const u = D.clamp((tau - FLY[bi]) / 0.45);
            op = u > 0 ? 1 : 0;
            tf = `translateY(${(1 - u) * 70}vh)`;  // PowerPoint's "fly in from below"
          }
          const f = fallOf(tau, DROP[k], i + 1);
          if (f) tf = `translate(${f.x}vw, ${f.y}vh) rotate(${f.r}deg)`;
          p.style.opacity = op;
          p.style.transform = tf;
        });
      }
      // ---- the change
      const slosh = D.smooth(6.2, 7.0, tau) * (1 - D.smooth(8.5, 12, tau));
      const real = D.smooth(7.0, 10.8, tau);
      const fu = D.clamp((tau - 9.8) / 1.6);
      let fall = fu * fu;
      if (tau > 11.4) fall = 1 - 0.07 * Math.exp(-(tau - 11.4) * 5) * Math.abs(Math.sin((tau - 11.4) * 13));
      const real2 = D.smooth(11.3, 13.8, tau);
      st.raw = 1 - D.smooth(7.8, 10.5, tau);
      st.exp = 1.1;
      const sway = D.smooth(10, 14, tau);
      const c = cam(D.track(K, tau), T, sway);
      // the drop keeps real time (the beat's eased clock would make it fall in jerks)
      const b = this.beats[st.bi];
      st.tl = st.bi === 3 ? b.start + st.bt - b.delay : tau;
      const dr = drop(st.tl, 19.5, 1.45);
      this.hitAt = dr.hitAt;
      st.focus = D.project([0, LV, 0], c.pos, c.rot, c.tan);
      this.cam = c;
      return uniforms(c, { real, real2, fall, slosh, drop: dr.drop, ring: dr.ring });
    },
    sound(st, A) {
      const tau = st.tau, prev = lastTau, tl = st.tl ?? tau, prevL = lastTl;
      lastTau = tau; lastTl = tl;
      if (!A.ctx) return;
      const crossed = (t) => prev < t && tau >= t && tau - prev < 0.5;
      // the clock ticks while the slide is boring, and stops dead when things change
      if (tau < 6) { const s = Math.floor(tau), ps = Math.floor(prev); if (s !== ps && tau - prev < 0.5) A.hit('clock', { tock: s % 2 === 1 }); }
      FLY.forEach((t) => crossed(t) && A.hit('mouse'));
      if (crossed(6.35)) A.hit('slosh');
      if (crossed(6.7)) A.hit('swell');
      // pieces of the slide hit the floor below the frame
      Object.values(DROP).forEach((t, i) => crossed(t + 0.62) && A.hit('clack', { pan: (i / 5 - 0.5) * 0.8 }));
      if (crossed(10.2)) A.hit('whoosh', { gain: 0.8 });
      if (crossed(11.4)) A.hit('thud');
      if (this.hitAt && prevL < this.hitAt && tl >= this.hitAt && tl - prevL < 0.5) A.hit('plink', { gain: 1.2 });
      const real = D.smooth(8, 12, tau);
      A.bed('room', { buf: 'brown', type: 'lowpass', freq: 240, send: 0.1 });
      A.bed('air', { buf: 'pink', type: 'bandpass', freq: 1300, q: 0.6 });
      A.set('room', 0.22 * real);
      A.set('air', 0.025 * real);
    },
  });
})();
