// Pages « A vs B » : uniquement les duels que des joueurs ont vraiment cherchés sur Google (Search Console, déc. 2026).
// Anglais et français ; les autres langues gardent le comparateur du planner.
export const DUELS = [
  ["jagged-steel", "tianxuan-bronze-sword"], ["wild-oriole-sword", "jagged-steel"], ["blazing-edge", "armybreaker"],
  ["sanguine", "sanguine-twin"], ["wild-oriole-sword", "soft-snake-sword"], ["sanguine-reach", "sanguine-twin"],
  ["dread-axe", "iron-gauntlets"], ["scarlet-wraithblade", "outlaw-warblade"], ["infernal-rouge", "shadowless-edge"],
  ["freezing-chaos", "infernal-rouge"], ["crescent-blade", "armybreaker"], ["scarlet-wraithblade", "jagged-steel"],
];
export const DUEL_LANGS = ["en", "fr"];
export const duelRel = ([a, b]) => `compare/${a}-vs-${b}/index.html`;
export const duelsOf = (id) => DUELS.filter((d) => d.includes(id));

const TX = {
  en: {
    title: "{a} vs {b}: Which Is Better? | Phantom Blade Zero", h1: "{a} vs {b}", kicker: "Weapon comparison", crumb: "Comparison",
    pick: "Pick {n} if…", side: "Side by side", how: "How to get them", more: "Other comparisons", open: "Compare them in the planner", page: "{n}: full page and build",
    same: "{a} and {b} deal the same damage at max level ({x}).", hit: "{w} hits harder: {x} damage at max level against {y} for {l} (+{p}%).",
    dmg: "you want raw damage: {x} at max level, {p}% more", gbOnly: "you want to break guards: {l} has no guard break stat", gb: "you want to break guards faster: {x} guard break at max level against {y}",
    stOnly: "you like status effects{s}: {l} has no status stat", st: "you want status effects to build faster: {x} at max level against {y}",
    early: "you need it soon: you can own it earlier in the story ({z})", unb: "you want a Power Surge that can't be blocked ({s})", temper: "you plan to Soul Temper it into {t}, which reaches {x} damage at max level",
    direct: "you'd rather skip Soul Tempering: you get it directly, with no materials to spend", hand: { "One-Handed": "you prefer one-handed swords", "Dual-Wield": "you prefer dual blades", "Two-Handed": "you prefer two-handed weapons" },
    none: "you prefer its moves. On paper it has no clear advantage over {l}",
    rows: { type: "Type", tier: "Tier", d1: "Damage, level 1", dm: "Damage, max level", gm: "Guard break, max level", sm: "Status effects, max level", surge: "Power Surge", eff: "Status effect", stage: "Available" },
    unk: "not confirmed", note: "This compares stats, drop locations and skills. It can't measure speed or feel, so try both before spending rare materials.",
  },
  fr: {
    title: "{a} ou {b} : laquelle choisir ? | Phantom Blade Zero", h1: "{a} ou {b} ?", kicker: "Comparaison d'armes", crumb: "Comparaison",
    pick: "Prends {n} si…", side: "Côte à côte", how: "Comment les obtenir", more: "Autres comparaisons", open: "Les comparer dans le planner", page: "{n} : fiche complète et build",
    same: "{a} et {b} font les mêmes dégâts au niveau max ({x}).", hit: "{w} tape plus fort : {x} de dégâts au niveau max contre {y} pour {l} (+{p} %).",
    dmg: "tu veux des dégâts bruts : {x} au niveau max, soit {p} % de plus", gbOnly: "tu veux casser les gardes : {l} n'a pas de stat de brise-garde", gb: "tu veux casser les gardes plus vite : {x} de brise-garde au niveau max contre {y}",
    stOnly: "tu aimes les altérations{s} : {l} n'a pas de stat d'altération", st: "tu veux déclencher les altérations plus vite : {x} au niveau max contre {y}",
    early: "tu en as besoin vite : elle s'obtient plus tôt dans l'histoire ({z})", unb: "tu veux un Power Surge imparable ({s})", temper: "tu comptes la tremper (Soul Temper) en {t}, qui monte à {x} de dégâts au niveau max",
    direct: "tu veux éviter la trempe (Soul Temper) : elle s'obtient directement, sans matériaux", hand: { "One-Handed": "tu préfères jouer à une main", "Dual-Wield": "tu préfères jouer avec deux lames", "Two-Handed": "tu préfères les armes à deux mains" },
    none: "tu préfères ses coups. Sur le papier, elle n'a pas d'avantage net sur {l}",
    rows: { type: "Type", tier: "Rang", d1: "Dégâts, niveau 1", dm: "Dégâts, niveau max", gm: "Brise-garde, niveau max", sm: "Altérations, niveau max", surge: "Power Surge", eff: "Altération", stage: "Disponible" },
    unk: "non confirmé", note: "On compare ici les stats, les emplacements et les compétences. La vitesse et les sensations ne se mesurent pas : essaie les deux avant de dépenser des matériaux rares.",
  },
};

