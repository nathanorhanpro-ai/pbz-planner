(() => {
  const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const loc = document.documentElement.lang, num = (n) => (Math.round(n * 10) / 10).toLocaleString(loc);
  const clamp = (n, m) => Math.max(0, Math.min(m, Math.trunc(+n) || 0));
  // B : le build affiché. v = points par vertu, w = arme, a = arts de cette arme, s = sorts [vertu, index], b = [principale, secondaire]
  const blank = () => ({ v: Object.fromEntries(C.vk.map((k) => [k, 0])), w: -1, a: [], s: [], b: [-1, -1] });
  let B = blank(), phase = C.A[0].p;
  const starter = (i) => { const a = C.A[i]; phase = a.p; B = { v: Object.fromEntries(C.vk.map((k, j) => [k, a.v[j]])), w: a.w, a: [], s: a.s.map((n) => { const k = C.vk.find((k) => C.s[k].includes(n)); return [k, C.s[k].indexOf(n)]; }), b: [a.b, -1] }; };

  const pack = () => "#b=" + [C.vk.map((k) => B.v[k]).join("."), B.w, B.a.join("."), B.s.map(([k, i]) => C.vk.indexOf(k) + "" + i).join("."), B.b.join(".")].join("_");
  const unpack = (h) => {
    const old = h.match(/^#V-([\d-]+)$/), m = h.match(/^#b=([\d.]+)_(-?\d+)_([\d.]*)_([\d.]*)_(-?\d)\.(-?\d)$/);
    if (!old && !m) return false;
    B = blank(); (old || m)[1].split(old ? "-" : ".").forEach((n, i) => { if (C.vk[i]) B.v[C.vk[i]] = clamp(n, 99); });
    if (m) {
      if (C.w[+m[2]]) { B.w = +m[2]; B.a = [...new Set(m[3].split(".").filter(Boolean).map(Number))].filter((i) => C.w[B.w].a[i]).slice(0, C.cap); }
      B.s = [...new Set(m[4].split(".").filter(Boolean))].map((x) => [C.vk[+x[0]], +x.slice(1)]).filter(([k, i]) => k && C.s[k][i]).slice(0, C.cap);
      B.b = [+m[5], +m[6]].map((i) => (C.b[i] ? i : -1)); if (B.b[0] === B.b[1]) B.b[1] = -1;
    }
    phase = lead() || phase; return true;
  };
  const total = () => C.vk.reduce((t, k) => t + B.v[k], 0);
  const lead = () => { const k = C.vk.reduce((a, b) => (B.v[b] > B.v[a] ? b : a)); return B.v[k] ? k : null; };
  const bonuses = () => C.vk.flatMap((k) => C.fx[k].map(([s, per, u]) => [C.lab[s], per * B.v[k], u])).filter((x) => x[1]).map(([n, x, u]) => [n, (x > 0 ? "+" : "−") + num(Math.abs(x)) + (u && loc.startsWith("fr") ? "\u00a0" : "") + u]);
  const title = () => [lead() && C.vn[lead()], C.w[B.w] && C.w[B.w].n].filter(Boolean).join(" · ") || "—";
  const parts = () => [[C.t.arts, B.a.map((i) => C.w[B.w].a[i])], [C.t.spells, B.s.map(([k, i]) => C.s[k][i])], [C.t.beasts, B.b.filter((i) => i >= 0).map((i) => C.b[i].n)]];

  function draw(save = true) {
    const top = lead(), tot = total(), mx = Math.max(10, ...C.vk.map((k) => B.v[k]));
    document.body.className = "ph-" + (top || phase);
    $("#total").textContent = tot;
    for (const k of C.vk) { $(`[data-val=${k}]`).textContent = B.v[k]; $(`[data-r=${k}]`).value = B.v[k]; $(`.node[data-v=${k}]`).style.setProperty("--p", B.v[k] / mx); }
    $$(".node").forEach((n) => n.setAttribute("aria-pressed", n.dataset.v === phase));
    $$(".phase").forEach((p) => (p.hidden = p.dataset.p !== phase));
    $$("[data-w]").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.w === B.w));
    $$("[data-aw]").forEach((d) => (d.hidden = +d.dataset.aw !== B.w));
    $$("[data-g]").forEach((b) => { const g = b.dataset.g, i = +b.dataset.i, art = g[0] === "a", on = art ? +g.slice(1) === B.w && B.a.includes(i) : B.s.some(([k, j]) => k === g.slice(1) && j === i); b.setAttribute("aria-pressed", on); b.disabled = !on && (art ? B.a : B.s).length >= C.cap; });
    $$("[data-b]").forEach((b) => b.setAttribute("aria-pressed", B.b[+b.dataset.b] === +b.dataset.i));
    const c = $("#card"); c.textContent = "";
    if (top) { const g = el("span", "gly big", C.gly[top]); g.lang = "zh"; g.setAttribute("aria-hidden", "true"); c.append(g); }
    c.append(el("h2", "", title()));
    const sp = el("p", "split"); for (const k of C.cyc) { const s = el("span", "ph-" + k); s.style.flexGrow = B.v[k]; if (B.v[k]) s.title = C.vn[k] + " " + B.v[k]; sp.append(s); } if (tot) c.append(sp);
    for (const [q, [h, l]] of parts().entries()) if (l.length) { const p = el("p", "line"); p.append(el("span", "", h)); l.forEach((n, i) => { const x = el("button", "drop", n); x.type = "button"; x.dataset.x = `${q}${i}`; x.setAttribute("aria-label", n + " ×"); p.append(x); }); c.append(p); }
    const bn = bonuses(); if (bn.length) { const d = el("dl"); for (const [n, x] of bn) { const r = el("div"); r.append(el("dt", "", n), el("dd", "num", x)); d.append(r); } c.append(d); } else c.append(el("p", "line", C.t.empty));
    $("#dock-t").textContent = title() + (tot ? " · " + tot : "");
    if (save) history.replaceState(null, "", tot || B.w >= 0 || B.s.length ? pack() : location.pathname);
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
    if (d.x) { const i = +d.x[1]; if (d.x[0] === "0") B.a.splice(i, 1); else if (d.x[0] === "1") B.s.splice(i, 1); else B.b[B.b.map((n, j) => (n >= 0 ? j : -1)).filter((j) => j >= 0)[i]] = -1; }
    else if (d.a) starter(+d.a);
    else if (d.v) phase = d.v;
    else if (d.k) B.v[d.k] = clamp(B.v[d.k] + +d.d, 99);
    else if (d.w) { if (B.w !== +d.w) { B.w = +d.w; B.a = []; } }
    else if (d.g) { const i = +d.i; if (d.g[0] === "a") B.a = B.a.includes(i) ? B.a.filter((x) => x !== i) : [...B.a, i]; else { const k = d.g.slice(1), n = B.s.filter(([q, j]) => q !== k || j !== i); B.s = n.length < B.s.length ? n : [...B.s, [k, i]]; } }
    else if (d.b) { const s = +d.b, i = +d.i; if (B.b[1 - s] === i) B.b[1 - s] = -1; B.b[s] = B.b[s] === i ? -1 : i; }
    else if (b.id === "reset") B = blank();
    else if (b.id === "share") { navigator.clipboard?.writeText(location.href).then(() => { b.textContent = C.t.copied; setTimeout(() => (b.textContent = C.t.share), 1800); }, () => {}); return; }
    else if (b.id === "img") return image();
    else return;
    draw();
  });
  $$("[data-r]").forEach((r) => r.addEventListener("input", () => { B.v[r.dataset.r] = clamp(r.value, 99); draw(); }));
  addEventListener("hashchange", () => { if (unpack(location.hash)) draw(false); });

  // Image du build, pour Reddit ou Discord : dessinée dans le navigateur, rien n'est envoyé.
  async function image() {
    await document.fonts.ready; const W = 1200, H = 720, c = el("canvas"), g = c.getContext("2d"); c.width = W; c.height = H;
    const hue = getComputedStyle(document.body).getPropertyValue("--c").trim(), F = '"Bellefair","Hiragino Mincho ProN","Noto Serif CJK SC",Georgia,serif';
    g.fillStyle = "#070808"; g.fillRect(0, 0, W, H);
    if (lead()) { g.globalAlpha = 0.2; g.fillStyle = hue; g.font = '700 520px "Shippori Glyphs",serif'; g.textAlign = "right"; g.fillText(C.gly[lead()], W - 30, 520); g.globalAlpha = 1; g.textAlign = "left"; }
    const fit = (t, x, y, s, w, col) => { g.fillStyle = col; do g.font = s-- + "px " + F; while (g.measureText(t).width > w && s > 14); g.fillText(t, x, y); };
    fit(title(), 70, 125, 66, 1060, "#efe9df"); g.fillStyle = hue; g.fillRect(70, 152, 120, 3);
    let y = 215; for (const [h, l] of [[C.t.points, C.vk.map((k) => C.vn[k] + " " + B.v[k])], ...parts()]) if (l.length) { fit(h, 70, y, 21, 600, "#b99a80"); fit(l.join(", "), 70, y + 33, 29, 1060, "#efe9df"); y += 84; }
    bonuses().slice(0, 9).forEach(([n, x], i) => fit(x + "  " + n, 70 + (i % 3) * 360, y + 8 + Math.floor(i / 3) * 34, 23, 340, "#cfc7ba"));
    fit("inkbuilds.com/wo-long-2", 70, H - 32, 22, 600, "#a39a8e");
    c.toBlob((b) => { const a = el("a"); a.href = URL.createObjectURL(b); a.download = "wo-long-2-build.png"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); });
  }

  if (!unpack(location.hash)) starter(0);
  draw(false);
  const left = Math.ceil((new Date(C.release + "T00:00:00") - Date.now()) / 864e5); $("#days").textContent = " · " + (left > 0 ? C.t.inDays.replace("{n}", left) : C.t.out);
  new IntersectionObserver(([x]) => $("#dock").classList.toggle("off", x.isIntersecting || x.boundingClientRect.top < 0)).observe($("#sheet"));

  // Braises : elles prennent la couleur de la vertu dominante du build.
  const cv = $("#embers"), g = cv.getContext("2d"); if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let W, H, col = [208, 88, 47], P = [];
  const size = () => { const d = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); };
  const mk = (y) => ({ x: Math.random() * W, y, r: 0.5 + Math.random() ** 3 * 2.2, vy: 0.2 + Math.random() * 0.7, s: Math.random() * 6.3 });
  size(); addEventListener("resize", size); for (let i = 0; i < (innerWidth < 700 ? 22 : 48); i++) P.push(mk(Math.random() * H));
  let id; const tick = (t) => {
    const h = getComputedStyle(document.body).getPropertyValue("--c").trim().slice(1), to = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); col = col.map((v, i) => v + (to[i] - v) * 0.03);
    g.clearRect(0, 0, W, H); g.fillStyle = `rgb(${col.map(Math.round)})`;
    for (const p of P) { p.y -= p.vy; p.x += Math.sin(t / 1500 + p.s) * 0.3; if (p.y < -8) Object.assign(p, mk(H + 8)); g.globalAlpha = (0.35 + 0.5 * Math.abs(Math.sin(t / 700 + p.s))) * Math.min(1, p.y / (H * 0.3) + 0.05); g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.3); g.fill(); }
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick); document.addEventListener("visibilitychange", () => { cancelAnimationFrame(id); if (!document.hidden) id = requestAnimationFrame(tick); });
})();
