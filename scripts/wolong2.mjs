// Page Wo Long 2 : composeur de build (vertus, arme, arts, sorts, bêtes) alimenté par data/wolong2/*.json.
export const GLY = { wood: "木", fire: "火", earth: "土", metal: "金", water: "水" };
const BG = { Qinglong: "龍", Baihu: "虎", Xuanwu: "龜" };
const WG = { "Straight Sabre": "劍", Spear: "槍", Glaive: "戟", Hammer: "錘", Staff: "棍", "Jointed Flails": "鞭" };
const CAP = 4;

export function wolongBody({ WL, W, T, lang, base, home, langs, faq, js, foot, esc, fill, json }) {
  const VK = Object.keys(WL.virtues), a0 = WL.archetypes[0];
  const wi = (n) => WL.weapons.findIndex((w) => w.type === n), bi = (n) => WL.beasts.findIndex((b) => b.name === n);
  const R = 36, N = WL.cycle.length, ang = (i) => -90 + (360 * i) / N;
  const pt = (a) => [50 + R * Math.cos((a * Math.PI) / 180), 50 + R * Math.sin((a * Math.PI) / 180)].map((x) => +x.toFixed(2));
  const arcs = WL.cycle.map((_, i) => { const [x1, y1] = pt(ang(i) + 21), [x2, y2] = pt(ang(i + 1) - 21); return `<path d="M${x1} ${y1} A${R} ${R} 0 0 1 ${x2} ${y2}" marker-end="url(#ah)"/>`; }).join("");
  const nodes = WL.cycle.map((k, i) => { const [x, y] = pt(ang(i)); return `<button type="button" class="node ph-${k}" style="left:${x}%;top:${y}%" data-v="${k}" aria-pressed="${k === a0.id}"><span class="gly" lang="zh" aria-hidden="true">${GLY[k]}</span><span class="vn">${esc(W.virtues[k])}</span><b class="num" data-val="${k}">${a0.v[k]}</b></button>`; }).join("");
  const sign = (x, u) => (x > 0 ? "+" : "−") + Math.abs(x).toLocaleString(T.lang.locale) + (u && lang === "fr" ? "\u00a0" : "") + u;
  const pick = (g, i, name, on) => `<li><button type="button" class="pick" data-g="${g}" data-i="${i}" aria-pressed="${on}">${esc(name)}</button></li>`;
  const cfg = { vk: VK, cyc: WL.cycle, fx: Object.fromEntries(VK.map((k) => [k, WL.virtues[k].effects])), lab: W.fx, vn: W.virtues, gly: GLY, cap: CAP, release: WL.release,
    w: WL.weapons.map((w) => ({ n: w.type, g: WG[w.type], a: w.arts })), s: WL.spells, b: WL.beasts.map((b) => ({ n: b.name, g: BG[b.name], p: b.phase })),
    A: WL.archetypes.map((a) => ({ v: VK.map((k) => a.v[k]), w: wi(a.weapon), s: a.spells, b: bi(a.beast), p: a.id })),
    t: { inDays: W.inDays, out: W.out, copied: W.copied, share: W.share, empty: W.empty, points: W.points, arts: W.arts, spells: W.tabS, beasts: W.tabB, weapon: W.tabW, bonus: W.bonus } };
  return `<header class="wl-head"><div class="wrap">
  <a class="wl-brand" href="${home}"><span class="seal" lang="zh" aria-hidden="true">臥龍</span><span>Wo Long 2 Build Planner<small>${esc(W.kicker)} · ${esc(T.site.fan)}</small></span></a>
  <details class="wl-langs"><summary>${lang.toUpperCase()}</summary><div>${langs}</div></details>
</div></header>
<div class="smoke" aria-hidden="true"><i></i><i></i></div><canvas id="embers" aria-hidden="true"></canvas>
<main class="wrap">
<div class="wl-hero">
  <h1>${esc(W.h1.replace("Wo Long 2", "Wo\u00a0Long\u00a02"))}</h1>
  <p>${esc(fill(W.outOn, { date: faq.date }))}<span id="days"></span></p>
</div>
<div class="starts" role="group" aria-label="${esc(W.startFrom)}"><span>${esc(W.startFrom)}</span>${WL.archetypes.map((a, i) => `<button type="button" class="ph-${a.id}" data-a="${i}" title="${esc(W.arch[a.id][1])}"><span class="gly" lang="zh" aria-hidden="true">${GLY[a.id]}</span>${esc(W.arch[a.id][0])}</button>`).join("")}</div>
<div class="bench">
<div class="picks">
  <section id="virtues" class="virt">
    <div class="wheel"><svg viewBox="0 0 100 100" aria-hidden="true"><defs><marker id="ah" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="4.5" markerHeight="4.5" orient="auto"><path d="M0 0L6 3L0 6z"/></marker></defs><g fill="none">${arcs}</g></svg>${nodes}<p class="core"><b class="num" id="total">0</b><span>${esc(W.points)}</span></p></div>
    <div class="phases">${VK.map((k) => { const n = WL.cycle[(WL.cycle.indexOf(k) + 1) % N]; return `<div class="phase ph-${k}" data-p="${k}"${k === a0.id ? "" : " hidden"}>
      <h2>${esc(W.virtues[k])}</h2><p class="beats">${esc(fill(W.beats, { a: W.virtues[k], b: W.virtues[n] }))}</p>
      <div class="dose"><button type="button" data-k="${k}" data-d="-1" aria-label="${esc(W.virtues[k])} −1">−</button><input type="range" min="0" max="99" value="${a0.v[k]}" data-r="${k}" aria-label="${esc(W.virtues[k])}"><button type="button" data-k="${k}" data-d="1" aria-label="${esc(W.virtues[k])} +1">+</button></div>
      <p class="gives">${esc(W.eachPoint)}${WL.virtues[k].effects.map(([s, x, u]) => `<span><b>${sign(x, u)}</b> ${esc(W.fx[s])}</span>`).join("")}</p>
      <h3>${esc(W.tabS)}</h3><ul class="list">${WL.spells[k].map((s, i) => pick("s" + k, i, s, a0.id === k && a0.spells.includes(s))).join("")}</ul></div>`; }).join("")}</div>
  </section>
  <section id="weapons">
    <h2>${esc(W.tabW)}</h2>
    <div class="rack">${WL.weapons.map((w, i) => `<button type="button" data-w="${i}" aria-pressed="${w.type === a0.weapon}"><span class="gly" lang="zh" aria-hidden="true">${WG[w.type] || "兵"}</span><span class="wn">${esc(w.type)}</span>${w.new ? `<em>${esc(W.newTag)}</em>` : ""}</button>`).join("")}</div>
    ${WL.weapons.map((w, i) => `<div class="arts" data-aw="${i}"${w.type === a0.weapon ? "" : " hidden"}><h3>${esc(W.arts)} · ${esc(w.type)}</h3><ul class="list">${w.arts.map((x, j) => pick("a" + i, j, x, false)).join("")}</ul></div>`).join("\n    ")}
  </section>
  <section id="beasts">
    <h2>${esc(W.bH)}</h2>
    <div class="beasts">${WL.beasts.map((b, i) => `<div class="ph-${b.phase}"><span class="gly" lang="zh" aria-hidden="true">${BG[b.name] || GLY[b.phase]}</span><div><h3>${esc(b.name)}</h3><p>${esc(W.virtues[b.phase])} · ${esc(fill(W.boosts, { insight: b.insight }))}</p><button type="button" class="pick" data-b="0" data-i="${i}" aria-pressed="false">${esc(W.primary)}</button><button type="button" class="pick" data-b="1" data-i="${i}" aria-pressed="false">${esc(W.secondary)}</button></div></div>`).join("")}</div>
  </section>
</div>
<aside class="sheet" id="sheet" aria-label="${esc(W.yourBuild)}">
  <div id="card" aria-live="polite"></div>
  <div class="acts"><button type="button" class="go" id="share">${esc(W.share)}</button><button type="button" id="img">${esc(W.saveImg)}</button><button type="button" id="reset">${esc(W.reset)}</button></div>
  <p class="fine">${esc(W.note)} ${esc(W.capNote)}</p>
</aside>
</div>
<div class="after">
  <section><h2>${esc(W.sinceH)}</h2><ul class="plain">${W.since.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><p class="fine"><a href="${esc(WL.sources[1][1])}" rel="noopener" target="_blank">${esc(WL.sources[1][0])}</a></p>
  <h2>${esc(W.nwH)}</h2><ul class="plain">${W.nw.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></section>
  <section id="faq"><h2>${esc(W.faqH)}</h2><dl>${faq.list.map(([q, a]) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join("")}</dl></section>
</div>
</main>
<a class="dock" id="dock" href="#sheet"><span id="dock-t"></span><b>${esc(W.seeBuild)}</b></a>
<footer class="wl-foot"><div class="wrap"><p>${esc(W.sources)} : ${WL.sources.map(([n, u]) => (u ? `<a href="${esc(u)}" rel="noopener" target="_blank">${esc(n)}</a>` : esc(n))).join(", ")}</p><p>${esc(W.disclaimer)}</p><p>${foot}</p></div></footer>
<script>const C=${json(cfg)};
${js}</script>`;
}