export function duelPage({ g, T, L, lang, duel, base, P, DETAILS, tiers, obtain, esc, fill, nb }) {
  const X = nb(TX[lang]), [A, B] = duel.map((id) => L.byId[id]), F = L.fmt, ST = { early: 0, mid: 1, late: 2 };
  const D = (o) => DETAILS[o.id] || {}, m = (o, s) => o.stats.max[s], pct = (x, y) => Math.round((x / y - 1) * 100);
  const names = { a: A.name, b: B.name };
  const temperTo = (o) => g.items.find((x) => x.temperOf === o.id);
  const reasons = (o, r) => {
    const out = [], l = r.name;
    if (m(o, "damage") && m(r, "damage") && pct(m(o, "damage"), m(r, "damage")) >= 1) out.push(fill(X.dmg, { x: F(m(o, "damage")), p: pct(m(o, "damage"), m(r, "damage")) }));
    const known = (q) => m(q, "guardBreak") != null || m(q, "status") != null;
    if (m(o, "guardBreak") != null && known(r)) { if (m(r, "guardBreak") == null) out.push(fill(X.gbOnly, { l })); else if (m(o, "guardBreak") > m(r, "guardBreak")) out.push(fill(X.gb, { x: F(m(o, "guardBreak")), y: F(m(r, "guardBreak")) })); }
    if (m(o, "status") != null && known(r)) { if (m(r, "status") == null) out.push(fill(X.stOnly, { l, s: D(o).status ? ` (${D(o).status})` : "" })); else if (m(o, "status") > m(r, "status")) out.push(fill(X.st, { x: F(m(o, "status")), y: F(m(r, "status")) })); }
    if (o.stage && r.stage && ST[o.stage] < ST[r.stage]) out.push(fill(X.early, { z: o.zone || T.stages[o.stage] }));
    if (D(o).unblockable && D(r).surge && !D(r).unblockable) out.push(fill(X.unb, { s: D(o).surge }));
    const t = temperTo(o); if (t && m(t, "damage")) out.push(fill(X.temper, { t: t.name, x: F(m(t, "damage")) }));
    if (r.temperOf && !o.temperOf) out.push(X.direct);
    if (!out.length && o.type !== r.type && X.hand[o.type]) out.push(X.hand[o.type]);
    return out.length ? out : [fill(X.none, { l })];
  };
  const [w, l] = m(A, "damage") >= m(B, "damage") ? [A, B] : [B, A];
  const lead = m(w, "damage") === m(l, "damage") ? fill(X.same, { ...names, x: F(m(w, "damage")) }) : fill(X.hit, { w: w.name, l: l.name, x: F(m(w, "damage")), y: F(m(l, "damage")), p: pct(m(w, "damage"), m(l, "damage")) });
  const ra = reasons(A, B), rb = reasons(B, A), href = (o) => `${base}${P}weapons/${o.id}/index.html`;
  const row = (k, f, num) => { const [x, y] = [f(A), f(B)]; if (x == null && y == null) return ""; return `<tr><th scope="row">${esc(X.rows[k])}</th>${[[x, y], [y, x]].map(([v, o]) => `<td class="${num ? "num" : ""}${num && v != null && (o == null || v > o) ? " win" : ""}">${v == null ? "–" : esc(num ? F(v) : v)}</td>`).join("")}</tr>`; };
  const top = (o) => `<a class="duel-w" href="${href(o)}"><img src="${base}assets/weapons/${o.image}" alt="${esc(o.name)}"><b>${esc(o.name)}</b></a>`;
  const body = (rest) => `<section class="band ghead"><div class="inner"><span class="kicker">${esc(X.kicker)}</span><h1>${esc(fill(X.h1, names))}</h1><p>${esc(lead)}</p></div></section>
<section class="wsec band"><div class="inner duel-pick">${[[A, ra], [B, rb]].map(([o, r]) => `<div>${top(o)}<h2>${esc(fill(X.pick, { n: o.name }))}</h2><ul class="advice">${r.map((x) => `<li>${esc(x)}.</li>`).join("")}</ul></div>`).join("")}</div></section>
<section class="wsec band"><div class="inner"><h2>${esc(X.side)}</h2><div class="tscroll"><table class="stat-table duel-table"><thead><tr><td></td><th scope="col">${esc(A.name)}</th><th scope="col">${esc(B.name)}</th></tr></thead><tbody>
${row("type", (o) => T.types[o.type])}${row("tier", (o) => tiers[o.id])}${row("d1", (o) => o.stats.base.damage, 1)}${row("dm", (o) => m(o, "damage"), 1)}${row("gm", (o) => m(o, "guardBreak"), 1)}${row("sm", (o) => m(o, "status"), 1)}${row("stage", (o) => (o.zone ? `${T.stages[o.stage]} · ${o.zone}` : o.stage ? T.stages[o.stage] : null))}${row("surge", (o) => D(o).surge)}${row("eff", (o) => D(o).status)}
</tbody></table></div><p class="trust">${esc(X.note)}</p><div class="equip"><a class="btn" href="${base}${P}index.html#vs=${A.id},${B.id}">${esc(X.open)}</a></div></div></section>
<section class="wsec band"><div class="inner"><h2>${esc(X.how)}</h2>${[A, B].map((o) => `<h3>${esc(o.name)}</h3><p>${esc(obtain(o) || X.unk)}</p>`).join("")}<p class="guide-links">${[A, B].map((o) => `<a href="${href(o)}">${esc(fill(X.page, { n: o.name }))}</a>`).join(" · ")}</p></div></section>
<section class="wsec band"><div class="inner"><h2>${esc(X.more)}</h2><p class="guide-links">${rest}</p></div></section>`;
  const near = [...DUELS].filter((d) => d !== duel).sort((x, y) => y.some((i) => duel.includes(i)) - x.some((i) => duel.includes(i))).slice(0, 6);
  const rest = near.map((d) => `<a href="${base}${P}${duelRel(d)}">${esc(fill(X.h1, { a: L.byId[d[0]].name, b: L.byId[d[1]].name }))}</a>`).join(" · ");
  return { title: fill(X.title, names), desc: `${lead} ${fill(X.pick, { n: A.name })} ${ra[0]}. ${fill(X.pick, { n: B.name })} ${rb[0]}.`.replace(/…/g, ""), crumb: fill(X.h1, names), html: body(rest) };
}
export const duelName = (T, L, [a, b]) => (T.lang.code === "fr" ? `${L.byId[a].name} ou ${L.byId[b].name} ?` : `${L.byId[a].name} vs ${L.byId[b].name}`);
