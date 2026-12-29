/* L'entrée à l'épée : une épée 3D suit le visiteur, tranche un colosse et l'écran, et les deux moitiés tombent sur la vraie page.
   WebGL 2 écrit à la main, sans bibliothèque, ni modèle, ni image : tout est sculpté et peint ici, au chargement.
   Chaîne de rendu : décor + colosse (HDR) → rayons du soleil → écran coupé + épée (HDR) → halo → étalonnage.
   Chargé seulement quand l'entrée doit jouer (voir intro() dans build.mjs). */
(() => {
  const root = document.documentElement, X = window.EPEE || {};
  if (X.late) return;
  X.on = true;
  let over = false;
  const box = document.createElement("div"), cv = document.createElement("canvas");
  const quit = () => { if (over) return; over = true; root.classList.remove("epee", "epee-open"); try { box.hidePopover(); } catch (_) {} box.remove(); removeEventListener("resize", size); removeEventListener("keydown", key); const l = gl && gl.getExtension("WEBGL_lose_context"); if (l) l.loseContext(); };
  const gl = cv.getContext("webgl2", { alpha: true, antialias: false, depth: false, premultipliedAlpha: true, powerPreference: "high-performance", preserveDrawingBuffer: !!X.test });
  if (!gl) { root.classList.remove("epee"); return; }
  const HDR = !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float");
  const PAR = gl.getExtension("KHR_parallel_shader_compile");

  /* ================= outils ================= */
  const { sin, cos, abs, min, max, sqrt, PI, exp, hypot, round, random } = Math;
  const clamp = (x, a = 0, b = 1) => min(b, max(a, x)), mix = (a, b, t) => a + (b - a) * t;
  const ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => mul(a, 1 / (hypot(a[0], a[1], a[2]) || 1)), lerp3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  let seed = 11; const R = (a = 1, b = 0) => { seed = (seed * 16807) % 2147483647; return b + (seed / 2147483647) * (a - b); }; // hasard reproductible pour les modèles
  const rnd = (a = 1, b = 0) => b + random() * (a - b);
  const progs = [], SAFE = "#version 300 es\nprecision highp float;\nfloat P(float a,float b){ return pow(max(a,0.),b); } vec3 P(vec3 a,vec3 b){ return pow(max(a,vec3(0.)),b); }\n"; // pow() d'un nombre négatif = pixels morts sur certaines cartes
  const prog = (vs, fs) => {
    const p = gl.createProgram(), sh = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([t, s]) => { const h = gl.createShader(t); gl.shaderSource(h, SAFE + s.replace(/\bpow\(/g, "P(")); gl.compileShader(h); gl.attachShader(p, h); return h; });
    gl.linkProgram(p); const o = { p, u: {}, sh }; progs.push(o); return o;
  };
  const link = () => { for (const o of progs) { if (!gl.getProgramParameter(o.p, gl.LINK_STATUS)) throw new Error(o.sh.map((h) => gl.getShaderInfoLog(h)).join("\n") + gl.getProgramInfoLog(o.p));
    for (let i = 0; i < gl.getProgramParameter(o.p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(o.p, i).name; o.u[n] = gl.getUniformLocation(o.p, n); } } };
  const mesh = (sizes, data, usage = gl.STATIC_DRAW) => {
    const vao = gl.createVertexArray(), b = gl.createBuffer(), stride = sizes.reduce((a, c) => a + c) * 4;
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    let o = 0; sizes.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride, o); o += n * 4; });
    return { vao, b, n: data.length / (stride / 4) };
  };
  const fillBuf = (m, v) => { gl.bindVertexArray(m.vao); gl.bindBuffer(gl.ARRAY_BUFFER, m.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, v); };
  const params = (wrap, mip) => { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE); };
  const texture = (src, wrap) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D); params(wrap, true); return t; };
  // cible de rendu : simple, ou lissée (MSAA + profondeur) puis résolue
  const target = (w, h, { hdr = HDR, ms = 0, wrap = false, mip = false } = {}) => {
    const o = { w, h, fb: gl.createFramebuffer(), t: gl.createTexture() }, F = hdr ? gl.RGBA16F : gl.RGBA8;
    gl.bindTexture(gl.TEXTURE_2D, o.t); gl.texImage2D(gl.TEXTURE_2D, 0, F, w, h, 0, gl.RGBA, hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null); params(wrap, mip);
    gl.bindFramebuffer(gl.FRAMEBUFFER, o.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, o.t, 0);
    if (ms) { o.mf = gl.createFramebuffer(); o.c = gl.createRenderbuffer(); o.d = gl.createRenderbuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, o.mf);
      const n = min(ms, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, F, gl.SAMPLES) || [0]).slice(0, 1)) || 0;
      gl.bindRenderbuffer(gl.RENDERBUFFER, o.c); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, F, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, o.c);
      gl.bindRenderbuffer(gl.RENDERBUFFER, o.d); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, o.d); }
    return o;
  };
  const free = (o) => { if (!o) return; gl.deleteFramebuffer(o.fb); gl.deleteTexture(o.t); if (o.mf) { gl.deleteFramebuffer(o.mf); gl.deleteRenderbuffer(o.c); gl.deleteRenderbuffer(o.d); } };
  const into = (o) => { gl.bindFramebuffer(gl.FRAMEBUFFER, o ? o.mf || o.fb : null); gl.viewport(0, 0, o ? o.w : cv.width, o ? o.h : cv.height); };
  const resolve = (o) => { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, o.mf); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, o.fb); gl.blitFramebuffer(0, 0, o.w, o.h, 0, 0, o.w, o.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, o.mf); gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]); };
  const bind = (unit, t, loc) => { if (loc === undefined) return; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, unit); };
  const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });

  /* ================= sculpture ================= */
  // Sommet : position 3, normale 3, coordonnées de surface 2, matière 1, groupe 1 (0 = corps, 1 = tête)
  const Sculpt = () => {
    const v = [], V = (p, n, u, m, g) => v.push(p[0], p[1], p[2], n[0], n[1], n[2], u[0], u[1], m, g);
    const grid = (P, U, m, g, closeV, flip) => { // P[i][j] ; normales lissées par différences
      const a = P.length, b = P[0].length, N = P.map((r, i) => r.map((_, j) => { const t = add(P[min(i + 1, a - 1)][j], P[max(i - 1, 0)][j], -1), s = add(r[closeV ? (j + 1) % (b - 1) : min(j + 1, b - 1)], r[closeV ? (j - 1 + b - 1) % (b - 1) : max(j - 1, 0)], -1), n = norm(cross(s, t)); return flip ? mul(n, -1) : n; }));
      for (let i = 0; i < a - 1; i++) for (let j = 0; j < b - 1; j++) for (const [x, y] of [[i, j], [i, j + 1], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i + 1, j]]) V(P[x][y], N[x][y], U[x][y], m, g);
    };
    // section elliptique le long d'un axe : [centre, a, b], axe a, axe b
    const loft = (secs, ax, bx, m, { seg = 32, g = 0, lobe = null, flip = false } = {}) => {
      const P = [], U = []; let L = 0; secs.forEach(([c, a, b = a], i) => { if (i) L += hypot(...add(c, secs[i - 1][0], -1)); const r = [], u = []; for (let j = 0; j <= seg; j++) { const t = j / seg * 2 * PI, k = lobe ? lobe(t, i / (secs.length - 1)) : 1; r.push(add(add(c, ax, cos(t) * a * k), bx, sin(t) * b * k)); u.push([j / seg, L]); } P.push(r); U.push(u); });
      grid(P, U, m, g, true, flip);
    };
    const lathe = (l, m, o) => loft(l.map(([y, a, b = a]) => [[0, y, 0], a, b]), [1, 0, 0], [0, 0, 1], m, o);
    const tube = (pts, rad, m, { seg = 14, g = 0, flat = 1, up = [0, 0, 1], rib = 0 } = {}) => {
      const P = [], U = []; let L = 0; pts.forEach((c, i) => { const t = norm(add(pts[min(i + 1, pts.length - 1)], pts[max(i - 1, 0)], -1)), a = norm(cross(t, up)), b = cross(a, t), q = i / (pts.length - 1), r0 = typeof rad === "function" ? rad(q) : rad; if (i) L += hypot(...add(c, pts[i - 1], -1)); const r = [], u = []; for (let j = 0; j <= seg; j++) { const k = j / seg * 2 * PI, R = r0 * (1 + rib * sin(L * 34)); r.push(add(add(c, a, cos(k) * R), b, sin(k) * R * flat)); u.push([j / seg, L]); } P.push(r); U.push(u); });
      grid(P, U, m, g, true, false);
    };
    const sheet = (f, nu, nv, m, g = 0, flip) => { const P = [], U = []; for (let i = 0; i <= nu; i++) { const r = [], u = []; for (let j = 0; j <= nv; j++) { const a = f(i / nu, j / nv); r.push(a); u.push([j / nv, i / nu]); } P.push(r); U.push(u); } grid(P, U, m, g, false, flip); };
    const cone = (p, d, len, r, m, g = 0, bend = [0, 0, 0]) => tube(Array.from({ length: 9 }, (_, i) => { const q = i / 8; return add(add(p, d, len * q), bend, len * q * q); }), (q) => r * (1 - q) ** .85 + .001, m, { seg: 10, g, up: abs(d[2]) > .9 ? [1, 0, 0] : [0, 0, 1] });
    return { v, V, grid, loft, lathe, tube, sheet, cone, done: () => mesh([3, 3, 2, 1, 1], new Float32Array(v)) };
  };
  const curve = (P, n) => Array.from({ length: n + 1 }, (_, k) => { const x = k / n * (P.length - 1), i = min(P.length - 2, x | 0), t = x - i, a = P[max(0, i - 1)], b = P[i], c = P[i + 1], d = P[min(P.length - 1, i + 2)]; return [0, 1, 2].map((q) => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3)); });

  /* ---------- l'épée : une jian aux sept étoiles ---------- */
  const LEN = 3.32, BW = (t) => mix(.152, .112, t) * (1 + .1 * ss(.12, 0, t)), RING = [0, -1.5, 0];
  const sword = (() => {
    const S = Sculpt(), v = S.V;
    // lame : arête centrale creusée d'une gorge, plats creux, biseaux vifs
    const prof = [[-1, 0], [-.66, .66], [-.3, 1], [-.19, .56], [.19, .56], [.3, 1], [.66, .66], [1, 0]];
    const ring = (y) => { const t = y / LEN, tip = clamp((1 - t) / .135), k = tip < 1 ? sqrt(1 - (1 - tip) ** 2.1) : 1, h = mix(.047, .02, t) * k ** .8, g = ss(.76, .66, t); return prof.map(([x, z], i) => [x * BW(t) * k, y, z * h * (i === 3 || i === 4 ? mix(1.78, 1, g) : 1)]); };
    const N = 72, f = (k) => LEN * (k < 48 ? .84 * k / 48 : .84 + .16 * (1 - (1 - (k - 48) / 24) ** 1.6));
    for (const s of [1, -1]) for (let i = 0; i < N; i++) { const a = ring(f(i)), b = ring(f(i + 1)); for (let j = 0; j < 7; j++) { const q = [a[j], a[j + 1], b[j + 1], b[j]].map(([x, y, z]) => [x, y, z * s]); let n = norm(cross(add(q[1], q[0], -1), add(q[2], q[1], -1))); if (isNaN(n[0]) || !n[0] && !n[1] && !n[2]) n = [0, 0, s]; if (n[2] * s < 0) n = mul(n, -1);
      const uv = [[0, a[j][1]], [1, a[j][1]], [1, b[j][1]], [0, b[j][1]]], m = j === 3 ? 1 : 0; for (const c of [0, 1, 2, 0, 2, 3]) v(q[c], n, [uv[c][0] + j, uv[c][1]], m, 0); } }
    // tunkou (manchon de lame), garde en ailes à volutes, viroles
    S.lathe([[.1, .19, .1], [.3, .178, .088], [.34, .186, .094], [.37, .178, .086], [.43, .166, .07], [.44, .15, .045], [.441, .001]], 2, { seg: 40, lobe: (t) => (abs(cos(t)) ** 1.1 + abs(sin(t)) ** 1.1) ** (-1 / 1.7) });
    const wing = []; for (let i = 0; i <= 72; i++) { const x = i / 36 - 1, a = abs(x), e = sqrt(max(0, 1 - max(0, (a - .9) / .1) ** 2)); wing.push([[x * .5, .03 + .2 * a ** 2.3, 0], (.045 + .1 * ss(.42, 0, a) + .022 * ss(.5, .85, a)) * e + .001, (.062 + .075 * ss(.5, 0, a)) * e + .001]); }
    S.loft(wing, [0, 1, 0], [0, 0, 1], 2, { seg: 28 });
    for (const s of [1, -1]) { S.tube(Array.from({ length: 44 }, (_, i) => { const q = i / 43, r = mix(.105, .018, q), t = -1.2 + q * 8.6; return [s * (.47 + cos(t) * r - .045), .3 + sin(t) * r, 0]; }), (q) => mix(.038, .016, q), 2, { seg: 12, flat: 1.5 }); S.lathe([[0, .001]], 2, { seg: 3 }); }
    S.lathe([[-.05, .06, .05], [-.06, .115, .098], [-.09, .125, .106], [-.12, .115, .098], [-.13, .1, .086], [-.15, .108, .092], [-.17, .1, .085], [-.18, .08, .07]], 2, { seg: 36 });
    // poignée cordée : le tressage est aussi dans la silhouette
    const grip = []; for (let i = 0; i <= 90; i++) { const q = i / 90, y = mix(-.17, -1.06, q); grip.push([[0, y, 0], .083 + .013 * sin(q * PI) - .012 * q, .07 + .012 * sin(q * PI) - .01 * q]); }
    S.loft(grip, [1, 0, 0], [0, 0, 1], 3, { seg: 48, lobe: (t, q) => 1 + .035 * max(sin(q * 40 * PI / 2 + t * 2), sin(q * 40 * PI / 2 - t * 2)) });
    // pommeau en nuage, anneau, perle de jade
    const lob = (t) => 1 + .07 * cos(4 * t) ** 2; S.lathe([[-1.05, .07, .06], [-1.06, .1, .086], [-1.09, .108, .092], [-1.11, .092, .078], [-1.13, .1, .08], [-1.17, .15, .105], [-1.23, .178, .118], [-1.29, .165, .11], [-1.34, .12, .085], [-1.365, .06, .05], [-1.38, .028], [-1.385, .001]], 2, { seg: 48, lobe: lob });
    S.tube(Array.from({ length: 33 }, (_, i) => { const t = i / 32 * 2 * PI; return [cos(t) * .062, -1.43 + sin(t) * .062, 0]; }), .017, 2, { seg: 10 });
    return S.done();
  })();
  const bead = (() => { const S = Sculpt(); S.lathe([[.1, .001], [.095, .03], [.06, .068], [0, .085], [-.06, .068], [-.095, .03], [-.1, .001]], 4, { seg: 26 }); return S.done(); })();

  /* ---------- le colosse ---------- */
  const HP = [0, .95, 0]; // pivot du cou
  const [giant, fur] = (() => {
    const S = Sculpt(), H = { g: 1 };
    // bombe du casque à douze côtes, bandeau, cimier
    const dome = []; for (let i = 0; i <= 26; i++) { const a = i / 26 * 1.45; dome.push([1.72 + .72 * sin(a), .66 * cos(a), .72 * cos(a)]); }
    S.lathe(dome, 0, { seg: 96, g: 1, lobe: (t) => 1 + .028 * abs(cos(t * 6)) ** 14 });
    S.lathe([[1.62, .69, .75], [1.63, .725, .79], [1.7, .735, .8], [1.77, .725, .785], [1.78, .68, .74]], 4, { seg: 64, g: 1 });
    S.lathe([[2.38, .13], [2.42, .15], [2.46, .1], [2.5, .075], [2.55, .1], [2.6, .06], [2.8, .034], [3.12, .004]], 4, { seg: 20, g: 1 });
    // frontal : plaque en lame, avec crête
    S.sheet((u, w) => { const x = (w - .5) * 2, y = 1.6 + u * .74, k = 1 - abs(x) ** 1.6 * (.35 + .65 * u); return [x * .34 * (1 - u) ** .8, y + .1 * abs(x), .86 - .16 * u * u + .05 * (1 - abs(x)) ** 2 + .02 * k]; }, 16, 20, 4, 1, true);
    // cornes
    for (const s of [1, -1]) {
      S.tube(curve([[s * .5, 1.86, .3], [s * .92, 1.86, .34], [s * 1.34, 2.12, .3], [s * 1.52, 2.62, .18], [s * 1.4, 3.12, .06], [s * 1.12, 3.46, .02]], 60), (q) => .2 * (1 - q) ** .72 + .006, 2, { seg: 18, g: 1, rib: .035 });
      S.tube(curve([[s * .5, 1.86, .3], [s * .62, 1.86, .31], [s * .72, 1.862, .32]], 8), (q) => .235 - .02 * abs(q - .5), 4, { seg: 18, g: 1 });
    }
    // couvre-nuque : cinq lames évasées, ouvertes devant
    for (let k = 0; k < 5; k++) S.sheet((u, w) => { const a = mix(.62, 2 * PI - .62, w) + PI / 2 * 0, r0 = .74 + k * .13, r = r0 + u * .24 + .05 * ss(.75, 1, u), fl = 1 + .16 * k * exp(-(((a - .62) / .5) ** 2)) + .16 * k * exp(-(((2 * PI - .62 - a) / .5) ** 2)); return [sin(a) * r * fl, 1.62 - k * .2 - u * .27 + .05 * (fl - 1) * 4, cos(a) * r * .95]; }, 5, 80, 1, 1);
    // masque : sourcils froncés, nez, pommettes, gueule ouverte
    const G = (x, y, a, b) => exp(-(x * x) / (a * a) - (y * y) / (b * b));
    S.sheet((u, w) => { const x0 = (w - .5) * 1.1, y = .62 - u * 1.42, x = x0 * (1 - .34 * ss(-.05, -.8, y)), a = abs(x), e = max(0, 1 - (x0 / .57) ** 2 - ((y + .04) / .88) ** 2), br = y - (.17 + .5 * a);
      let z = .66 * sqrt(e); z += .19 * exp(-((br / .06) ** 2)) * ss(.52, .1, a); z += .05 * exp(-(((br - .13) / .05) ** 2)) * ss(.5, .1, a); z += .17 * G(x, y + .06, .075, .2) + .07 * G(a - .07, y + .19, .05, .05); z -= .15 * G(a - .215, y - .1, .105, .06); z += .15 * G(a - .33, y + .12, .1, .1); z -= .07 * exp(-(((a - .2 - (-.2 - y) * .5) / .035) ** 2)) * ss(-.05, -.2, y) * ss(-.62, -.4, y); z += .05 * G(a - .19, y + .33 - a * .4, .16, .035);
      z -= .3 * G(x, y + .42 + 1.5 * x * x, .22, .07); z += .1 * G(x, y + .66, .17, .09); return [x, 1.32 + y * .82, .1 + z]; }, 90, 80, 6, 1, true);
    for (const s of [1, -1]) { S.cone([s * .13, .885, .68], [0, -1, .1], .2, .035, 5, 1, [0, 0, .1]); S.cone([s * .19, .9, .62], [s * .05, 1, .1], .24, .042, 5, 1, [s * .12, 0, .05]); S.cone([s * .05, .9, .7], [0, -1, .05], .09, .025, 5, 1); }
    // cuirasse d'écailles, plaque de poitrine, ceinture
    S.sheet((u, w) => { const a = (w - .5) * 2.7, y = .95 - u * 3.6, r = mix(1.12, 1.02, ss(0, .7, u)) + .22 * exp(-(((u - .22) / .16) ** 2)); return [sin(a) * r * 1.42, y, cos(a) * r * .92 - .25]; }, 40, 60, 1, 0, true);
    S.lathe([[1.75, .46, .42], [1.2, .5, .46], [.8, .8, .62], [.4, 1.2, .8]], 3, { seg: 40 });
    // épaulières : sept lames qui se chevauchent, pointes, gueule de bête
    for (const s of [1, -1]) {
      for (let k = 0; k < 7; k++) S.sheet((u, w) => { const a = (w - .5) * 2.5, q = k / 6, r = .78 + .1 * sin(q * PI), cx = 1.42 + q * .86 + u * .24, cy = .66 - q * .2 - q * q * .86 - u * .2, lip = .05 * ss(.75, 1, u); return [s * (cx + cos(a) * .24 * (1 - q * .5)), cy + cos(a) * (r * .62 + lip) - .1, sin(a) * (r + lip) - .1]; }, 5, 34, k % 2 ? 1 : 0, 0, s > 0);
      for (const [x, y, l, d, z] of [[1.42, 1.02, .8, [.16, 1, 0], .1], [1.86, .96, .78, [.44, 1, 0], .15], [2.28, .68, .7, [.8, .72, 0], .1], [1.62, .9, .5, [.3, .8, .5], .5], [2.06, .74, .5, [.66, .66, .5], .5]]) S.cone([s * x, y - .06, z], norm([s * d[0], d[1], d[2]]), l, .1, 0, 0, [s * -.12, .12, 0]);
      // bras, gantelet
      S.tube(curve([[s * 2.0, .2, 0], [s * 2.42, -.7, .1], [s * 2.5, -1.7, .5], [s * 2.2, -2.5, 1]], 26), (q) => .46 - .1 * q + .05 * sin(q * 30) ** 2, 1, { seg: 22 });
      // manteau : plis profonds
      S.sheet((u, w) => { const q = u, y = .5 - q * 4.4, fold = sin(w * 26 + q * 3) * .09 * (.3 + q) + sin(w * 11 + 2) * .1; return [s * (1.5 + w * (1.1 + q * 1.15) + fold * .5 + .1 * sin(q * 5)), y - .3 * w, -.55 - .4 * w + fold + .35 * sin(w * PI)]; }, 34, 60, 3, 0, s > 0);
    }
    // hallebarde : hampe, viroles, lame courbe
    const hx = 3.02, hz = .75; S.tube([[hx, -3, hz], [hx + .1, 0, hz], [hx + .2, 2.7, hz]], .055, 0, { seg: 12 });
    for (const y of [1.9, 2.12, 2.56]) S.tube([[hx + .165, y, hz], [hx + .172, y + .09, hz]], .105, 4, { seg: 16 });
    S.sheet((u, w) => { const q = u, side = w * 2 - 1, back = .02 - .16 * q + .36 * q * q, belly = .52 * sin(min(1, q * 1.12 + .08) * PI) ** .8 * (1 - .15 * q) + back + .02 * (1 - q), x = w < .5 ? mix(back, belly, w * 2) : mix(belly, back, w * 2 - 1); return [hx + .2 + x - .07, 2.62 + q * 1.5, hz + .05 * sin(w * 2 * PI) * (1 - q * .8)]; }, 40, 24, 7, 0);
    // col de fourrure
    const F = [], fv = (p, n, t, s, w) => F.push(p[0], p[1], p[2], n[0], n[1], n[2], t, s, w);
    for (let i = 0; i < 4200; i++) { const a = R(PI * 1.12, -PI * .12), front = R() < .5 ? 1 : -1, rr = R(1, .62), x = cos(a) * 1.72 * rr, z = (front > 0 ? .42 : -.5) * sqrt(max(0, 1 - (x / 1.9) ** 2)) + R(.16, -.16), y = .78 - .3 * (x / 1.6) ** 2 - (front > 0 ? .2 * (1 - abs(x) / 1.7) : 0) + R(.1, -.1), d = norm([x * .55 + R(.45, -.45), R(.55, -.65), z * .9 + R(.5, -.2)]), l = R(.62, .28), w = R(.03, .013), sd = norm(cross(d, [R(.4, -.4), .2, 1])), s = R(6.28), dr = [R(.1, -.1), -R(.34, .12), 0];
      strand([x, y, z], d, sd, dr, l, w, s); }
    // barbe et moustaches : elles suivent la tête
    for (let i = 0; i < 1500; i++) { const a = R(1, -1), k = R(), x = sin(a * 1.45) * (.5 - .1 * k), y = 1.32 - .3 - .36 * cos(a * 1.5) + .1 * k, z = .2 + .42 * cos(a * 1.3) - .12 * k, d = norm([x * .75 + R(.2, -.2), -1 + abs(a) * .35 + R(.2, -.2), .3 * cos(a) + R(.25, -.1)]); strand([x, y + .02, z], d, norm(cross(d, [R(.4, -.4), .1, 1])), [x * .12 + R(.08, -.08), -R(.12), 0], R(.62, .26) * (1 - .3 * abs(a)), R(.017, .007), 20 + R(6.28)); }
    for (const s of [1, -1]) for (let i = 0; i < 90; i++) { const d = norm([s * R(1, .7), R(.2, -.25), .5]); strand([s * R(.13, .05), 1.06 + R(.02, -.02), .76], d, norm(cross(d, [0, 0, 1])), [s * .1, -R(.5, .3), -.15], R(.62, .3), R(.012, .006), 20 + R(6.28)); }
    function strand(o, d, sd, dr, l, w, s) { const at = (q) => add(add(o, d, l * q), dr, q * q); for (let k = 0; k < 3; k++) { const q0 = k / 3, q1 = (k + 1) / 3, A = at(q0), B = at(q1), w0 = w * (1 - q0 * q0), w1 = w * (1 - q1 * q1), n = norm(add(d, [0, 0, .7])); const c = [add(A, sd, -w0), add(A, sd, w0), add(B, sd, w1), add(B, sd, -w1)]; for (const j of k < 2 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) fv(c[j], n, j < 2 ? q0 : q1, s, l); } }
    for (let i = 1; i < S.v.length; i += 10) if (!S.v[i + 8]) S.v[i] -= .34; for (let i = 1; i < F.length; i += 9) if (F[i + 6] < 10) F[i] -= .16; // le corps se tasse, le masque se dégage
    return [S.done(), mesh([3, 3, 3], new Float32Array(F))];
  })();

  /* ---------- textures peintes au chargement ---------- */
  const rawNoise = (() => { const c = canvas(256, 256), g = c.getContext("2d"), d = g.createImageData(256, 256); let s = 7; for (let i = 0; i < d.data.length; i++) { s = (s * 16807) % 2147483647; d.data[i] = i % 4 === 3 ? 255 : s & 255; } g.putImageData(d, 0, 0); return texture(c, true); })();
  // relief ciselé de la garde et du pommeau : nuages et masque de bête
  const relief = (() => {
    const c = canvas(1024, 512), g = c.getContext("2d"); g.fillStyle = "#777"; g.fillRect(0, 0, 1024, 512); g.lineCap = "round";
    const spiral = (x, y, r, dir, a0, turns = 1.6) => { g.beginPath(); for (let i = 0; i <= 60; i++) { const q = i / 60, t = a0 + dir * q * turns * 2 * PI, k = r * (1 - q * .86); g.lineTo(x + cos(t) * k, y + sin(t) * k); } g.stroke(); };
    for (const [w, col, bl] of [[26, "#333", 5], [15, "#aaa", 3], [7, "#fff", 1.5]]) { g.lineWidth = w; g.strokeStyle = col; g.filter = `blur(${bl}px)`; g.save(); g.translate(512, 0);
      for (const s of [1, -1]) { spiral(s * 250, 250, 60, s, 0); spiral(s * 170, 300, 44, -s, 1); spiral(s * 335, 190, 50, s, 2); spiral(s * 420, 110, 46, -s, .5); spiral(s * 200, 200, 34, s, 3); spiral(s * 60, 380, 52, -s, 0); spiral(s * 120, 430, 40, s, 2);
        g.beginPath(); g.moveTo(s * 20, 200); g.quadraticCurveTo(s * 70, 150, s * 128, 190); g.stroke(); g.beginPath(); g.arc(s * 58, 232, 20, 0, 7); g.stroke(); g.beginPath(); g.moveTo(s * 10, 300); g.quadraticCurveTo(s * 60, 330, s * 104, 282); g.stroke(); }
      g.beginPath(); g.moveTo(0, 190); g.lineTo(0, 280); g.stroke(); g.restore(); }
    g.filter = "none"; return texture(c, false);
  })();
  let titleTex = null;
  const title = (w, h) => {
    const c = canvas(w, h), g = c.getContext("2d"), tall = h > w * 1.05, lines = tall ? ["Phantom", "Blade Zero"] : ["Phantom Blade Zero"], fam = `"Marcellus SC", "Trajan Pro", Georgia, serif`;
    g.textAlign = "center"; g.fillStyle = "#fff"; let s = 100; const set = () => { g.font = `${s}px ${fam}`; if ("letterSpacing" in g) g.letterSpacing = `${s * (tall ? .02 : .06)}px`; };
    set(); s *= w * (tall ? .84 : .82) / max(...lines.map((l) => g.measureText(l).width)); s = min(s, h * .24); set();
    const base = h * (tall ? .85 : .915); lines.forEach((l, i) => g.fillText(l, w / 2, base - (lines.length - 1 - i) * s * .96));
    if (titleTex) gl.deleteTexture(titleTex); titleTex = texture(c, false);
  };

  /* ================= shaders ================= */
  const FULL = `layout(location=0) in vec2 a; out vec2 v; void main(){ v=a*.5+.5; gl_Position=vec4(a,0.,1.); }`;
  const RAW = `uniform sampler2D uN; float n1(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return textureLod(uN,(i+f+.5)/256.,0.).r; }
    float fbm(vec2 p){ float a=0.,w=.5; for(int i=0;i<5;i++){ a+=w*n1(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; w*=.5; } return a; }`;
  const bakeSmoke = prog(FULL, `in vec2 v; out vec4 o; uniform sampler2D uN;
    float n(vec2 p,float m){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec4 t=vec4(0.); vec2 e=vec2(1.,0.); float a=texelFetch(uN,ivec2(mod(i,m)),0).r,b=texelFetch(uN,ivec2(mod(i+e.xy,m)),0).r,c=texelFetch(uN,ivec2(mod(i+e.yx,m)),0).r,d=texelFetch(uN,ivec2(mod(i+e.xx,m)),0).r; return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
    float f(vec2 p,float m,float s){ float a=0.,w=.5; for(int i=0;i<7;i++){ a+=w*n(p*m+s*float(i+1),m); m*=2.; w*=.52; } return a; }
    void main(){ float a=f(v,4.,3.), b=f(v,4.,9.); vec2 w=vec2(a,b)-.5; float c=f(v+w*.32,3.,5.), d=f(v+w.yx*.5,8.,13.); o=vec4(c,d,1.-abs(2.*f(v+w*.2,5.,21.)-1.),a); }`);
  const bakeSun = prog(FULL, `in vec2 v; out vec4 o; ${RAW}
    void main(){ vec2 p=(v*2.-1.)*1.3; float r=length(p); vec2 d=p/max(r,.001);
      float rough=(fbm(p*5.+3.)-.5)*.08+(fbm(p*19.)-.5)*.05+(fbm(d*3.+r*2.)-.5)*.06;
      float ring=fbm(vec2(r*34.,0.)+d*2.2), dry=fbm(vec2(r*90.,3.)+d*5.), wash=fbm(p*3.+fbm(p*2.)*3.), spk=smoothstep(.62,.7,fbm(p*26.));
      float b=.34*ring+.24*dry+.62*wash; b=smoothstep(.3,.9,b)-spk*.12;
      o=vec4(clamp(b,0.,1.),clamp(.5+(1.-r+rough)*1.6,0.,1.),fbm(p*4.+20.),fbm(p*11.+40.)); }`);
  const bakeLand = prog(FULL, `in vec2 v; out vec4 o; ${RAW}
    float ridge(float x,float s,float h){ float a=0.,w=.5,f=1.6; for(int i=0;i<6;i++){ a+=w*(1.-abs(2.*n1(vec2(x*f+s,s))-1.)); f*=2.1; w*=.36; } return a*h*1.05; }
    void main(){ float x=v.x*7.; vec4 c; for(int i=0;i<4;i++){ float k=float(i), h=ridge(x*(.75+k*.3),k*17.3+4.,.62-.1*k)*(.55+.6*abs(v.x*2.-1.))-.02-.05*k; c[i]=smoothstep(.0035,-.0035,v.y-h)*(.55+.45*smoothstep(h-.34,h,v.y+.12*fbm(vec2(x*5.,v.y*9.)+k*9.))); } o=c; }`);
  // ciel : tout vient des textures précalculées, donc presque gratuit
  const sky = prog(FULL, `in vec2 v; out vec4 o; uniform sampler2D uS,uSun,uL; uniform float uA,uTime,uK,uFlash; uniform vec2 uM; uniform vec3 uO;
    void main(){ vec2 p=(v*2.-1.)*vec2(uA,1.); vec2 w=texture(uS,p*.11+uTime*vec2(.006,.003)).ra-.5;
      float f1=texture(uS,p*.17+w*.12+uTime*vec2(-.009,.002)).r, f2=texture(uS,p*.33+w*.2+uTime*vec2(.013,-.004)).g;
      vec2 c=p-uO.xy-uM*.02; float R=uO.z, r=length(c)/R; vec3 col=mix(vec3(.0035,.004,.006),vec3(.022,.019,.024),smoothstep(.25,.75,f1*.6+f2*.4));
      float heat=exp(-max(r-1.,0.)*1.9); col+=vec3(.2,.012,.01)*heat*heat*(.25+1.*f1)*uK; col+=vec3(.035,.003,.004)*exp(-r*.8)*uK;
      vec4 s=texture(uSun,c/R/2.6+.5); float inside=step(max(abs(c.x),abs(c.y)),R*1.28), sd=(s.g-.5)/1.6, burn=uK*1.7-r*.85-(s.b-.5)*1.1;
      float disc=smoothstep(-.006,.012,sd+(f2-.5)*.012)*inside*smoothstep(0.,.04,burn);
      vec3 hot=mix(vec3(.16,.004,.006),vec3(1.25,.06,.022),s.r*s.r*1.25); hot=mix(hot,vec3(1.7,.19,.05),smoothstep(.07,.0,sd)*.6); hot*=.34+.68*smoothstep(1.15,.05,length(c/R-vec2(0.,.3))); hot*=.82+.36*f2;
      col=mix(col,hot,disc); col+=vec3(6.,1.7,.4)*smoothstep(.1,0.,abs(burn-.02))*inside*step(r,1.03)*(1.-smoothstep(.75,.95,uK));
      vec2 lp=vec2(p.x/3.9+.5,(p.y+1.02)*.5); vec4 l=vec4(texture(uL,lp-uM*vec2(.004,.002)).r,texture(uL,lp-uM*vec2(.008,.003)+vec2(.31,0.)).g,texture(uL,lp-uM*vec2(.013,.004)+vec2(.57,-.02)).b,0.);
      float gl=exp(-abs(p.x)*1.05)*uK; vec3 mist=vec3(.012,.008,.011)+vec3(.24,.017,.012)*gl*.5;
      col=mix(col,mix(vec3(.016,.012,.016),mist,.72)*(.6+.7*l.r),step(.02,l.r)*smoothstep(0.,.3,l.r)*.86); col=mix(col,mix(vec3(.008,.007,.01),mist,.42)*(.5+.8*l.g),smoothstep(0.,.3,l.g)*.92); col=mix(col,mix(vec3(.004,.004,.006),mist,.16)*(.4+.9*l.b),smoothstep(0.,.3,l.b)*.95);
      col+=mist*smoothstep(-.1,-1.,p.y)*smoothstep(.35,.8,f1)*.55; o=vec4(col*(1.+uFlash*.6),1.); }`);
  const haze = prog(FULL, `in vec2 v; out vec4 o; uniform sampler2D uS; uniform float uA,uTime,uK,uGust; uniform vec2 uC,uD;
    void main(){ vec2 p=(v*2.-1.)*vec2(uA,1.); float h=dot(p-uC,vec2(-uD.y,uD.x)); p+=vec2(-uD.y,uD.x)*sign(h)*uGust*.35*exp(-abs(h)*3.);
      float a=texture(uS,p*vec2(.13,.24)+uTime*vec2(.017,.004)).r, b=texture(uS,p*vec2(.27,.4)+a*.16+uTime*vec2(-.024,.007)).g, k=smoothstep(.36,.86,a*.62+b*.5)*smoothstep(.42,-.95,p.y)*(1.-uGust*.75*exp(-abs(h)*5.));
      vec3 c=mix(vec3(.008,.007,.01),vec3(.035,.0025,.0025),exp(-dot(p*vec2(.8,1.),p*vec2(.8,1.))*1.1)*uK)*(.35+1.1*b); o=vec4(c*k,k)*.9; }`);
  const PBR = `float bar(float x,float c,float h,float f){ return smoothstep(h+f,h-f*.35,abs(x-c)); }`;
  // colosse : contre-jour rouge, lune froide, et la lumière de la lame quand elle passe
  const armor = prog(`layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in vec2 t; layout(location=3) in float m; layout(location=4) in float g; uniform mat4 uP; uniform mat3 uH; uniform vec3 uG; uniform float uBr; out vec3 w,n,l; out vec2 u; flat out float k;
    void main(){ vec3 p=a,q=b; l=a; if(g>.5){ vec3 c=vec3(0.,.95,0.); p=uH*(p-c)+c; q=uH*q; p.y+=uBr*.028; } else { float s=smoothstep(-2.,.9,a.y); p.y+=uBr*.034*s; p.x*=1.+uBr*.007*s; } w=p*uG.x+vec3(0.,uG.y,uG.z); n=q; u=t; k=m; gl_Position=uP*vec4(w,1.); }`, `
    in vec3 w,n,l; in vec2 u; flat in float k; out vec4 o; ${RAW} ${PBR} uniform sampler2D uS; uniform vec3 uE,uSunP,uTip; uniform float uK,uEye,uTL,uTime,uFlash;
    void main(){ vec3 N=normalize(n), V=normalize(uE-w); if(dot(N,V)<0.) N=-N; vec3 alb=vec3(.03,.03,.034), em=vec3(0.); float ro=.42, me=1., ao=1.;
      float gr=fbm(l.xy*9.+l.z*5.), sc=n1(l.xy*vec2(70.,9.)+l.z*30.);
      if(k<.5){ alb=mix(vec3(.028,.027,.03),vec3(.075,.07,.072),gr*gr*1.6); ro=.3+.35*gr; N=normalize(N+(vec3(n1(l.xy*24.+l.z*9.),n1(l.yx*22.+l.z*7.),.5)-.5)*.22); }
      else if(k<1.5){ // écailles lacées
        vec2 q=vec2(u.x*46.,u.y*13.); if(abs(l.y)>50.) q=q.yx; q.x+=.5*mod(floor(q.y),2.); vec2 f=fract(q)-.5; float d=length(vec2(f.x,max(f.y+.05,0.)*1.0))*2.; float e=smoothstep(1.,.72,d);
        N=normalize(N+vec3(f.x*1.1,-f.y*.7,0.)*.75*e); ao=mix(.22,1.,e)*(.55+.45*smoothstep(-.5,.2,f.y)); alb=mix(vec3(.05,.017,.014),vec3(.085,.07,.062),gr); alb=mix(alb,vec3(.4,.2,.07),smoothstep(.12,.07,length(f-vec2(0.,.22)))); ro=.34+.3*gr; }
      else if(k<2.5){ alb=mix(vec3(.05,.038,.03),vec3(.15,.12,.09),n1(vec2(u.x*26.,l.y*3.))*gr*1.7); me=.15; ro=.38; }
      else if(k<3.5){ alb=mix(vec3(.03,.007,.009),vec3(.075,.012,.014),gr); me=0.; ro=.85; N=normalize(N+(vec3(n1(l.xy*120.),n1(l.yx*110.),.5)-.5)*.25); }
      else if(k<4.5){ alb=mix(vec3(.2,.1,.032),vec3(.62,.36,.13),gr*1.3); ro=.28+.3*gr; vec2 q=l.xy*7.; vec2 z=q*.12+l.z*.1; float s=texture(uS,z).b, e=.004; N=normalize(N-vec3(texture(uS,z+vec2(e,0.)).b-s,texture(uS,z+vec2(0.,e)).b-s,0.)*2.6); ao=.5+.65*s; }
      else if(k<5.5){ alb=vec3(.5,.42,.32)*(.6+.6*gr); me=0.; ro=.3; }
      else if(k<6.5){ alb=mix(vec3(.03,.028,.03),vec3(.17,.15,.14),gr*gr*1.9); ro=.24+.36*gr; N=normalize(N+(vec3(n1(l.xy*30.),n1(l.yx*34.+7.),.5)-.5)*.3+vec3(0.,0.,0.)); vec2 e=vec2(abs(l.x)-.215,(l.y-1.402)-(abs(l.x)-.215)*.42); ao=1.-.8*exp(-dot(e*vec2(6.,11.),e*vec2(6.,11.)))-.85*exp(-dot(vec2(l.x*4.4,(l.y-.97+l.x*l.x*1.3)*12.),vec2(l.x*4.4,(l.y-.97+l.x*l.x*1.3)*12.)));
        float s=exp(-pow(length(e*vec2(10.5,33.)),3.)), c=exp(-dot(e*vec2(26.,40.),e*vec2(26.,40.))), hl=exp(-length(e*vec2(5.,8.))*1.6); float fl=.85+.3*n1(vec2(uTime*7.,l.x*4.)); em=(vec3(5.,.42,.07)*s+vec3(13.,6.5,2.4)*c+vec3(.05,.002,.001)*hl)*uEye*fl; em+=vec3(1.6,.12,.03)*exp(-dot(vec2(l.x*5.5,(l.y-.96+l.x*l.x*1.3)*17.),vec2(l.x*5.5,(l.y-.96+l.x*l.x*1.3)*17.)))*uEye*.22; }
      else { alb=vec3(.34,.34,.36)*(.7+.5*sc); ro=.2+.2*gr; }
      ao*=mix(.2,1.,smoothstep(-2.6,.5,l.y)); if(k>5.5&&k<6.5) ao*=mix(.22,1.,smoothstep(1.78,1.3,l.y));
      float nv=max(dot(N,V),0.), fr=pow(1.-nv,4.); vec3 F=mix(vec3(.04),alb*2.2,me), c=vec3(0.);
      vec3 L=normalize(vec3(-.62,.66,.5)); float nl=max(dot(N,L),0.); vec3 H=normalize(L+V); float sp=pow(max(dot(N,H),0.),mix(150.,9.,ro)); vec3 moon=vec3(.42,.56,.85)*1.; c+=moon*(alb*(1.-me*.6)*nl*.8+(F+fr*.3)*sp*nl*mix(1.5,.3,ro)*1.5);
      vec3 rf=reflect(-V,N); c+=(F+fr*.35)*(vec3(.5,.62,.85)*bar(rf.x,-.55,.16,.12+ro*.4)*smoothstep(-.3,.5,rf.y)*.55+vec3(.5,.03,.012)*(1.-smoothstep(-.7,.1,rf.z))*uK)*(1.-ro*.7);
      vec2 td=normalize(uSunP.xy-w.xy+1e-3); float rim=(pow(1.-nv,4.2)*1.5+pow(1.-nv,1.8)*.05)*(k>5.5&&k<6.5?.1:k>2.5&&k<3.5?.45:1.)*(.42+.75*max(dot(N.xy,td),0.)); c+=vec3(2.6,.17,.05)*rim*uK*(.35+1.4*F+.5*(1.-me)*alb*6.); c+=vec3(.012,.001,.001)*alb*2.*max(-N.y*.4+.5,0.)*uK;
      vec3 T=uTip-w; float d2=dot(T,T); T/=sqrt(d2); float tl=uTL/(1.+d2*.55); H=normalize(T+V); c+=vec3(1.,.82,.7)*tl*(alb*max(dot(N,T),0.)*3.2+(F+.03)*pow(max(dot(N,H),0.),mix(90.,10.,ro))*5.); c+=vec3(1.,.8,.7)*uFlash*alb*nl*2.;
      c*=ao; c=c/(1.+max(c-.55,0.)*.75)+em; float sm=texture(uS,w.xy*vec2(.11,.17)+uTime*vec2(.008,-.003)).r; float fog=smoothstep(.9,-2.9,w.y-(sm-.5)*2.2)*.97; vec3 fc=vec3(.005,.004,.006)+vec3(.02,.0014,.0015)*exp(-abs(w.x)*.4)*uK*(.3+sm); c=mix(c,fc,fog); c=mix(c,fc*1.6,.05); o=vec4(min(c,vec3(24.)),1.); }`);
  const hair = prog(`layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in vec3 t; uniform mat4 uP; uniform mat3 uH; uniform vec3 uG; uniform float uBr,uTime,uGust; out vec3 w,n; out float q; out float s;
    void main(){ vec3 p=a, c=vec3(0.,.95,0.); if(t.y>10.) p=uH*(p-c)+c; float k=t.x*t.x*t.z; p.x+=(sin(uTime*1.6+t.y+a.x*2.)*.1+sin(uTime*3.1+t.y*2.)*.04+uGust*.55)*k; p.y+=cos(uTime*1.3+t.y)*.06*k+uBr*.034; w=p*uG.x+vec3(0.,uG.y,uG.z); n=b; q=t.x; s=fract(t.y*3.7); gl_Position=uP*vec4(w,1.); }`, `
    in vec3 w,n; in float q,s; out vec4 o; uniform vec3 uE,uSunP,uTip; uniform float uK,uTL;
    void main(){ vec3 N=normalize(n),V=normalize(uE-w); float r=pow(1.-abs(dot(N,V)),1.6); vec3 c=mix(vec3(.0015,.001,.0015),vec3(.012,.009,.01),q)*(.4+s); c+=vec3(1.1,.07,.025)*pow(q,1.4)*(.12+r)*uK*smoothstep(-.4,1.1,w.y+.2)*.55; c+=vec3(.05,.07,.1)*max(N.y*.6-N.x*.5,0.)*q*.7;
      vec3 T=uTip-w; c+=vec3(1.,.8,.7)*uTL/(1.+dot(T,T)*.6)*q*.22; o=vec4(c,1.); }`);
  const rays = prog(FULL, `in vec2 v; out vec4 o; uniform sampler2D uI,uN; uniform vec2 uO; void main(){ vec2 d=(uO-v)/22.*.82; float j=textureLod(uN,gl_FragCoord.xy/256.,0.).g; vec2 p=v+d*j; vec3 c=vec3(0.); float w=1.; for(int i=0;i<22;i++){ vec3 s=texture(uI,p).rgb; c+=s*smoothstep(.35,1.1,s.r)*w; w*=.945; p+=d; } o=vec4(min(c/44.,vec3(2.)),1.); }`);
  const down = prog(FULL, `in vec2 v; out vec4 o; uniform sampler2D uI; uniform vec2 uT; uniform float uCut; void main(){ vec3 c=texture(uI,v).rgb*4.; for(int i=0;i<4;i++) c+=texture(uI,v+uT*vec2(i<2?-1.:1.,i%2==0?-1.:1.)).rgb; c/=8.; float l=max(c.r,max(c.g,c.b)); c*=max(l-uCut,0.)/max(l,1e-4); o=vec4(min(c,vec3(14.)),1.); }`);
  const up = prog(FULL, `in vec2 v; out vec4 o; uniform sampler2D uI; uniform vec2 uT; uniform float uW; void main(){ vec3 c=vec3(0.); for(int i=0;i<4;i++){ float a=float(i)*1.5708; vec2 d=vec2(cos(a),sin(a)); c+=texture(uI,v+uT*d*2.).rgb; c+=texture(uI,v+uT*vec2(d.x-d.y,d.x+d.y)).rgb*2.; } o=vec4(c/12.*uW,0.); }`);
  // écran tranché : décor + rayons + titre, coupés en deux
  const split = prog(FULL, `in vec2 v; out vec4 o; uniform sampler2D uI,uR,uT,uS,uN; uniform float uA,uTime,uTitle,uCold,uTip,uLine,uOpen,uHeat,uZoom,uRay,uSw; uniform vec2 uC,uD,uSh;
    vec3 scene(vec2 q){ vec2 z=q/uZoom, t=vec2(z.x/uA,z.y)*.5+.5; vec3 c=texture(uI,t).rgb+texture(uR,t).rgb*uRay;
      vec2 k=vec2(q.x/uA,q.y)*.5+.5; float a=texture(uT,k).a; if(a>.003){ float e=.0032; float gx=textureLod(uT,k+vec2(e/uA,0.),2.4).a-textureLod(uT,k-vec2(e/uA,0.),2.4).a, gy=textureLod(uT,k+vec2(0.,e),2.4).a-textureLod(uT,k-vec2(0.,e),2.4).a;
          float g=texture(uS,q*.9).g, g2=texture(uS,q*vec2(3.1,2.6)).r, on=smoothstep(0.,.25,uTitle*1.3-texture(uS,q*.7+.3).r), lit=dot(vec2(gx,gy),normalize(vec2(.5,-.85))); vec3 m=mix(vec3(.46,.42,.36),vec3(.8,.75,.66),g)*(.72+.4*g2)*(1.+lit*.95); m+=vec3(1.1,1.,.88)*pow(max(1.-abs(q.x-uSw+q.y*.4)*2.6,0.),3.)*(.35+max(lit,0.)*1.6); m+=vec3(1.3,.16,.06)*max(gy,0.)*.35; c=mix(c,m,a*on); } 
      float l=dot(c,vec3(.3,.59,.11)); return mix(c,vec3(l)*vec3(.9,.97,1.12)*1.1,uCold); }
    void main(){ vec2 p=(v*2.-1.)*vec2(uA,1.)+uSh, n=vec2(-uD.y,uD.x), x=p-uC; float h=dot(x,n), s=dot(x,uD), side=h>0.?1.:-1.; vec3 c; float al=1.;
      if(uOpen<=0.){ float on=smoothstep(uTip,uTip-.05,s)*uLine, k=abs(h), j=.6+.8*texture(uS,vec2(s*.6,uTime*.4)).g; vec2 rf=n*side*.012*exp(-k*22.)*on; c=scene(p+rf); c+=(vec3(9.,6.6,5.4)*smoothstep(.0042,.0006,k)+vec3(3.4,.55,.22)*exp(-k*85.)*j+vec3(.55,.04,.025)*exp(-k*13.)*j)*on; }
      else { float g=uOpen, sl=.09*smoothstep(0.,.14,g)+.62*g*g, gap=2.5*g*g*(.32+.68*g)+.01*smoothstep(0.,.05,g), ro=.17*g*g*side; vec2 y=x-side*(uD*sl+n*gap); y=mat2(cos(ro),-sin(ro),sin(ro),cos(ro))*y; float m=dot(y,n)*side, fw=.0016;
        if(m>-fw){ c=scene(y+uC); float j=.55+.9*texture(uS,vec2(dot(y,uD)*.7,.3*side)).g; c*=1.-.4*g; c+=(vec3(8.,4.6,2.8)*smoothstep(.0065,.0012,m)+vec3(3.,.42,.13)*exp(-m*46.)*j+vec3(.5,.035,.02)*exp(-m*9.))*uHeat; al=smoothstep(-fw,fw,m); c*=al; }
        else { c=vec3(1.4,.3,.14)*exp(m*24.)*.3*uHeat; al=.78*exp(m*4.5)*(1.-g*.75); } }
      o=vec4(c,al); }`);
  // acier, or ciselé, cordage, jade
  const steel = prog(`layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in vec2 t; layout(location=3) in float m; uniform mat4 uP; uniform mat3 uR; uniform vec3 uO; out vec3 w,nn,l,ln; out vec2 u; flat out float k;
    void main(){ l=a; ln=b; w=uR*a+uO; nn=uR*b; u=t; k=m; gl_Position=uP*vec4(w,1.); }`, `
    in vec3 w,nn,l,ln; in vec2 u; flat in float k; out vec4 o; ${RAW} ${PBR} uniform sampler2D uS,uRel; uniform vec3 uE; uniform float uLit,uCh,uSw,uTime,uK; uniform mat3 uR;
    // studio imaginaire : grand panneau à gauche, lame de lumière à droite, plafonnier, soleil rouge dans le dos
    vec3 env(vec3 d,float r){ float f=.035+r*.75; vec3 c=mix(vec3(.006,.006,.009),vec3(.06,.068,.09),smoothstep(-.4,.9,d.y));
      float wob=.75+.5*texture(uS,d.xy*.35+.2).r; c+=vec3(1.,.95,.88)*2.1*bar(d.x,-.56,.13,f)*bar(d.y,.12,.72,.18+r)*smoothstep(-.7,-.2,d.z)*wob; c+=vec3(1.,.96,.9)*1.5*bar(d.x,-.17,.035,f)*bar(d.y,.2,.6,.2+r);
      c+=vec3(.7,.83,1.)*1.5*bar(d.x,.74,.045,f)*bar(d.y,.05,.8,.18+r)*wob; c+=vec3(.75,.85,1.)*.9*smoothstep(.55-r*.3,1.,d.y);
      c+=vec3(1.,.05,.018)*smoothstep(-.1,-.9,d.z)*uK; c+=vec3(.95,.97,1.)*.34*smoothstep(-1.1,.7,d.y*.7-d.x*.6)*smoothstep(-.6,.1,d.z); c+=vec3(1.,.97,.92)*5.*bar(d.x+d.y*.12,uSw,.03,f*.7); return c/(1.+r*1.6); }
    void main(){ vec3 n=normalize(nn), v=normalize(uE-w); float nv0=dot(n,v); if(nv0<0.) n=-n; vec3 c, em=vec3(0.); float y01=l.y/${LEN.toFixed(2)};
      if(k<1.5){ float j=floor(u.x), q=fract(u.x), wd=mix(.152,.112,y01), ax=abs(l.x)/wd; vec2 g=l.xy*vec2(1.,.42);
        n=normalize(n+uR*vec3((q-.5)*.17,0.,0.)); // plats légèrement creux : le reflet glisse au lieu de sauter
        float wa=texture(uS,g*1.7).r, wb=texture(uS,g*vec2(3.4,2.)+.4).a, fl=wa*.7+wb*.45, ph=fl*46.; float aa=clamp(1.-fwidth(ph)*.32,0.,1.), lay=mix(.5,smoothstep(.2,.8,.5+.5*sin(ph)),aa);
        float br=texture(uS,vec2(l.x*9.,l.y*.12)).g-.5; float hm=.83+.05*sin(l.y*19.)+.05*(texture(uS,vec2(l.y*1.2,.7)).r-.5)*2.; float ed=smoothstep(hm-.035,hm+.035,ax); // ligne de trempe
        n=normalize(n+uR*vec3(br*.018+(lay-.5)*.012*(1.-ed),(lay-.5)*.014*(1.-ed),0.)); float r=mix(mix(.15,.24,lay),.045,ed); vec3 al=mix(mix(vec3(.5,.51,.54),vec3(.78,.79,.82),lay),vec3(.97,.97,.98),ed); al=mix(al,vec3(1.05),exp(-pow((ax-hm)/.02,2.))*.6);
        if(k>.5){ r=.38; al=vec3(.24,.235,.24); // gorge : sept étoiles d'or reliées, qui s'allument une à une
          float yy=(l.y-.62)/.262, id=clamp(floor(yy+.5),0.,6.), sx=(mod(id,2.)*2.-1.)*.0125; vec2 sp=vec2(l.x-sx,(yy-id)*.262); float st=length(sp); float seg=clamp(floor(yy),0.,5.), fx=clamp(yy-seg,0.,1.), lx=mix((mod(seg,2.)*2.-1.)*.0125,-(mod(seg,2.)*2.-1.)*.0125,fx), ln2=smoothstep(.0035,.0012,abs(l.x-lx))*step(0.,yy)*step(yy,6.);
          float dotm=smoothstep(.0165,.013,st), rg=smoothstep(.0035,.001,abs(st-.0215)), gold=max(dotm,max(rg*.8,ln2*.7))*step(-.3,yy)*step(yy,6.3); al=mix(al,vec3(1.,.72,.34),gold); r=mix(r,.2,gold);
          float on=smoothstep(id/7.,id/7.+.12,uCh*1.12), son=smoothstep(seg/7.,seg/7.+.14,uCh*1.12); em+=vec3(9.,2.1,.55)*(dotm+rg*.5)*on+vec3(5.,.7,.16)*ln2*son+vec3(1.1,.11,.03)*exp(-st*46.)*on; em+=vec3(1.,.62,.24)*gold*.42*uLit; }
        float nv=max(dot(n,v),0.), F=pow(1.-nv,5.); c=env(reflect(-v,n),r)*mix(al,vec3(1.),F); c+=al*.02; c*=mix(.3,1.,smoothstep(.36,.8,l.y)); c+=vec3(1.6,1.5,1.4)*smoothstep(.965,.995,ax)*(.12+.5*uCh)*uLit; }
      else if(k<2.5){ vec2 ruv=l.y>-.6?vec2(l.x/1.12+.5,(l.y+.24)/.62):vec2(l.x/1.12+.5,(l.y+1.45)/.42*.45); float e=.0022; float h=texture(uRel,ruv).r, hx=texture(uRel,ruv+vec2(e,0.)).r-texture(uRel,ruv-vec2(e,0.)).r, hy=texture(uRel,ruv+vec2(0.,e*2.)).r-texture(uRel,ruv-vec2(0.,e*2.)).r; float fz=smoothstep(.15,.6,abs(ln.z)), dt=texture(uS,l.xy*2.7+l.z).g;
        n=normalize(n+uR*vec3(-hx,-hy,0.)*2.1*fz+uR*(vec3(dt,texture(uS,l.yx*2.3).r,.5)-.5)*.1); if(dot(n,v)<0.02) n=normalize(n+v*(.03-dot(n,v)));
        float cav=mix(1.,smoothstep(.2,.62,h),fz), nv=max(dot(n,v),0.), F=pow(1.-nv,5.), r=.15+.26*dt+(1.-cav)*.22; vec3 gc=mix(vec3(.86,.5,.17),vec3(1.,.74,.38),dt); gc=mix(vec3(.16,.075,.03),gc,cav); c=env(reflect(-v,n),r)*mix(gc,vec3(1.,.9,.75),F*.35)*mix(.35,1.,cav)*1.12+gc*.018; }
      else if(k<3.5){ // cordage noir en losanges sur peau de raie, liseré rouge
        float t=u.x*6.2832, q=(-.17-l.y)/.89, A=q*62.8+t*2., B=q*62.8-t*2., a1=sin(A), b1=sin(B), ha=smoothstep(.12,.75,a1), hb=smoothstep(.12,.75,b1), ov=step(0.,sin(q*31.4)); float top=max(ha*(1.+.2*ov),hb*(1.2-.2*ov)); float isA=step(hb*(1.2-.2*ov),ha*(1.+.2*ov)); float sl=isA>.5?cos(A):cos(B), sg=isA>.5?1.:-1.;
        vec3 tg=normalize(cross(vec3(0.,1.,0.),vec3(cos(t),0.,sin(t)))); float cord=smoothstep(.1,.3,top), th=sin((isA>.5?B:A)*9.+(isA>.5?A:B)*3.); n=normalize(n+uR*(vec3(0.,-1.,0.)*sl*.75+tg*sl*sg*.4)*cord*.8+uR*vec3(0.,th*.12,0.)*cord);
        float ray=smoothstep(.5,.15,length(fract(vec2(t*9.,l.y*85.)+vec2(.5*mod(floor(l.y*85.),2.),0.))-.5)); vec3 al=mix(vec3(.3,.26,.21)*(.25+.9*ray),mix(vec3(.022,.02,.024),vec3(.2,.012,.016),smoothstep(.72,.5,top)*.9),cord); float ao=mix(.4,1.,smoothstep(.0,.5,abs(top-.12)))*mix(.45,1.,cord+ray*.5);
        float D=max(dot(n,normalize(vec3(-.6,.45,.66))),0.), D2=max(dot(n,normalize(vec3(.8,.1,.3))),0.); c=al*(vec3(1.,.95,.88)*D*2.5+vec3(.6,.75,1.)*D2*.9+.05)*ao+env(reflect(-v,n),.62)*(cord>.5?.035:.09)*ao; c+=vec3(1.1,.1,.03)*pow(1.-max(dot(n,v),0.),3.)*.3*uK; }
      else { float nv=max(dot(n,v),0.), g=texture(uS,l.xy*1.6).r; vec3 j=mix(vec3(.02,.13,.075),vec3(.14,.42,.27),g); float D=max(dot(n,normalize(vec3(-.6,.5,.6))),0.); c=j*(D*1.5+.3)+vec3(.08,.32,.2)*pow(1.-nv,2.)*.8+env(reflect(-v,n),.06)*(.05+.6*pow(1.-nv,5.)); }
      c=c*uLit; c=c/(1.+max(c-.9,0.)*.42); o=vec4(min(c+em,vec3(20.)),1.); }`);
  const silk = prog(`layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in vec3 c; layout(location=3) in vec2 t; uniform mat4 uP; out vec3 n,w,s; out vec2 q; void main(){ n=b; w=a; s=c; q=t; gl_Position=uP*vec4(a,1.); }`, `
    in vec3 n,w,s; in vec2 q; out vec4 o; ${RAW} uniform vec3 uE; uniform float uLit,uK;
    void main(){ if(n1(vec2(q.x*34.,q.y*9.))<smoothstep(.86,1.,q.y)*1.05-.06) discard; vec3 S=normalize(s), N=normalize(normalize(n)+S*(q.x-.5)*.9), v=normalize(uE-w), T=normalize(cross(N,S)); if(dot(N,v)<0.) N=-N;
      vec3 L=normalize(vec3(-.6,.45,.66)), H=normalize(L+v); float D=max(dot(N,L),0.), th=dot(T,H), an=pow(max(1.-th*th,0.),24.), wv=.88+.24*n1(vec2(q.x*160.,q.y*900.)), bd=smoothstep(.1,.07,min(q.x,1.-q.x))*smoothstep(.02,.04,min(q.x,1.-q.x)); vec3 al=mix(vec3(.5,.012,.022),vec3(.95,.6,.22),bd*.85);
      vec3 c=al*(D*1.5+.1)*wv+mix(vec3(1.,.16,.12),vec3(1.,.8,.5),bd)*an*D*.75+vec3(1.6,.14,.05)*pow(1.-max(dot(N,v),0.),3.)*.5*uK+al*max(-dot(N,L),0.)*.35; o=vec4(c*uLit,1.); }`);
  const trail = prog(`layout(location=0) in vec3 a; layout(location=1) in vec3 t; uniform mat4 uP; out vec3 q; void main(){ q=t; gl_Position=uP*vec4(a,1.); }`, `
    in vec3 q; out vec4 o; uniform sampler2D uS; void main(){ float g=1.-q.y, r=q.x, st=.25+1.3*texture(uS,vec2(r*.9,q.y*.05+.3)).g*texture(uS,vec2(r*3.7,q.y*.09)).r*1.6; float e=pow(r,2.2)*g*g*st*q.z; vec3 c=mix(vec3(.55,.02,.015),vec3(1.5,.95,.8),smoothstep(.25,1.05,r*g))*e; c+=vec3(9.,7.,6.)*smoothstep(.972,.995,r)*pow(g,1.6)*q.z*q.z; o=vec4(c,min(e*.12,.4)); }`);
  const dust = prog(`layout(location=0) in vec2 a; layout(location=1) in vec2 t; layout(location=2) in vec4 c; layout(location=3) in float s; out vec2 q; out vec4 k; out float h; void main(){ q=t; k=c; h=s; gl_Position=vec4(a,0.,1.); }`, `
    in vec2 q; in vec4 k; in float h; out vec4 o; void main(){ float r=length(q), d=1.-smoothstep(h,1.,r); if(k.a>.01){ vec2 e=q+vec2(.35,-.4); o=vec4(k.rgb*d+vec3(.5,.42,.4)*exp(-dot(e,e)*26.)*d*k.a,k.a*d); } else o=vec4(k.rgb*d*d,0.); }`);
  const grade = prog(FULL, `in vec2 v; out vec4 o; uniform sampler2D uI,uB,uN; uniform float uCA,uA,uTime,uFl,uV; vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
    void main(){ vec2 d=v-.5; vec4 m=texture(uI,v); if(uCA>.0002){ m.r=texture(uI,v+d*uCA).r; m.b=texture(uI,v-d*uCA).b; } vec3 b=texture(uB,v).rgb; vec3 c=m.rgb+b*.016; c*=mix(1.,1.-1.15*dot(d,d),uV); c+=vec3(1.,.86,.78)*uFl; c=aces(c*1.18); c=pow(c,vec3(1./2.2)); c=mix(c,c*c*(3.-2.*c),.55); c+=(textureLod(uN,gl_FragCoord.xy/256.+fract(uTime*vec2(7.3,5.1)),0.).rgb-.5)*.022*m.a; o=vec4(max(c,0.),clamp(max(m.a,max(c.r,max(c.g,c.b))*.0+m.a),0.,1.)); }`);
  const quad = mesh([2], new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
  const blit = (p, to, set) => { if (to !== undefined) into(to); gl.useProgram(p.p); if (set) set(p.u); gl.bindVertexArray(quad.vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };

  /* ================= caméra et cibles ================= */
  const CAM = 9, FOV = Math.tan(.262), VH = CAM * FOV; let A = 1, scale = X.scale || 1, SC, MA, B = [], RQ, RR, smokeT, sunT, landT, PV = new Float32Array(16), eye = [0, 0, CAM];
  const samples = () => (scale > .7 ? 4 : 2);
  function size() {
    const W = box.clientWidth || innerWidth, H = box.clientHeight || innerHeight; let d = min(devicePixelRatio || 1, 2); d *= min(1, sqrt(2.8e6 / (W * H * d * d))) * scale;
    cv.width = max(2, round(W * d)); cv.height = max(2, round(H * d)); A = cv.width / cv.height;
    [SC, MA, RQ, RR, ...B].forEach(free); const w = cv.width, h = cv.height, q = (n) => [max(2, round(w / n)), max(2, round(h / n))];
    SC = target(...q(1.18), { ms: samples() }); MA = target(w, h, { ms: samples() }); RQ = target(...q(4)); RR = target(...q(4)); B = [2, 4, 8, 16, 32, 64].map((n) => target(...q(n))); title(w, h);
  }
  const camera = (e, look) => { eye = e; const z = norm(add(e, look, -1)), x = norm(cross([0, 1, 0], z)), y = cross(z, x), n = 1, f = 40, s = 1 / FOV, V = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1], Q = [s / A, 0, 0, 0, 0, s, 0, 0, 0, 0, -(f + n) / (f - n), -1, 0, 0, -2 * f * n / (f - n), 0];
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let k = 0; for (let i = 0; i < 4; i++) k += Q[i * 4 + r] * V[c * 4 + i]; PV[c * 4 + r] = k; } };
  const project = (p) => { const w = PV[3] * p[0] + PV[7] * p[1] + PV[11] * p[2] + PV[15]; return [(PV[0] * p[0] + PV[4] * p[1] + PV[8] * p[2] + PV[12]) / w, (PV[1] * p[0] + PV[5] * p[1] + PV[9] * p[2] + PV[13]) / w]; };

  /* ================= mise en scène ================= */
  const IN = 1.7, T = { wind: .6, cut: .715, hold: 1.06, open: 1.98 };
  let t0 = 0, last = 0, now = 0, hit = -1, C = [0, 0], D = [1, 0], TH = 0, S0 = 2, S1 = 2, froze = false;
  const mouse = [.1, .05], soft = [0, 0], vel = [0, 0];
  // pose = pommeau en main (o), angle dans le plan de l'écran, inclinaison vers le visiteur, rotation sur l'axe
  const idle = (t) => { const k = 1 - (1 - clamp(t / IN)) ** 4, sm = A < .8; return { o: [(sm ? .22 : A * VH * .2) + soft[0] * A * VH * .15, (sm ? -.52 : -.66) - (1 - k) * 5 + soft[1] * .36 + sin(t * 1.15) * .045, sm ? -1 : .1], ang: (sm ? -.34 : -.5) - soft[0] * .22 - vel[0] * .5 + sin(t * .9) * .018, lean: .1 - soft[1] * .16 - vel[1] * .3, roll: mix(-4.2, .3, k) + sin(t * .55) * .32 + soft[0] * .55 }; };
  const basis = (p) => { const d = [-sin(p.ang) * cos(p.lean), cos(p.ang) * cos(p.lean), -sin(p.lean)], x = norm(cross(d, [0, 0, 1])), n = add(mul(cross(x, d), cos(p.roll)), x, sin(p.roll)); return { o: p.o, d, n, x: cross(d, n) }; };
  const slash = (u) => { const s = mix(-S0, S1, u), f = mix(1.05, -1.2, u), ang = D[0] >= 0 ? TH + f : TH + PI - f, lean = .5, d = [-sin(ang) * cos(lean), cos(ang) * cos(lean), -sin(lean)]; return { o: add([(C[0] + D[0] * s) * VH, (C[1] + D[1] * s) * VH, 0], d, -LEN * .985), ang, lean, roll: .12 }; };
  const cutU = (h) => { const x = clamp((h - T.wind) / (T.cut - T.wind)); return x + (h > T.cut ? (h - T.cut) * 1.2 : 0) * 0; };
  let from = null;
  const pose = (t) => {
    if (hit < 0) return idle(t); const h = t - hit;
    if (h < T.wind) { const a = from, b = slash(0), q = clamp(h / T.wind), pull = sin(min(1, q * 2.2) * PI) * .16, k = q ** 2.15, m = ss(0, 1, q), turn = D[0] >= 0 ? -2 * PI : 2 * PI, near = (x) => x - 2 * PI * round((x - a.ang) / (2 * PI));
      let e = near(b.ang) + turn; if (abs(e - a.ang) < 3) e += turn; // un moulinet complet, dans le sens de la coupe
      return { o: add(lerp3(a.o, b.o, m), [-.3 * sin(m * PI) * (D[0] >= 0 ? 1 : -1), .25 * sin(m * PI), 1.1 * sin(m * PI)]), ang: mix(a.ang, e, k) - turn * pull * .12, lean: mix(a.lean, b.lean, m), roll: mix(a.roll, b.roll, m) }; }
    const p = slash(min(1, cutU(h))); if (h > T.cut) { const k = h - T.cut, g = 1 - exp(-k * 7); p.o = add(p.o, [D[0] * VH, D[1] * VH, 0], g * .9 + k * .8); p.ang += (D[0] >= 0 ? -1 : 1) * g * .7; p.o[1] -= k * k * 6; } return p;
  };
  const strike = (a, b) => {
    if (hit >= 0 || now < .5) return; from = idle(now); hit = now; let th = A < .8 ? -.5 : -.3, c = [0, .2];
    if (a && b) { const dx = b[0] - a[0], dy = b[1] - a[1]; if (hypot(dx, dy) > .16) { th = Math.atan2(dy, dx); c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; } else c = [b[0] * .2, .2 + (b[1] - .2) * .3]; }
    TH = th; D = [cos(th), sin(th)]; C = c; const r = hypot(A, 1) + .22, k = C[0] * D[0] + C[1] * D[1]; S0 = r + k; S1 = r - k; box.classList.add("go");
  };

  /* ---------- rubans de soie ---------- */
  const RIB = [{ n: 26, l: .074, w: .125, z: .02 }, { n: 20, l: .074, w: .095, z: -.02 }, { n: 15, l: .07, w: .06, z: .035 }].map((r) => ({ ...r, p: null, q: null, m: mesh([3, 3, 3, 2], new Float32Array(((r.n - 1) * 3 + 1) * 2 * 11), gl.DYNAMIC_DRAW) }));
  const world = (b, p) => [0, 1, 2].map((i) => b.x[i] * p[0] + b.d[i] * p[1] + b.n[i] * p[2] + b.o[i]);
  let beadAt = [0, 0, 0], beadV = null;
  const cloth = (b, dt, t) => {
    const a = world(b, RING); beadAt = a;
    RIB.forEach((r, ri) => {
      const top = add(a, [(ri - 1) * .02, -.09, r.z]); if (!r.p) { r.p = Array.from({ length: r.n }, (_, i) => add(top, [i * .015 * (ri - 1), -i * r.l, 0])); r.q = r.p.map((x) => x.slice()); }
      const st = max(1, min(6, Math.ceil(dt / .007))), h = dt / st;
      for (let s = 0; s < st; s++) {
        const tt = t - dt + (s + 1) * h; for (let i = 1; i < r.n; i++) { const p = r.p[i], o = r.q[i], k = i / r.n, dr = 1 - 2 * h; r.q[i] = p; r.p[i] = [p[0] + (p[0] - o[0]) * dr + (sin(tt * 1.7 + i * .42 + ri * 1.3) * 1.7 * k + .9) * h * h, p[1] + (p[1] - o[1]) * dr + (-5.4 + sin(tt * 2.3 + i * .3) * .9) * h * h, p[2] + (p[2] - o[2]) * dr + cos(tt * 1.4 + i * .5 + ri * 2) * 2.1 * k * h * h]; }
        for (let it = 0; it < 10; it++) { r.p[0] = top; for (let i = 1; i < r.n; i++) { const d = add(r.p[i], r.p[i - 1], -1), L = hypot(...d) || 1e-5, e = (L - r.l) / L; if (i === 1) r.p[i] = add(r.p[i], d, -e); else { r.p[i] = add(r.p[i], d, -e * .5); r.p[i - 1] = add(r.p[i - 1], d, e * .5); } } }
      }
      const P = curve(r.p, (r.n - 1) * 3), v = new Float32Array(P.length * 22); P.forEach((p, i) => { const q = i / (P.length - 1), tg = norm(add(P[min(i + 1, P.length - 1)], P[max(i - 1, 0)], -1)), tw = q * r.n * .15 + sin(t * .9 + q * 5 + ri) * .75, sd = norm(cross(tg, [sin(tw), .15, cos(tw)])), nn = cross(sd, tg), w = r.w * (.35 + .65 * ss(0, .22, q)) / 2 * (1 + .12 * sin(q * 17 + ri));
        const a = add(p, sd, -w), c = add(p, sd, w); v.set([...a, ...nn, ...sd, 0, q, ...c, ...nn, ...sd, 1, q], i * 22); }); fillBuf(r.m, v);
    });
  };

  /* ---------- étincelles, encre, braises ---------- */
  let bits = [], spat = 0; const MAXB = 640, bm = mesh([2, 2, 4, 1], new Float32Array(MAXB * 6 * 9), gl.DYNAMIC_DRAW), bv = new Float32Array(MAXB * 54);
  const emb = Array.from({ length: 70 }, () => ({ x: R(2.4, -2.4), y: R(1.1, -1.2), z: R() ** 2, s: R(6.28), v: R(.13, .04) }));
  const spit = (u0, u1) => { const n = [-D[1], D[0]]; for (let i = 0; i < round((u1 - u0) * 380); i++) { if (bits.length > MAXB - 80) return; const s = mix(-S0, S1, mix(u0, u1, random())), ink = random() < .32, sd = random() < .5 ? -1 : 1, v = ink ? rnd(1.25, .12) : rnd(2.9, .3) * random() + .25, al = rnd(2.8, .4);
    bits.push({ x: C[0] + D[0] * s, y: C[1] + D[1] * s, vx: D[0] * al + n[0] * sd * v, vy: D[1] * al + n[1] * sd * v, r: ink ? .0018 + .009 * random() ** 3.4 : rnd(.0026, .0009), l: ink ? rnd(1.5, .7) : rnd(1.05, .22), a: 0, ink, red: random() < .75, w: rnd(8, 2) }); } };
  const sprites = (list) => { let n = 0; for (const [x, y, ux, uy, L, w, c, h] of list) { if (n >= MAXB) break; let o = n * 54; for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { bv[o++] = (x + ux * L * i - uy * w * j) / A; bv[o++] = y + uy * L * i + ux * w * j; bv[o++] = i; bv[o++] = j; bv[o++] = c[0]; bv[o++] = c[1]; bv[o++] = c[2]; bv[o++] = c[3]; bv[o++] = h; } n++; }
    if (!n) return; gl.useProgram(dust.p); fillBuf(bm, bv.subarray(0, n * 54)); gl.drawArrays(gl.TRIANGLES, 0, n * 6); };
  const sparks = (dt) => { const l = []; bits = bits.filter((b) => (b.a += dt) < b.l && b.y > -1.2); for (const b of bits) { const dr = exp(-(b.ink ? 1.1 : 2.4) * dt); b.vx *= dr; b.vy = b.vy * dr - (b.ink ? 2.7 : 1.7) * dt; if (!b.ink) { b.vx += sin(b.a * b.w * 3 + b.r * 9e4) * dt * 1.6; } b.x += b.vx * dt; b.y += b.vy * dt; const sp = hypot(b.vx, b.vy) || 1, q = b.a / b.l, k = 1 - q ** 3;
    l.push([b.x, b.y, b.vx / sp, b.vy / sp, b.r * (1 + min(b.ink ? 1.4 : 17, sp * (b.ink ? .6 : 10))), b.r * (b.ink ? sqrt(k) : k), b.ink ? (b.red ? [.13 * k, .004 * k, .007 * k, k] : [.004, .004, .005, k]) : [mix(13, 5, q) * k, mix(7, .5, sqrt(q)) * k, mix(4, .06, sqrt(q)) * k, 0], b.ink ? .8 : 0]); } sprites(l); };

  /* ================= une image ================= */
  const setM = (u, m) => gl.uniformMatrix4fv(u.uP, false, m);
  let slow = 0, seen = 0, late = 0;
  const G3 = () => { const s = A < .8 ? .86 * max(.62, A / .56) : 1.04; return [s, A < .8 ? -.3 : -.92, -3.3]; };
  const scene = (t, sun, h, tipW, tipL, calm) => {
    const g = G3(), so = [0, A < .8 ? .34 : .24, A < .8 ? min(.62, A * .98) : .74], gust = h > T.wind ? ss(T.wind, T.cut, h) : 0, flash = h > T.wind ? exp(-max(0, h - T.cut) * 9) * gust : 0, camK = eye;
    into(SC); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    blit(sky, undefined, (u) => { bind(0, smokeT, u.uS); bind(1, sunT, u.uSun); bind(2, landT, u.uL); gl.uniform1f(u.uA, A); gl.uniform1f(u.uTime, calm); gl.uniform1f(u.uK, sun); gl.uniform1f(u.uFlash, flash); gl.uniform2f(u.uM, camK[0] * 3, camK[1] * 3); gl.uniform3f(u.uO, ...so); });
    gl.enable(gl.DEPTH_TEST);
    const show = ss(.3, 1, sun), hy = clamp(soft[0] * .42, -.5, .5) * (h > 0 ? 1 - ss(0, T.wind, h) * .6 : 1), hx = clamp(-soft[1] * .16 + .06 - (h > 0 ? .1 * ss(0, T.wind, h) : 0), -.3, .3), cy = cos(hy), sy = sin(hy), cx = cos(hx), sx = sin(hx), br = sin(calm * 1.35), sunP = [so[0] * VH * 1.7, so[1] * VH * 1.7, -9];
    const E = (ss(1.05, 1.55, t) * (.85 + .15 * sin(t * 4.1)) + (h > 0 ? ss(0, T.wind, h) * 1.3 : 0)) * (h > 0 ? 1 - ss(T.cut + .1, T.hold - .05, h) : 1);
    for (const [p, m] of [[armor, giant], [hair, fur]]) { const u = p.u; gl.useProgram(p.p); setM(u, PV); gl.uniform3f(u.uG, ...g); gl.uniform1f(u.uBr, br); gl.uniform3f(u.uE, ...eye); gl.uniform3f(u.uSunP, ...sunP); gl.uniform3f(u.uTip, ...tipW); gl.uniform1f(u.uTL, tipL); gl.uniform1f(u.uK, show); gl.uniform1f(u.uTime, calm);
      gl.uniformMatrix3fv(u.uH, false, [cy, 0, -sy, sy * sx, cx, cy * sx, sy * cx, -sx, cy * cx]);
      if (p === armor) { bind(0, rawNoise, u.uN); bind(1, smokeT, u.uS); gl.uniform1f(u.uEye, E); gl.uniform1f(u.uFlash, flash); } else gl.uniform1f(u.uGust, gust * (D[0] >= 0 ? 1 : -1) * exp(-max(0, h - T.cut) * 2));
      gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); }
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    blit(haze, undefined, (u) => { bind(0, smokeT, u.uS); gl.uniform1f(u.uA, A); gl.uniform1f(u.uTime, calm); gl.uniform1f(u.uK, sun); gl.uniform1f(u.uGust, gust); gl.uniform2f(u.uC, ...C); gl.uniform2f(u.uD, ...D); });
    sprites(emb.map((e) => { const y = ((e.y + 1.2 + calm * e.v * (1 + e.z)) % 2.4) - 1.2, x = e.x * max(1, A / 1.8) + sin(calm * .6 + e.s) * .09 - camK[0] * .1 * (1 + e.z * 3), k = (.5 + .5 * sin(calm * 3 + e.s * 3)) * sun * ss(-1.2, -.7, y) * ss(1.2, .3, y), r = .0016 + e.z * .0055, i = mix(5, .55, sqrt(e.z)); return [x, y, .3, .95, r * 1.3, r, [i * k, i * .24 * k, i * .05 * k, 0], e.z * .5]; }));
    resolve(SC); gl.disable(gl.BLEND);
    blit(down, RQ, (u) => { bind(0, SC.t, u.uI); gl.uniform2f(u.uT, 1.2 / SC.w, 1.2 / SC.h); gl.uniform1f(u.uCut, 0); }); blit(rays, RR, (u) => { bind(0, RQ.t, u.uI); bind(1, rawNoise, u.uN); gl.uniform2f(u.uO, so[0] / A * .5 + .5, so[1] * .5 + .5); });
  };
  function draw(dt) {
    const h = hit < 0 ? -1 : now - hit, open = clamp((h - T.hold) / (T.open - T.hold)), eo = open * open * (1.7 - .7 * open), p = pose(now), b = basis(p), u = h < 0 ? 0 : min(1, cutU(h));
    const still = h < 0 ? 1 : 1 - ss(0, T.wind * .8, h), dol = 1 + .16 * (1 - ss(0, 2.6, now)) ** 2; camera([soft[0] * .42 * still, soft[1] * .22 * still, CAM * (hit < 0 ? dol : mix(dol, 1, 1 - still))], [0, 0, 0]);
    const calm = h < 0 ? now : hit + min(h, .4) * .55 + max(0, h - .4) * .1, sun = ss(.1, 1.6, now), tip = world(b, [0, LEN, 0]), tl = h < 0 ? .5 * ss(.8, 1.6, now) : mix(.5, 1.4, ss(0, T.wind, h)) + (h > T.wind ? 4.2 * exp(-max(0, h - T.cut) * 6) : 0);
    // une fois l'écran ouvert, le décor est figé : on ne le redessine plus
    if (!froze) { scene(now, sun, h, h > T.wind ? [(C[0] + D[0] * mix(-S0, S1, u)) * VH * 1.12, (C[1] + D[1] * mix(-S0, S1, u)) * VH * 1.12, -1.15] : add(tip, [0, -.8, -.6]), tl, calm); froze = open > 0; }
    const sw = now < 2.5 ? mix(-1.5, 1.6, ss(.7, 2.3, now)) : h > 0 ? mix(1.4, -1.4, ss(0, T.wind, h)) : 1.6 - ((now * .5) % 3.2), hold = h > T.wind ? ss(T.wind + .05, T.cut, h) : 0, sh = h > T.wind ? exp(-max(0, h - T.cut) * 9) * hold * .012 : 0;
    into(MA); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    blit(split, undefined, (s) => { bind(0, SC.t, s.uI); bind(1, RR.t, s.uR); bind(2, titleTex, s.uT); bind(3, smokeT, s.uS); gl.uniform1f(s.uA, A); gl.uniform1f(s.uTime, now); gl.uniform1f(s.uTitle, ss(.8, 2, now)); gl.uniform1f(s.uCold, hold * .62 * (1 - ss(T.hold, T.hold + .25, h))); gl.uniform1f(s.uTip, h < T.wind ? -9 : mix(-S0, S1, u)); gl.uniform1f(s.uLine, h > T.wind ? 1 : 0); gl.uniform1f(s.uOpen, eo); gl.uniform1f(s.uHeat, 1 - ss(.1, .85, open)); gl.uniform1f(s.uZoom, 1.012 + .02 * ss(0, 1, now / 5) + (h > 0 ? .045 * ss(0, T.wind, h) - .02 * hold : 0)); gl.uniform1f(s.uRay, .05 * sun); gl.uniform1f(s.uSw, sw * A * .9); gl.uniform2f(s.uC, ...C); gl.uniform2f(s.uD, ...D); gl.uniform2f(s.uSh, sin(now * 91) * sh, cos(now * 77) * sh); });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // traînée : positions passées de la lame, recalculées, donc nette à toute vitesse
    if (h > .12 && h < T.cut + .24) { const N = 44, v = new Float32Array(N * 12), span = h > T.wind ? .075 : .06; let k = 1 - ss(T.cut + .03, T.cut + .24, h); if (h < T.wind) k *= .34 * ss(.12, .5, h); for (let i = 0; i < N; i++) { const hh = max(.02, h - span * i / (N - 1)), z = basis(pose(hit + min(hh, T.cut + .02))), q = i / (N - 1); v.set([...world(z, [0, LEN * .1, 0]), 0, q, k, ...world(z, [0, LEN * .985, 0]), 1, q, k], i * 12); }
      gl.useProgram(trail.p); bind(0, smokeT, trail.u.uS); setM(trail.u, PV); fillBuf(tm, v); gl.drawArrays(gl.TRIANGLE_STRIP, 0, N * 2); }
    const lit = ss(.15, 1.1, now);
    if (h < T.cut + .45) {
      gl.enable(gl.DEPTH_TEST); cloth(b, dt, now); let s = silk.u; gl.useProgram(silk.p); bind(0, rawNoise, s.uN); setM(s, PV); gl.uniform3f(s.uE, ...eye); gl.uniform1f(s.uLit, lit); gl.uniform1f(s.uK, sun); for (const r of RIB) { gl.bindVertexArray(r.m.vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, ((r.n - 1) * 3 + 1) * 2); }
      s = steel.u; gl.useProgram(steel.p); bind(0, rawNoise, s.uN); bind(1, smokeT, s.uS); bind(2, relief, s.uRel); setM(s, PV); gl.uniform3f(s.uE, ...eye); gl.uniform1f(s.uLit, lit); gl.uniform1f(s.uK, sun); gl.uniform1f(s.uTime, now); gl.uniform1f(s.uCh, h < 0 ? 0 : ss(0, T.wind * .85, h)); gl.uniform1f(s.uSw, sw);
      gl.uniformMatrix3fv(s.uR, false, [...b.x, ...b.d, ...b.n]); gl.uniform3f(s.uO, ...b.o); gl.bindVertexArray(sword.vao); gl.drawArrays(gl.TRIANGLES, 0, sword.n);
      const dn = norm(add(RIB[0].p[2], RIB[0].p[0], -1)), bx = norm(cross(dn, [0, 0, 1])); gl.uniformMatrix3fv(s.uR, false, [...bx, ...mul(dn, -1), ...cross(bx, mul(dn, -1))]); gl.uniform3f(s.uO, ...add(beadAt, dn, .08)); gl.bindVertexArray(bead.vao); gl.drawArrays(gl.TRIANGLES, 0, bead.n); gl.disable(gl.DEPTH_TEST);
    }
    // éclat en croix : quand la lumière passe la pointe, puis au départ du coup
    const fl = max(exp(-(((now - 1.95) / .11) ** 2)), h > 0 ? exp(-(((h - T.wind * .12) / .07) ** 2)) : 0); if (fl > .02) { const q = project(world(b, [0, LEN * (h > 0 ? .96 : .9), .02])), x = q[0] * A, y = q[1], i = 7 * fl; sprites([[x, y, 1, 0, .34 * fl, .0042, [i, i * .92, i * .84, 0], 0], [x, y, 0, 1, .2 * fl, .0036, [i, i * .92, i * .84, 0], 0], [x, y, 1, 0, .035, .035, [i * .5, i * .4, i * .34, 0], 0]]); }
    if (h > T.wind) { if (u > spat) { spit(spat, u); spat = u; } sparks(h > T.cut && h < T.hold ? dt * .3 : dt); }
    gl.disable(gl.BLEND); resolve(MA);
    // halo : on descend, puis on remonte
    let src = MA; B.forEach((t, i) => { blit(down, t, (s) => { bind(0, src.t, s.uI); gl.uniform2f(s.uT, 1 / src.w, 1 / src.h); gl.uniform1f(s.uCut, i ? 0 : .75); }); src = t; });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); for (let i = B.length - 1; i > 0; i--) blit(up, B[i - 1], (s) => { bind(0, B[i].t, s.uI); gl.uniform2f(s.uT, .5 / B[i].w, .5 / B[i].h); gl.uniform1f(s.uW, .92); }); gl.disable(gl.BLEND);
    blit(grade, null, (s) => { bind(0, MA.t, s.uI); bind(1, B[0].t, s.uB); bind(2, rawNoise, s.uN); gl.uniform1f(s.uA, A); gl.uniform1f(s.uTime, now); gl.uniform1f(s.uV, 1 - open); gl.uniform1f(s.uCA, h > T.wind ? .011 * exp(-max(0, h - T.cut) * 8) * hold : 0); gl.uniform1f(s.uFl, h > T.cut - .02 ? .16 * exp(-max(0, h - T.cut) * 22) : 0); });
    return { h, open };
  }
  const tm = mesh([3, 3], new Float32Array(44 * 12), gl.DYNAMIC_DRAW);
  function frame(ms) {
    if (over) return;
    if (!last) { t0 = ms; last = ms; } const raw = (ms - last) / 1000, dt = min(raw, .05); if (raw > .05) t0 += (raw - .05) * 1000; last = ms; now = (ms - t0) / 1000;
    // appareil lent : on baisse la définition pendant que l'écran est encore sombre, jamais la fluidité
    if (!X.test && hit < 0 && ++seen > 5) { slow = slow ? mix(slow, raw, .18) : raw; if (slow > .0205 && scale > .55 && seen > 16) { scale *= .8; seen = 0; slow = 0; size(); } }
    if (!X.test) { late = raw > .11 && raw < 4 ? late + 1 : 0; if (late > 7) return quit(); } // vraiment trop faible : on ouvre la page sans insister
    if (hit < 0 && now > (X.auto || 5)) strike();
    for (const i of [0, 1]) { const o = soft[i]; if (hit < 0) soft[i] += (mouse[i] - soft[i]) * (1 - exp(-5 * dt)); vel[i] = mix(vel[i], clamp((soft[i] - o) / (dt || 1) * .16, -1, 1), .12); }
    const { h, open } = draw(dt); if (open > 0) root.classList.add("epee-open"); if (h > T.open + .3) return quit();
    requestAnimationFrame(frame);
  }

  /* ================= entrées du visiteur ================= */
  const at = (e) => [(e.clientX / innerWidth * 2 - 1) * (innerWidth / innerHeight), 1 - e.clientY / innerHeight * 2];
  let press = null;
  const skip = Object.assign(document.createElement("button"), { type: "button", className: "epee-skip", textContent: X.skip || "Skip" });
  const key = (e) => { if (e.key === "Escape") quit(); else if (["Enter", " "].includes(e.key) && e.target !== skip) { e.preventDefault(); strike(); } };
  box.className = "epee-box"; box.setAttribute("popover", "manual"); box.setAttribute("role", "dialog"); box.setAttribute("aria-label", X.hint || "Phantom Blade Zero");
  const hint = Object.assign(document.createElement("p"), { className: "epee-hint", textContent: X.hint || "" });
  cv.setAttribute("aria-hidden", "true"); box.append(cv, hint, skip); skip.addEventListener("click", quit);
  cv.addEventListener("pointermove", (e) => { mouse[0] = clamp(e.clientX / innerWidth * 2 - 1, -1, 1); mouse[1] = clamp(1 - e.clientY / innerHeight * 2, -1, 1); if (press) { const p = at(e); if (hypot(p[0] - press[0], p[1] - press[1]) > .5) { strike(press, p); press = null; } } });
  cv.addEventListener("pointerdown", (e) => { press = at(e); try { cv.setPointerCapture(e.pointerId); } catch (_) {} });
  cv.addEventListener("pointerup", (e) => { if (press) strike(press, at(e)); press = null; });
  cv.addEventListener("wheel", (e) => { e.preventDefault(); strike(); }, { passive: false });
  cv.addEventListener("webglcontextlost", quit); addEventListener("keydown", key);
  const ready = () => new Promise((ok) => { const f = () => (!PAR || progs.every((o) => gl.getProgramParameter(o.p, PAR.COMPLETION_STATUS_KHR)) ? ok() : setTimeout(f, 12)); f(); });
  const go = async () => {
    try {
      await ready(); if (over) return; link(); gl.clearColor(0, 0, 0, 0);
      const bake = (p, w, h, o) => { const t = target(w, h, { hdr: false, mip: true, ...o }); blit(p, t, (u) => bind(0, rawNoise, u.uN)); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.generateMipmap(gl.TEXTURE_2D); return t.t; };
      gl.disable(gl.BLEND); smokeT = bake(bakeSmoke, 512, 512, { wrap: true }); sunT = bake(bakeSun, 1024, 1024); landT = bake(bakeLand, 2048, 512, { wrap: true });
      document.body.append(box); if (box.showPopover) box.showPopover(); size(); addEventListener("resize", size);
      draw(0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); RIB.forEach((r) => (r.p = null)); // première image à blanc : plus aucun à-coup ensuite
      requestAnimationFrame(frame); setTimeout(() => { if (!document.hidden && !X.test) quit(); }, 12000);
    } catch (e) { console.warn(e); quit(); }
  };
  const font = document.fonts ? Promise.race([document.fonts.load('80px "Marcellus SC"', "Phantom"), new Promise((r) => setTimeout(r, 700))]) : Promise.resolve();
  font.then(go, go);
})();
