// Minimal WebGL2 layer: full-screen passes, render targets, programs compiled in the background.
(() => {
  const G = (window.G = {});
  let gl;

  const VS = `#version 300 es
out vec2 vUv;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  // Shared by every fragment shader: header, hashes, noise.
  G.COMMON = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uRes;
uniform float uEnc;
uniform float uTime;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3){ p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}
float noise3(vec3 p){
  vec3 i = floor(p), f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
  float a = hash13(i), b = hash13(i + vec3(1, 0, 0)), c = hash13(i + vec3(0, 1, 0)), d = hash13(i + vec3(1, 1, 0));
  float e = hash13(i + vec3(0, 0, 1)), f1 = hash13(i + vec3(1, 0, 1)), g = hash13(i + vec3(0, 1, 1)), h = hash13(i + vec3(1, 1, 1));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, f1, u.x), mix(g, h, u.x), u.y), u.z);
}
const mat2 ROT2 = mat2(0.8, -0.6, 0.6, 0.8);
float fbm(vec2 p){ float s = 0.0, a = 0.5; for(int i = 0; i < 5; i++){ s += a * noise(p); p = ROT2 * p * 2.03 + 17.1; a *= 0.5; } return s; }
float fbm3(vec3 p){ float s = 0.0, a = 0.5; for(int i = 0; i < 4; i++){ s += a * noise3(p); p = p * 2.02 + vec3(13.1, 7.7, 3.3); a *= 0.5; } return s; }
`;

  G.init = (canvas) => {
    gl = canvas.getContext('webgl2', {
      antialias: false, alpha: false, depth: false, stencil: false,
      premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance',
    });
    if (!gl) return null;
    G.gl = gl;
    G.float = !!gl.getExtension('EXT_color_buffer_float');
    G.enc = G.float ? 1 : 1 / 8; // without float targets, HDR is squeezed into 8 bits
    G.par = gl.getExtension('KHR_parallel_shader_compile');
    G.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    // the scene's picture is also read blurred, from its smaller copies, for the glow around bright light
    G.mipSampler = gl.createSampler();
    gl.samplerParameteri(G.mipSampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.samplerParameteri(G.mipSampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.samplerParameteri(G.mipSampler, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.samplerParameteri(G.mipSampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    G.vao = gl.createVertexArray();
    G.vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(G.vs, VS);
    gl.compileShader(G.vs);
    return gl;
  };

  // Compilation starts now; ready() answers without blocking where the browser allows it.
  G.program = (name, frag) => {
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, frag);
    gl.compileShader(fs);
    const p = gl.createProgram();
    gl.attachShader(p, G.vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    const P = { name, p, ok: false, failed: false, u: {} };
    P.ready = () => {
      if (P.ok || P.failed) return P.ok;
      if (G.par && !gl.getProgramParameter(p, G.par.COMPLETION_STATUS_KHR)) return false;
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        P.failed = true;
        const log = gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(p);
        const lines = frag.split('\n').map((l, i) => `${i + 1}: ${l}`);
        const m = /ERROR: \d+:(\d+)/.exec(log || '');
        const at = m ? +m[1] : 0;
        console.error(`[shader ${name}]`, log, at ? '\n' + lines.slice(Math.max(0, at - 4), at + 2).join('\n') : '');
        return false;
      }
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      let unit = 0;
      for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(p, i);
        const key = info.name.replace(/\[0\]$/, '');
        const u = { loc: gl.getUniformLocation(p, info.name), type: info.type, size: info.size };
        if (info.type === gl.SAMPLER_2D || info.type === gl.SAMPLER_3D) u.unit = unit++;
        P.u[key] = u;
      }
      P.ok = true;
      return true;
    };
    return P;
  };

  function set(P, k, v) {
    const u = P.u[k];
    if (!u || v === undefined) return;
    switch (u.type) {
      case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
      case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
      case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, v); break;
      case gl.SAMPLER_2D:
        gl.activeTexture(gl.TEXTURE0 + u.unit);
        gl.bindTexture(gl.TEXTURE_2D, v.tex || v);
        gl.bindSampler(u.unit, v.sampler || null);
        gl.uniform1i(u.loc, u.unit);
        break;
      case gl.SAMPLER_3D:
        gl.activeTexture(gl.TEXTURE0 + u.unit);
        gl.bindTexture(gl.TEXTURE_3D, v.tex || v);
        gl.bindSampler(u.unit, null);
        gl.uniform1i(u.loc, u.unit);
        break;
    }
  }

  // A repeating n×n×n volume (RGBA8) painted by a shader, one slice per pass, as soon as the shader is ready.
  // The shader gets uZ: the slice's depth, 0..1, and vUv for the other two. V.ready() works like a program's.
  G.volume = (name, n, frag) => {
    const V = { tex: gl.createTexture(), ok: false, failed: false };
    gl.bindTexture(gl.TEXTURE_3D, V.tex);
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, n, n, n);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
    const P = G.program(name, frag);
    V.ready = () => {
      if (V.ok || V.failed) return V.ok;
      if (!P.ready()) { V.failed = P.failed; return false; }
      const fb = gl.createFramebuffer();
      const target = { fb, w: n, h: n };
      for (let z = 0; z < n; z++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, V.tex, 0, z);
        G.draw(P, { uZ: (z + 0.5) / n }, target);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fb);
      V.ok = true;
      return true;
    };
    return V;
  };

  // One shared noise volume for every scene that needs it (clouds, ice), made on first request.
  G.noiseVolume = () => (G._nv ||= G.volume('noise-volume', 64, G.CLOUD_NOISE));
  // A finer one for the small billows that give clouds crisp edges (128 cells a side).
  G.detailVolume = () => (G._dv ||= G.volume('detail-volume', 128, G.DETAIL_NOISE));

  // A picture from the deck's own folder, loaded in the background and handed to the card in strips,
  // a few each frame, so the show never stutters. T.ready() works like a program's.
  // srgb: colour photos (decoded to linear light when sampled); otherwise the values are used as they are.
  G.image = (url, srgb) => {
    const T = { tex: gl.createTexture(), ok: false, failed: false, strips: [], w: 0, h: 0 };
    T.ready = () => T.ok || T.failed;   // without the picture the scene still goes on
    const STRIP = 256;
    fetch(url)
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); })
      .then((b) => createImageBitmap(b, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
      .then(async (bmp) => {
        T.w = bmp.width; T.h = bmp.height;
        for (let y = 0; y < T.h; y += STRIP) T.strips.push({ y, bmp: await createImageBitmap(bmp, 0, y, T.w, Math.min(STRIP, T.h - y)) });
        bmp.close();
        G.pending.push(T);
      })
      .catch((e) => { T.failed = true; console.error('[image]', url, e); });
    T.upload = () => {
      if (!T.started) {
        T.started = true;
        gl.bindTexture(gl.TEXTURE_2D, T.tex);
        const levels = Math.floor(Math.log2(Math.max(T.w, T.h))) + 1;
        gl.texStorage2D(gl.TEXTURE_2D, levels, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, T.w, T.h);
        return false;
      }
      const s = T.strips.shift();
      gl.bindTexture(gl.TEXTURE_2D, T.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, s.y, gl.RGBA, gl.UNSIGNED_BYTE, s.bmp);
      s.bmp.close();
      if (T.strips.length) return false;
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (G.aniso) gl.texParameterf(gl.TEXTURE_2D, G.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      T.ok = true;
      return true;
    };
    return T;
  };
  G.pending = [];
  // Called once a frame: hands the next strip of a loading picture to the card.
  G.tick = () => { if (G.pending.length && G.pending[0].upload()) G.pending.shift(); };

  // Noise helpers shared by the volume painters: value noise and cells (Worley), both repeating every P.
  const NOISE_LIB = `
uniform float uZ;
vec3 hash33(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vn(vec3 p, float P){
  vec3 i = floor(p), f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
  float a = hash13(mod(i, P)), b = hash13(mod(i + vec3(1, 0, 0), P)), c = hash13(mod(i + vec3(0, 1, 0), P)), d = hash13(mod(i + vec3(1, 1, 0), P));
  float e = hash13(mod(i + vec3(0, 0, 1), P)), f1 = hash13(mod(i + vec3(1, 0, 1), P)), g = hash13(mod(i + vec3(0, 1, 1), P)), h = hash13(mod(i + vec3(1, 1, 1), P));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, f1, u.x), mix(g, h, u.x), u.y), u.z);
}
float wor(vec3 p, float P){
  vec3 i = floor(p), f = fract(p);
  float d = 1.0;
  for(int z = -1; z <= 1; z++) for(int y = -1; y <= 1; y++) for(int x = -1; x <= 1; x++){
    vec3 o = vec3(x, y, z);
    vec3 r = o + hash33(mod(i + o, P)) - f;
    d = min(d, dot(r, r));
  }
  return sqrt(d);
}
`;
  // The shared cloud noise: r value-noise fbm, g billowy cells (inverted Worley fbm), b finer cells, a both mixed.
  // Every pattern repeats over the cube, so the volume tiles without seams.
  G.CLOUD_NOISE = G.COMMON + NOISE_LIB + `
void main(){
  vec3 p = vec3(vUv, uZ);
  float v = vn(p * 4.0, 4.0) * 0.5 + vn(p * 8.0, 8.0) * 0.25 + vn(p * 16.0, 16.0) * 0.125 + vn(p * 32.0, 32.0) * 0.0625;
  v /= 0.9375;
  float w1 = 1.0 - (wor(p * 4.0, 4.0) * 0.625 + wor(p * 8.0, 8.0) * 0.25 + wor(p * 16.0, 16.0) * 0.125);
  float w2 = 1.0 - (wor(p * 8.0, 8.0) * 0.625 + wor(p * 16.0, 16.0) * 0.25 + wor(p * 32.0, 32.0) * 0.125);
  float pw = clamp(w1 + (v - 0.5) * 0.9, 0.0, 1.0);   // soft lumps made of round billows
  fragColor = vec4(v, w1, w2, pw);
}`;
  // The fine detail: r round domes on domes (cells 4, 8, 16), g smaller ones (8, 16, 32), b value fbm (8 … 64).
  // Domes (not cones) make the cauliflower heads of real cumulus.
  G.DETAIL_NOISE = G.COMMON + NOISE_LIB + `
float dome(float f){ return max(1.0 - f * f * 1.8, 0.0); }
void main(){
  vec3 p = vec3(vUv, uZ);
  float c8 = dome(wor(p * 8.0, 8.0)), c16 = dome(wor(p * 16.0, 16.0));
  float b1 = dome(wor(p * 4.0, 4.0)) * 0.6 + c8 * 0.27 + c16 * 0.13;
  float b2 = c8 * 0.6 + c16 * 0.27 + dome(wor(p * 32.0, 32.0)) * 0.13;
  float v = (vn(p * 8.0, 8.0) * 0.5 + vn(p * 16.0, 16.0) * 0.25 + vn(p * 32.0, 32.0) * 0.125 + vn(p * 64.0, 64.0) * 0.0625) / 0.9375;
  fragColor = vec4(b1, b2, v, 1.0);
}`;

  G.target = (w, h) => {
    const t = { tex: gl.createTexture(), fb: gl.createFramebuffer(), w: 0, h: 0 };
    G.size(t, w, h);
    return t;
  };

  G.size = (t, w, h) => {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    if (t.w === w && t.h === h) return;
    t.w = w; t.h = h;
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    if (G.float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
  };

  // One full-screen pass into a target (or the canvas when target is null).
  G.draw = (P, uniforms, target) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
    const w = target ? target.w : gl.drawingBufferWidth;
    const h = target ? target.h : gl.drawingBufferHeight;
    gl.viewport(0, 0, w, h);
    gl.useProgram(P.p);
    set(P, 'uRes', [w, h]);
    set(P, 'uEnc', G.enc);
    for (const k in uniforms) set(P, k, uniforms[k]);
    gl.bindVertexArray(G.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
})();
