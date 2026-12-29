import { createHash } from "node:crypto";
// Génère le site statique : planner + une page par arme, en anglais (racine) et en français (/fr/).
// Usage : node scripts/build.mjs
//   dist/<jeu>/            site complet prêt à déployer (avec sitemap.xml et robots.txt)
//   dist/preview/          même site, avec index.html en fragment pour l'aperçu Artifact
import { DUELS, DUEL_LANGS, duelRel, duelsOf, duelPage, duelName } from "./compare.mjs";
import { wolongBody } from "./wolong2.mjs";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, cpSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const CHANGELOG = JSON.parse(read("data/changelog.json")), COMMUNITY = JSON.parse(read("data/community.json")), CSS = read("src/style.css"), PLANNER = read("src/planner.html"), LOGIC = read("src/logic.js");
const SITE = JSON.parse(read("data/site.json"));
const DETAILS = existsSync(join(root, "data/weapon-details-2026-11-19.json")) ? JSON.parse(read("data/weapon-details-2026-11-19.json")).weapons : {};
const TIPS = JSON.parse(read("data/tips.json"));
// Conseils de jeu (anglais et français) sur les armes les plus cherchées, avec les guides qui les ont inspirés.
const tipsHtml = (T, it) => {
  const t = TIPS.tips[it.id], fr = T.lang.code === "fr", xs = t && t[T.lang.code];
  if (!xs) return "";
  return `<section class="wsec band"><div class="inner"><h2>${fr ? "Comment utiliser" : "How to use"} ${esc(it.name)}</h2><ul class="advice tips">${xs.map((x) => `<li>${esc(fr ? frNb(x) : x)}</li>`).join("")}</ul><p class="trust">${fr ? "D'après" : "Based on"} ${t.src.map((k) => TIPS.sources[k]).map(([n, u]) => `<a href="${esc(u)}" rel="noopener" target="_blank">${esc(n)}</a>`).join(", ")}.</p></div></section>\n`;
};
const FX30 = existsSync(join(root, "data/fextralife-2026-11-11.json")) ? JSON.parse(read("data/fextralife-2026-11-11.json")).weapons : {};
// Sur Vercel, l'adresse de production est fournie au build : pas besoin de la coder en dur.
if (!SITE.siteUrl && process.env.VERCEL_PROJECT_PRODUCTION_URL) SITE.siteUrl = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
if (!SITE.siteUrl && process.env.CF_PAGES && SITE.pagesUrl) SITE.siteUrl = SITE.pagesUrl; // Cloudflare Pages : adresse de production fixe
// Mesure d'audience sans cookie selon l'hébergeur : Vercel Web Analytics, ou Cloudflare Web Analytics (jeton dans site.json).
const ANALYTICS = process.env.CF_PAGES
  ? (SITE.cfBeacon ? `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${SITE.cfBeacon}"}'></script>\n` : "")
  : `<script>window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };</script>\n<script defer src="/_vercel/insights/script.js"></script>\n`;
// AdSense : le script affiche aussi le message de consentement configuré dans AdSense (Confidentialité et messages).
const ADS = process.env.CF_PAGES && SITE.adsense ? `<meta name="google-adsense-account" content="${SITE.adsense}">\n<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${SITE.adsense}" crossorigin="anonymous"></script>\n` : "";
const ORDER = ["en", "fr", "zh", "zh-tw", "ja", "ko", "de", "es", "pt", "ru", "th", "vi"];
// Typographie française : espace insécable avant ? ! : ; » et après «, sinon le signe part seul à la ligne sur mobile.
const frNb = (o) => typeof o === "string" ? o.replace(/ ([?!:;»])/g, "\u00a0$1").replace(/« /g, "«\u00a0") : Array.isArray(o) ? o.map(frNb) : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, frNb(v)])) : o;
const LANGS = Object.fromEntries(ORDER.filter((c) => existsSync(join(root, `src/locales/${c}.json`))).map((c) => [c, JSON.parse(read(`src/locales/${c}.json`))]));
if (LANGS.fr) LANGS.fr = frNb(LANGS.fr);
const PREFIX = Object.fromEntries(Object.keys(LANGS).map((c) => [c, c === "en" ? "" : `${c}/`]));
new Function(LOGIC)();
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fill = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k] ?? "");
const json = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
const sub0 = (g, s) => s.replaceAll("{{VERSION}}", esc(g.version)).replaceAll("{{UPDATED}}", esc(g.updated));
const depthBase = (path) => "../".repeat(path.split("/").length - 1);

function validate(g) {
  const errs = [], ids = new Set();
  for (const it of g.items) {
    if (ids.has(it.id)) errs.push(`id en double : ${it.id}`);
    ids.add(it.id);
    if (!g.kinds.includes(it.kind)) errs.push(`${it.id} : catégorie inconnue`);
    for (const l of g.levels) for (const s of g.stats) { const v = it.stats[l]?.[s]; if (v != null && !Number.isFinite(v)) errs.push(`${it.id} : ${l}.${s} invalide`); }
    for (const T of Object.values(LANGS)) if (!T.types[it.type]) errs.push(`${it.id} : type sans traduction ${it.type}`);
  }
  if (errs.length) throw new Error(errs.join("\n"));
}

const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='12' fill='%230b0b0d'/%3E%3Cpath d='M32 6 L40 32 L32 58 L24 32 Z' fill='%23c0313a'/%3E%3Cpath d='M32 6 L32 58' stroke='%23c9a45c' stroke-width='2'/%3E%3C/svg%3E";
// Entrée à l'épée (accueil du planner) : une fois par jour et par visiteur, toujours depuis /games/. Jamais sur un lien de build partagé,
// ni si le visiteur a demandé moins d'animations ou économise ses données. Pour la revoir : ajouter #sword à l'adresse.
const EPEE = read("src/epee.js"), EPEE_FILE = `assets/epee.${createHash("sha1").update(EPEE).digest("hex").slice(0, 8)}.js`;
const intro = (T, base) => `<style>
html.epee { overflow: hidden; } html.epee-open { overflow: auto; }
html.epee:not(.epee-open)::after { content: ""; position: fixed; inset: 0; z-index: 2147483647; background: #050506; }
.epee-box { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: none; overflow: hidden; color: var(--ink); }
.epee-box canvas { width: 100%; height: 100%; display: block; touch-action: none; cursor: none; }
.epee-hint { position: absolute; left: 0; right: 0; bottom: max(14px, env(safe-area-inset-bottom)); margin: 0; text-align: center; font-size: 14px; letter-spacing: .12em; color: #cfc8bb; pointer-events: none; opacity: 0; animation: epee-in .8s 1.5s forwards; }
.epee-hint:lang(th) { letter-spacing: 0; }
.epee-skip { position: absolute; top: max(12px, env(safe-area-inset-top)); right: max(12px, env(safe-area-inset-right)); min-height: 44px; padding: 0 16px; border: 0; background: none; color: #cfc8bb; font-size: 14px; cursor: pointer; }
.epee-skip:hover { color: #fff; } .epee-box.go .epee-hint, .epee-box.go .epee-skip { visibility: hidden; }
@keyframes epee-in { to { opacity: 1; } }
</style>
<script>(() => { try {
  const force = location.hash === "#sword", ref = document.referrer.split(/[?#]/)[0], here = ref.startsWith(location.origin + "/"), hub = here && /\\/games\\/(index\\.html)?$/.test(ref), K = "pbz-epee";
  const nav = (performance.getEntriesByType("navigation")[0] || {}).type;
  if (!force) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || (navigator.connection || {}).saveData || location.hash || /[?&]vs=/.test(location.search) || nav === "back_forward" || (here && !hub)) return;
    if (!(hub && nav === "navigate") && Date.now() - (+localStorage.getItem(K) || 0) < 864e5) return;
  }
  localStorage.setItem(K, Date.now());
  const h = document.documentElement, s = document.createElement("script"), off = () => h.classList.remove("epee");
  h.classList.add("epee"); window.EPEE = { hint: ${JSON.stringify(T.ui.epee[0])}, skip: ${JSON.stringify(T.ui.epee[1])} };
  s.src = "${base}${EPEE_FILE}"; s.onerror = off; document.head.append(s); setTimeout(() => { if (!window.EPEE.on) { window.EPEE.late = true; off(); } }, 3000);
} catch (_) { document.documentElement.classList.remove("epee"); } })();</script>
`;
// Polices hébergées sur le site (OFL) : pas d'appel à Google Fonts.
const FONT_FACES = read("src/fonts.css");
const fontCss = (base) => `<style>\n${FONT_FACES.replaceAll("%BASE%", base)}</style>\n`;
const page = (lang, head, body) => `<!doctype html>\n<html lang="${lang}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<meta name="theme-color" content="#0b0b0d">\n<link rel="icon" href="${ICON}">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n${ANALYTICS}${ADS}${head}</head>\n<body>\n${body}\n</body>\n</html>\n`;

// rel : chemin de la page sans préfixe de langue (ex. "index.html", "weapons/x/index.html")
// Balises de partage (Discord, Reddit, X). Les URL absolues exigent siteUrl.
function ogTags(title, desc, img, rel, lang) {
  if (!SITE.siteUrl) return "";
  const u = SITE.siteUrl.replace(/\/$/, "");
  return [`<meta property="og:type" content="website">`, `<meta property="og:site_name" content="Phantom Blade Zero Build Planner">`,
    `<meta property="og:title" content="${esc(title)}">`, `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${u}/${PREFIX[lang]}${rel.replace(/index\.html$/, "")}">`,
    `<meta property="og:image" content="${u}/assets/og/${img}">`, `<meta property="og:image:width" content="1200">`, `<meta property="og:image:height" content="630">`,
    `<meta name="twitter:card" content="summary_large_image">`].join("\n");
}

// Données structurées (schema.org) : fil d'Ariane des armes et fiche de l'application.
function jsonLd(o) { return SITE.siteUrl ? `<script type="application/ld+json">${json(o)}</script>` : ""; }
const absUrl = (lang, rel) => `${(SITE.siteUrl || "").replace(/\/$/, "")}/${PREFIX[lang]}${rel.replace(/index\.html$/, "")}`;

function headTags(rel, lang, only) {
  if (!SITE.siteUrl) return "";
  const url = (c) => `${SITE.siteUrl.replace(/\/$/, "")}/${PREFIX[c]}${rel.replace(/index\.html$/, "")}`;
  return [`<link rel="canonical" href="${url(lang)}">`, ...Object.keys(LANGS).filter((c) => !only || only.includes(c)).map((c) => `<link rel="alternate" hreflang="${LANGS[c].lang.locale}" href="${url(c)}">`),
    `<link rel="alternate" hreflang="x-default" href="${url("en")}">`].join("\n");
}

// Menu commun à toutes les pages : planner, builds par étape, tier list, emplacements, types d'armes.
function navHtml(g, T, base, rel) {
  const P = PREFIX[T.lang.code], cur = (on) => (on ? ' aria-current="page"' : "");
  const stages = [...new Set((g.presets || []).map((p) => p.stage))];
  const types = g.kinds.flatMap((k) => [...new Set(g.items.filter((i) => i.kind === k).map((i) => i.type))].map((t) => [k, t]));
  const drop = (label, on, items) => `<details class="nav-drop"><summary${cur(on)}>${esc(label)}</summary><div class="langs-menu">${items.map(([href, text, here]) => `<a href="${base}${P}${href}"${cur(here)}>${esc(text)}</a>`).join("")}</div></details>`;
  return `<nav class="main-nav" aria-label="${esc(T.nav.label)}"><a href="${base}${P}index.html"${cur(rel === "index.html")}>${esc(T.ui.home)}</a>` +
    drop(T.nav.builds, rel.startsWith("builds/"), [["builds/index.html", T.nav.allBuilds, rel === "builds/index.html"]].concat(stages.map((st) => [`builds/${st}/index.html`, fill(T.pg.buildH1, { stage: T.pg.lower === "1" ? T.stages[st].toLowerCase() : T.stages[st] }), rel === `builds/${st}/index.html`]))) +
    `<a href="${base}${P}tier-list/index.html"${cur(rel.startsWith("tier-list/"))}>${esc(T.nav.tier)}</a><a href="${base}${P}locations/index.html"${cur(rel.startsWith("locations/"))}>${esc(T.nav.locations)}</a>` +
    drop(T.nav.types, rel.startsWith("types/"), types.map(([k, t]) => [`types/${t.toLowerCase()}/index.html`, fill(T.pg.typeName, { type: T.types[t], kinds: T.kindsPlural[k] }), rel === `types/${t.toLowerCase()}/index.html`])) + `</nav>\n  <script>document.addEventListener("click",function(e){document.querySelectorAll(".top details[open]").forEach(function(d){if(!d.contains(e.target))d.open=false})})</script>`;
}
function header(T, base, rel, plannerHref, g, navRel = rel) {
  const links = Object.values(LANGS).map((L) => `<a href="${base}${PREFIX[L.lang.code]}${rel}" hreflang="${L.lang.code}"${L.lang.code === T.lang.code ? ' aria-current="true"' : ""}>${L.lang.name}</a>`).join("");
  return `<header class="top band"><div class="inner">
  <span class="brand"><a href="${plannerHref}">Phantom Blade Zero <b>·</b> ${T.site.brand}</a></span>
  <details class="langs"><summary>${T.lang.code.toUpperCase()}</summary><div class="langs-menu">${links}</div></details>
  <small class="meta-line">${patchLink(T, base, `${T.site.gameVersion} {{VERSION}}`)} · ${T.site.dataFrom} {{UPDATED}} · ${T.site.fan}</small>
  ${g ? navHtml(g, T, base, navRel) : ""}
</div></header>`;
}
const reportHref = (name) => !SITE.reportUrl ? "" : SITE.reportHandle ? `${SITE.reportUrl}?${new URLSearchParams({ text: `${SITE.reportHandle} Wrong stats${name ? `: ${name}` : ""} - ` })}` : SITE.reportUrl; // sans reportHandle : simple lien (post Reddit)
const LEGAL = { en: read("src/legal/en.html"), fr: read("src/legal/fr.html") };
const legalPath = (lang) => (LEGAL[lang] ? PREFIX[lang] : "") + "legal/index.html";
const ABOUT = { en: read("src/about/en.html"), fr: read("src/about/fr.html") };
const aboutPath = (lang) => (ABOUT[lang] ? PREFIX[lang] : "") + "about/index.html";
// Patchs du jeu : page en anglais et en français (les autres langues renvoient vers l'anglais), et rappel sur chaque arme touchée.
const PATCHES = JSON.parse(read("data/patches.json")), PL = ["en", "fr"];
const patchPath = (lang) => (PL.includes(lang) ? PREFIX[lang] : "") + "patches/index.html";
const patchLink = (T, base, txt) => `<a href="${base}${patchPath(T.lang.code)}">${esc(txt || T.ui.patches)}</a>`;
const aboutLink = (T, base) => `<a href="${base}${aboutPath(T.lang.code)}">${esc(T.footer.about || LANGS.en.footer.about)}</a>`;
// Moyens de contact publics (pas d'adresse perso) : e-mail du site si rempli, sinon X et le fil Reddit.
const contactHtml = (lang) => {
  const fr = lang === "fr", items = [];
  if (SITE.contact) items.push(`<a href="${SITE.contact.includes("@") && !SITE.contact.startsWith("http") ? "mailto:" : ""}${esc(SITE.contact)}">${esc(SITE.contact.replace(/^mailto:/, ""))}</a>`);
  if (SITE.xUrl) items.push(`<a href="${esc(SITE.xUrl)}" rel="noopener" target="_blank">X (${esc(SITE.xUrl.replace(/^https:\/\/(x|twitter)\.com\//, "@"))})</a>`);
  if (SITE.reportUrl) items.push(`<a href="${esc(SITE.reportUrl)}" rel="noopener" target="_blank">${fr ? "le fil Reddit du site" : "the site’s Reddit thread"}</a>`);
  return `<p>${fr ? "Une question, une correction ou une demande de retrait ? Écris-moi : " : "A question, a correction or a removal request? Reach me here: "}${items.join(" · ")}.</p>`;
};
// Bandeau affilié : jeux du même genre, liens de recherche Instant Gaming avec le code d'affiliation.
const promoBlock = (T) => {
  if (!SITE.affiliate || !SITE.affiliateGames?.length) return "";
  const u = new URL(SITE.affiliate), link = (q) => { u.searchParams.set("q", q); return u.toString(); };
  return `<div class="promo-block">${igBanner(T)}<div class="promo-head"><span class="kicker">${esc(T.ui.similarTitle)}</span>${SITE.igBanner ? "" : `<small>${esc(T.ui.affiliate)}</small>`}</div><div class="promo-row">${SITE.affiliateGames.map((n) => `<a class="promo-card" href="${esc(link(n))}" rel="sponsored noopener" target="_blank"><b>${esc(n)}</b><span>${esc(T.ui.seePrice)} →</span></a>`).join("")}</div></div>`;
};
const promo = (T) => { const b = promoBlock(T); return b ? `<aside class="promo band" aria-label="${esc(T.ui.similarTitle)}"><div class="inner">${b}</div></aside>` : ""; };
// Bannière dynamique officielle Instant Gaming (prix mis à jour par eux). Langues gérées : fr en de es pt, sinon en.
const IG_LANGS = ["fr", "en", "de", "es", "pt"];
const igBanner = (T) => {
  const igr = SITE.affiliate && new URL(SITE.affiliate).searchParams.get("igr");
  if (!igr || !SITE.igBanner) return "";
  const lang = IG_LANGS.includes(T.lang.code) ? T.lang.code : "en";
  return `<div class="ig-wrap"><small class="aff">${esc(T.ui.affiliate)}</small><div class="ig-banner"></div></div><script>window.igBannerConfig = { lang: ${JSON.stringify(lang)}, igr: ${JSON.stringify(igr)}, banners: ["ig-banner"] };</script><script>(() => { const w = document.currentScript.previousElementSibling.previousElementSibling, go = () => { const s = document.createElement("script"); s.src = "https://www.instant-gaming.com/api/banner/partner/loader.js"; document.body.appendChild(s); }; if (!("IntersectionObserver" in window)) return go(); const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { o.disconnect(); go(); } }, { rootMargin: "300px" }); o.observe(w); })();</script>`;
};
const footer = (T, base = "") => `<footer class="band"><div class="inner"><p>${esc(T.footer.sources)}</p><p>${esc(T.footer.disclaimer)}</p><p><a href="${base}${PREFIX[T.lang.code]}games/index.html">${esc(T.hub.all)}</a> · ${patchLink(T, base)} · ${aboutLink(T, base)} · <a href="${base}${legalPath(T.lang.code)}">${esc(T.footer.legal)}</a>${SITE.reportUrl ? ` · <a href="${esc(reportHref("", T.lang.code))}" rel="noopener" target="_blank">${esc(T.ui.report)}</a>` : ""}${SITE.support ? ` · <a href="${esc(SITE.support)}" rel="noopener" target="_blank">${esc(T.ui.support)}</a>` : ""}${SITE.affiliate ? ` · <a href="${esc(SITE.affiliate)}" rel="sponsored noopener" target="_blank">${esc(T.ui.buyGame)}</a> <small>(${esc(T.ui.affiliate)})</small>` : ""}</p></div></footer>`;
const legalBody = (lang, updated) => LEGAL[lang]
  .replaceAll("{{UPDATED}}", esc(updated)).replaceAll("{{HOST_NAME}}", esc(SITE.host.name))
  .replaceAll("{{HOST_ADDRESS}}", esc(SITE.host.address)).replaceAll("{{HOST_URL}}", esc(SITE.host.url))
  .replaceAll("{{CONTACT}}", contactHtml(lang));

// Rang S à C par famille, d'après les dégâts au niveau max (les égalités partagent le rang). Sans dégâts : pas de rang.
const TIER_CUTS = [["S", .15], ["A", .4], ["B", .75], ["C", 1]];
function tierMap(g) {
  const top = g.levels[g.levels.length - 1], dmg = (i) => (i.stats[top] || {}).damage, out = {};
  for (const kind of g.kinds) {
    const xs = g.items.filter((i) => i.kind === kind && dmg(i) != null).sort((a, b) => dmg(b) - dmg(a));
    for (const i of xs) { const r = xs.findIndex((x) => dmg(x) === dmg(i)) + 1; out[i.id] = TIER_CUTS.find(([, c]) => r <= Math.ceil(c * xs.length))[0]; }
  }
  return out;
}
// FAQ du planner : réponses calculées depuis les données, avec le balisage FAQPage pour Google.
function faqOf(g, T, P) {
  const top = g.levels[g.levels.length - 1], best = (k) => g.items.filter((i) => i.kind === k && i.stats[top].damage != null).sort((a, b) => b.stats[top].damage - a.stats[top].damage)[0].name;
  const byId = Object.fromEntries(g.items.map((i) => [i.id, i])), early = (g.presets.find((p) => p.stage === "early" && p.focus === "power") || g.presets[0]).ids.map((id) => byId[id].name);
  const nb = g.items.filter((i) => i.kind === "blade").length, ne = g.items.length - nb;
  const vars = { game: g.name, blade: best("blade"), edge: best("edge"), w1: early[0], w2: early[1], w3: early[2], w4: early[3], nb, ne, n: g.items.length, ok: g.items.filter((i) => ["agree", "verified"].includes(i.check.state)).length };
  const links = [[`${P}tier-list/index.html`, T.pg.tierH1], [`${P}builds/early/index.html`, fill(T.pg.buildH1, { stage: T.pg.lower === "1" ? T.stages.early.toLowerCase() : T.stages.early })], [`${P}locations/index.html`, T.pg.locH1], null];
  const qa = T.faq.items.map(([q, a], i) => ({ q: fill(q, vars), a: fill(a, vars), link: links[i] }));
  return {
    html: `<div class="faq">${qa.map((x) => `<details><summary>${esc(x.q)}</summary><p>${esc(x.a)}${x.link ? ` <a href="${x.link[0]}">${esc(x.link[1])} →</a>` : ""}</p></details>`).join("")}</div>`,
    ld: jsonLd({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: qa.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) }),
  };
}
function indexHtml(g, T, weaponHref) {
  const tiers = tierMap(g);
  const cols = [];
  for (const kind of g.kinds) for (const type of [...new Set(g.items.filter((i) => i.kind === kind).map((i) => i.type))]) {
    const items = g.items.filter((i) => i.kind === kind && i.type === type).sort((a, b) => a.name.localeCompare(b.name));
    cols.push(`<div><h3>${esc(T.kindsPlural[kind])} · ${esc(T.types[type])}</h3><ul>${items.map((i) => `<li><a href="${weaponHref(i)}"><b class="tg tg-${(tiers[i.id] || "n").toLowerCase()}">${tiers[i.id] || "–"}</b>${esc(i.name)}</a></li>`).join("")}</ul></div>`);
  }
  return `<div class="index-cols">${cols.join("")}</div>`;
}

// Phrase courte « comment l'obtenir », en texte brut, pour la meta description.
function obtainText(g, T, it) {
  const d = DETAILS[it.id], D = T.det;
  if (!d || !D || !d.obtain || d.obtain.t === "unknown") return "";
  const ob = d.obtain, from = ob.frm ? (g.items.find((i) => i.id === ob.frm) || {}).name || "" : "";
  const v = { boss: ob.boss || "", npc: ob.npc || "", quest: ob.quest || "", spot: ob.spot || "", area: ob.area || "", n: ob.treasures, from };
  const s = ob.t === "npc" && ob.repair ? D.repair : ob.t === "start" && ob.prologue ? D.prologue : D[ob.t];
  return s ? s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "") : "";
}

function detailsHtml(g, T, L, it, base) {
  const d = DETAILS[it.id], D = T.det;
  if (!d || !D) return "";
  const P = PREFIX[T.lang.code], ob = d.obtain, byId = Object.fromEntries(g.items.map((i) => [i.id, i]));
  const link = (id) => `<a href="${base}${P}weapons/${id}/index.html">${esc(byId[id].name)}</a>`;
  const area = ob.area ? `<a href="${base}${P}locations/index.html#${ob.area.toLowerCase().replace(/[^a-z0-9]+/g, "-")}">${esc(ob.area)}</a>` : "";
  const F = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k] ?? "");
  const v = { boss: `<b>${esc(ob.boss || "")}</b>`, npc: `<b>${esc(ob.npc || "")}</b>`, quest: `<b>${esc(ob.quest || "")}</b>`, spot: esc(ob.spot || ""), area, n: ob.treasures, from: ob.frm ? link(ob.frm) : "", mats: (ob.mats || []).map(esc).join(", ") };
  const E = (s) => esc(s).replace(/\{(\w+)\}/g, "{$1}");
  let how = F(E(ob.t === "npc" && ob.repair ? D.repair : ob.t === "start" && ob.prologue ? D.prologue : D[ob.t]), v);
  if (d.bell && D.bell) how += " " + F(E(D.bell), { name: `<b>${esc(d.bell)}</b>` });
  if (ob.treasures) how += F(E(D.treasures), v);
  if (ob.spot && ob.t !== "rack") how += F(E(D.spot), v);
  if (ob.story) how += E(D.story);
  if (ob.missable) how += E(D.missable);
  if (ob.quest && ob.t !== "quest") how += F(E(D.quest1), v);
  const lis = [how];
  if (ob.mats) lis.push(F(E(D.mats), v));
  const into = g.items.filter((o) => o.temperOf === it.id);
  if (into.length) lis.push(F(E(D.temperInto), { name: into.map((o) => link(o.id)).join(", ") }));
  const fx = FX30[it.id];
  if ((it.stats.max.damage == null || it.maxCalc) && fx && fx.level === 30 && fx.damage != null) lis.push(F(E(D.lv30), { d: L.fmt(fx.damage), g: fx.guardBreak != null ? L.fmt(fx.guardBreak) : "?" }));
  if (ob.t !== "unknown") lis.push(E(D.upgrade));
  const play = [];
  const pool = L.pool(it.kind), lv = (s) => { const xs = pool.filter((o) => o.stats.max[s] != null).sort((a, b) => b.stats.max[s] - a.stats.max[s]); const k = xs.findIndex((o) => o.id === it.id); return k < 0 ? null : k < xs.length / 3 ? 0 : k < (2 * xs.length) / 3 ? 1 : 2; };
  const ld = lv("damage"), lg = lv("guardBreak");
  if (ld != null && lg != null) play.push(F(E(D.profile), { kinds: esc(T.kindsPlural[it.kind].toLowerCase()), d: `<b>${esc(D.dmgLv[ld])}</b>`, g: `<b>${esc(D.gbLv[lg])}</b>` }));
  if (d.surge) play.push(F(E(D.surge), { name: `<b>${esc(d.surge)}</b>` }) + (d.unblockable ? E(D.unblockable) : ""));
  if (d.status) play.push(F(E(D.status), { name: `<b>${esc(d.status)}</b>` }));
  if (d.unique) play.push(F(E(D.unique), { name: `<b>${esc(d.unique)}</b>` }));
  const sk = d.skills.length ? `<h3>${esc(D.skillsH)}</h3><table class="stat-table skills"><thead><tr><th>${esc(D.colLevel)}</th><th>${esc(D.colSkill)}</th></tr></thead><tbody>${d.skills.map(([l, n]) => `<tr><td class="num">${l}</td><td>${esc(n)}</td></tr>`).join("")}</tbody></table><p class="trust">${esc(D.skillsNote)}</p>` : `<p class="trust">${esc(D.noSkills)}</p>`;
  return `<section class="wsec band det"><div class="inner det-grid"><div><h2>${esc(D.obtainH)}</h2><ul class="advice">${lis.map((x) => `<li>${x}</li>`).join("")}</ul></div><div><h2>${esc(D.playH)}</h2>${play.length ? `<ul class="advice">${play.map((x) => `<li>${x}</li>`).join("")}</ul>` : ""}${sk}</div></div></section>
`;
}

// Build conseillé autour d'une arme : uniquement des armes disponibles au même stade du jeu ou avant.
const STAGE_ORDER = { early: 0, mid: 1, late: 2 };
function bestBuild(g, L, it) {
  const st = (o) => STAGE_ORDER[o.stage] ?? 2, lim = st(it);
  const val = (o, s) => o.stats.max[s] ?? o.stats.base[s] ?? (FX30[o.id] && FX30[o.id][s]) ?? -1;
  const ok = (o) => o.id !== it.id && st(o) <= lim && ["agree", "verified"].includes(L.stateOf(o)) && !o.extra;
  const best = (kind, s, notType) => g.items.filter((o) => o.kind === kind && ok(o) && o.type !== notType && val(o, s) > 0).sort((a, b) => val(b, s) - val(a, s))[0];
  const other = it.kind === "blade" ? "edge" : "blade";
  const mate = best(it.kind, "damage", it.type);
  const o1 = best(other, "damage");
  const o2 = o1 && (best(other, "guardBreak", o1.type) || best(other, "damage", o1.type));
  if (!mate || !o1 || !o2) return null;
  const picks = [[it, "main"], [mate, "alt"], [o1, "dmg"], [o2, "gb"]];
  const ids = g.slots.map((s) => picks.filter(([o]) => o.kind === s.kind));
  const order = [ids[0][0], ids[0][1], ids[2][0], ids[2][1]];
  return { picks: order, hash: L.hashOf(order.map(([o]) => o.id), g.levels[g.levels.length - 1]) };
}

// Questions-réponses par arme (affichées + données structurées FAQPage).
function weaponFaq(g, T, L, it) {
  const W = T.wfaq; if (!W) return null;
  const v = { name: it.name, game: g.name, kinds: T.kindsPlural[it.kind] };
  const qa = [];
  qa.push([fill(W.q1, v), obtainText(g, T, it)]);
  const tier = tierMap(g)[it.id], pitch = L.pitch(it, "base");
  if (it.stats.base.damage != null) qa.push([fill(W.q2, v), tier ? fill(W.a2, { ...v, tier, pitch }) : pitch]);
  const b = bestBuild(g, L, it);
  if (b) {
    const others = b.picks.map(([o]) => o).filter((o) => o.kind !== it.kind), mate = b.picks.map(([o]) => o).find((o) => o.kind === it.kind && o.id !== it.id);
    qa.push([fill(W.q3, v), fill(W.a3, { ...v, mate: mate.name, o1: others[0].name, o2: others[1].name, other: T.kindsPlural[others[0].kind], stage: T.stages[it.stage || "late"] })]);
  }
  const st = (lvl) => g.stats.filter((s) => it.stats[lvl][s] != null).map((s) => `${T.stats[s].toLowerCase()} ${L.fmt(it.stats[lvl][s])}`).join(", ");
  if (st("max") && st("base")) qa.push([fill(W.q4, v), fill(W.a4, { max: st("max"), base: st("base") })]);
  // Trempe : la question est posée sur l'arme obtenue et sur l'arme de départ.
  for (const t of g.items.filter((o) => o.id === it.id || o.temperOf === it.id)) {
    const ob = DETAILS[t.id]?.obtain, from = ob?.t === "temper" && g.items.find((o) => o.id === ob.frm);
    if (from && W.q5) qa.push([fill(W.q5, { from: from.name }), fill(W.a5, { from: from.name, name: t.name, npc: ob.npc, area: ob.area, mats: ob.mats?.length ? fill(W.m5, { mats: ob.mats.join(", ") }) : "" })]);
  }
  const ok = qa.filter(([q, a]) => q && a);
  return {
    html: `<section class="wsec band"><div class="inner"><h2>${esc(T.faq.title)}</h2><div class="faq">${ok.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div></div></section>`,
    ld: jsonLd({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: ok.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }),
  };
}

function weaponPage(g, T, L, it, base) {
  const fmt = L.fmt, P = PREFIX[T.lang.code];
  const planner = `${base}${P}index.html`;
  const wHref = (o) => `${base}${P}weapons/${o.id}/index.html`;
  const img = (o, kind = "weapons") => o.image ? `<img src="${base}assets/${kind}/${o.image}" alt="${esc(o.name)}"${kind === "thumbs" ? ' loading="lazy"' : ""}>` : "";
  const STAT_ICON = { damage: "stat-damage", guardBreak: "stat-guard-break", status: "stat-status-effects" };
  const rows = g.stats.filter((s) => it.stats.base[s] != null).map((s) =>
    `<tr><td><img src="${base}assets/ui/${STAT_ICON[s]}.webp" alt="">${esc(T.stats[s])}</td><td class="num">${fmt(it.stats.base[s])}</td><td class="num">${fmt(it.stats.max[s])}</td></tr>`).join("")
    || (it.extra ? Object.entries(it.extra).map(([k, v]) => `<tr><td>${esc(T.extra[k])}</td><td class="num">${fmt(v[0])}</td><td class="num">${fmt(v[1])}</td></tr>`).join("") : "");
  const pool = L.pool(it.kind);
  const ranks = g.stats.filter((s) => it.stats.max[s] != null).map((s) => {
    const xs = pool.filter((o) => o.stats.max[s] != null).sort((a, b) => b.stats.max[s] - a.stats.max[s]);
    return `<li>${esc(fill(T.ui.rankLine, { stat: T.stats[s], k: xs.findIndex((o) => o.id === it.id) + 1, n: xs.length, kinds: T.kindsPlural[it.kind].toLowerCase() }))}</li>`;
  }).join("");
  const card = (o) => `<a class="mini" href="${wHref(o)}">${img(o, "thumbs")}<span>${esc(o.name)}</span><small>${esc(T.types[o.type])}</small></a>`;
  const tier = tierMap(g)[it.id];
  const dcard = (o) => `<a class="mini" href="${wHref(o)}">${img(o, "thumbs")}<span>${esc(o.name)}</span><small>${o.stats.max.damage != null ? `${esc(T.stats.damage)} ${fmt(o.stats.max.damage)}` : esc(T.types[o.type])}</small></a>`;
  const same = pool.filter((o) => o.type === it.type && o.id !== it.id).sort((a, b) => (b.stats.max.damage ?? -1) - (a.stats.max.damage ?? -1));
  const at = pool.indexOf(it), prev = pool[(at - 1 + pool.length) % pool.length], next = pool[(at + 1) % pool.length];
  const pairs = L.pairs(it);
  const src = Object.entries(it.check.sources).filter(([, v]) => g.stats.some((s) => v[s] != null)).map(([n, v]) => `${n} : ` + g.stats.filter((s) => v[s] != null).map((s) => `${T.stats[s].toLowerCase()} ${fmt(v[s])}`).join(", ")).join(" · ");
  const st = L.stateOf(it);
  return `<nav class="crumbs band"><div class="inner"><a href="${planner}">${esc(T.ui.home)}</a> / ${esc(T.kindsPlural[it.kind])} / <a href="${base}${P}types/${it.type.toLowerCase()}/index.html">${esc(T.types[it.type])}</a></div></nav>
<main>
<section class="band"><div class="inner wp">
  <div class="showcase">${img(it) || `<span class="noimg">${esc(T.ui.noImage)}</span>`}</div>
  <div class="sheet">
    <div class="meta"><span>${esc(T.kinds[it.kind])}</span><span>${esc(T.types[it.type])}</span>${it.rarity ? `<span class="rar-${it.rarity}">${esc(T.rarity[it.rarity])}</span>` : ""}${tier ? `<a class="tier-chip tg-${tier.toLowerCase()}" href="${base}${P}tier-list/index.html#${it.kind}">${esc(fill(T.ui.tier, { t: tier }))}</a>` : ""}</div>
    <h1 style="font-size:clamp(32px,5vw,52px)">${esc(it.name)}</h1>${it.aka ? `\n    <p class="aka">${esc(fill(T.ui.aka, { n: it.aka }))}</p>` : ""}
    <p class="pitch">${esc(L.pitch(it, "base"))}</p>${it.zone ? `\n    <p class="where"><b>${esc(T.ui.whereToFind)} :</b> <a href="${base}${P}locations/index.html#${it.zone.toLowerCase().replace(/[^a-z0-9]+/g, "-")}">${esc(it.zone)}</a> · <a href="${base}${P}builds/${it.stage}/index.html">${esc(T.stages[it.stage])}</a></p>` : ""}${it.temperOf ? `\n    <p class="where"><b>${esc(T.ui.whereToFind)} :</b> <a href="${base}${P}weapons/${it.temperOf}/index.html">${esc(fill(T.pg.temperOf, { name: g.items.find((x) => x.id === it.temperOf).name }))}</a></p>` : ""}
    ${(() => { const v = (o) => o.stats.max.damage ?? -1, r = g.items.filter((o) => o.id !== it.id && o.kind === it.kind && !o.extra && v(o) > 0).sort((a, b) => (b.type === it.type) - (a.type === it.type) || v(b) - v(a))[0]; const duels = DUEL_LANGS.includes(T.lang.code) ? duelsOf(it.id) : []; return duels.length ? `<p class="vs-link">${duels.map((d) => `<a href="${base}${P}${duelRel(d)}">${esc(duelName(T, L, d))}</a>`).join(" · ")}</p>` : r ? `<p class="vs-link"><a href="${planner}#vs=${it.id},${r.id}">${esc(fill(T.ui.vsLink, { a: it.name, b: r.name }))} →</a></p>` : ""; })()}
    ${rows ? `<table class="stat-table"><thead><tr><th>${esc(T.ui.statsTitle)}</th><th class="r">${esc(T.levels.base)}</th><th class="r">${esc(T.levels.max)}</th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="trust">${esc(T.ui.noStats)}</p>`}
    ${PATCHES.filter((x) => x.weapons[it.id]).map((x) => `<p class="patched">${patchLink(T, base, fill(T.ui.patched, { v: x.v }))}${PL.includes(T.lang.code) ? ` ${esc(x.weapons[it.id][T.lang.code])}` : ""}</p>`).join("")}<p class="trust ${st}"><b>${esc(L.trust(it))}</b>${src ? ` · ${esc(T.ui.sourcesAt1)}${esc(src)}` : ""}${it.maxCalc ? ` · ${esc(T.ui.maxCalc)}` : ""}</p>
    <div class="equip"><a class="btn" href="${planner}#W-${it.id}">${esc(T.ui.openInPlanner)}</a>${SITE.reportUrl ? `<a class="btn ghost" href="${esc(reportHref(it.name, T.lang.code))}" rel="noopener" target="_blank">${esc(T.ui.report)}</a>` : ""}</div>
  </div>
</div></section>
${tipsHtml(T, it)}${detailsHtml(g, T, L, it, base)}${(() => { const b = bestBuild(g, L, it); if (!b || !T.bb) return ""; return `<section class="wsec band"><div class="inner"><h2>${esc(fill(T.bb.h, { name: it.name }))}</h2><p>${esc(fill(T.bb.intro, { name: it.name, stage: T.stages[it.stage || "late"] }))}</p><div class="cards build-cards">${b.picks.map(([o, why]) => `<a class="mini${o.id === it.id ? " core" : ""}" href="${wHref(o)}">${img(o, "thumbs")}<span>${esc(o.name)}</span><small>${esc(T.kinds[o.kind])} · ${esc(T.types[o.type])}</small><small class="why">${esc(T.bb[why])}</small></a>`).join("")}</div><div class="equip"><a class="btn" href="${planner}${b.hash}">${esc(T.bb.open)}</a></div></div></section>`; })()}${ranks ? `<section class="wsec band"><div class="inner"><h2>${esc(T.ui.ranksTitle)}</h2><ul class="advice">${ranks}</ul></div></section>` : ""}
${pairs.length ? `<section class="wsec band"><div class="inner"><h2>${esc(T.ui.pairs)}</h2><div class="cards">${pairs.map(card).join("")}</div></div></section>` : ""}
${same.length ? `<section class="wsec band"><div class="inner"><h2>${esc(fill(T.ui.sameType, { type: T.types[it.type].toLowerCase() }))}</h2><div class="cards">${same.map(dcard).join("")}</div></div></section>` : ""}
${(weaponFaq(g, T, L, it) || { html: "" }).html}
<nav class="pn band" aria-label="${esc(T.kindsPlural[it.kind])}"><div class="inner"><a href="${wHref(prev)}" rel="prev"><small>← ${esc(T.ui.prev)}</small>${esc(prev.name)}</a><a href="${wHref(next)}" rel="next"><small>${esc(T.ui.next)} →</small>${esc(next.name)}</a></div></nav>
</main>`;
}

const games = readdirSync(join(root, "data/games")).filter((f) => f.endsWith(".json"));
for (const f of games) {
  const g = JSON.parse(read(`data/games/${f}`));
  validate(g);
  for (const it of g.items) { const ob = DETAILS[it.id]?.obtain; if (!it.temperOf && ob?.t === "temper" && ob.frm) it.temperOf = ob.frm; }
  const out = join(root, "dist", g.id);
  rmSync(out, { recursive: true, force: true });
  const files = {};
  for (const [lang, T] of Object.entries(LANGS)) {
    const L = globalThis.Logic(g, T);
    const P = PREFIX[lang];
    const meta = (s) => fill(s, { game: g.name });
    const date = new Intl.DateTimeFormat(T.lang.locale, { month: "long", year: "numeric" }).format(new Date(g.updated + "T12:00:00Z"));
    const put = (path, html) => { files[path] = html; };
    const sub = (s) => s.replaceAll("{{VERSION}}", esc(g.version)).replaceAll("{{UPDATED}}", esc(g.updated));

    // Planner
    const pPath = `${P}index.html`, pBase = depthBase(pPath);
    const faq = faqOf(g, T, "");
    const head = (title, desc, path, alt) => `<title>${esc(title)}</title>\n<meta name="description" content="${esc(desc)}">\n${headTags(g, path, alt, lang)}\n`;
    const plannerBody = PLANNER
      .replace(/\{\{t\.(\w+)\.(\w+)\}\}/g, (_, a, b) => esc(T[a][b]))
      .replace("{{TITLE}}", esc(meta(T.meta.plannerTitle))).replace("{{DESCRIPTION}}", esc(meta(T.meta.plannerDesc))).replace("{{LEDE}}", esc(meta(T.meta.plannerDesc)))
      .replace("{{HEAD}}", () => intro(T, pBase) + headTags("index.html", lang) + "\n" + (L.byId[L.DEFAULT[0]].image ? `<link rel="preload" as="image" href="${pBase}assets/weapons/${L.byId[L.DEFAULT[0]].image}" fetchpriority="high">\n` : "") + faq.ld + "\n" + jsonLd({ "@context": "https://schema.org", "@type": "WebApplication", name: "Phantom Blade Zero Build Planner", url: absUrl(lang, "index.html"), applicationCategory: "GameApplication", operatingSystem: "Any", inLanguage: T.lang.locale, offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, description: meta(T.meta.plannerDesc) }) + "\n" + ogTags(meta(T.meta.plannerTitle), meta(T.meta.plannerDesc), "planner.jpg", "index.html", lang))
      .replace("{{CSS}}", () => CSS)
      .replace("{{FONTS}}", () => fontCss(pBase))
      .replace("{{HEADER}}", () => sub(header(T, pBase, "index.html", `${pBase}${P}index.html`, g)))
      .replace("{{INDEX}}", () => indexHtml(g, T, (i) => `weapons/${i.id}/index.html`))
      .replace("{{FAQ}}", () => faq.html).replace("{{FOOTER}}", () => footer(T, pBase))
      .replace("{{PROMO}}", () => promoBlock(T))
      .replace("{{WEEK}}", () => {
        const val = (o) => o.stats.max.damage ?? o.stats.base.damage ?? -1;
        const W = [...new Set(g.items.map((i) => i.type))].map((type) => g.items.filter((o) => o.type === type && ["agree", "verified"].includes(L.stateOf(o)) && !o.extra && val(o) > 0).sort((a, b) => val(b) - val(a))[0]).filter(Boolean)
          .map((m) => [m, bestBuild(g, L, m)]).filter(([, b]) => b);
        if (!W.length) return "";
        const card = (o, core) => `<a class="mini${core ? " core" : ""}" href="${pBase}${P}weapons/${o.id}/index.html">${o.image ? `<img src="${pBase}assets/thumbs/${o.image}" alt="${esc(o.name)}" loading="lazy">` : ""}<span>${esc(o.name)}</span><small>${esc(T.kinds[o.kind])} · ${esc(T.types[o.type])}</small></a>`;
        return `<section class="band week" aria-labelledby="h-week"><div class="inner"><h2 id="h-week">${esc(T.ui.weekH)}</h2>${W.map(([m, b], i) => `<div class="week-b" data-i="${i}"${i ? " hidden" : ""}><p class="week-t">${esc(fill(T.pg.hubTypeH, { type: T.types[m.type], name: m.name }))} <small>${esc(T.ui.weekNote)}</small></p><div class="cards build-cards">${b.picks.map(([o]) => card(o, o.id === m.id)).join("")}</div><div class="equip"><a class="btn" href="${pBase}${P}index.html${b.hash}">${esc(T.ui.openInPlanner)}</a></div></div>`).join("")}
<script>(() => { const xs = document.querySelectorAll(".week-b"), i = Math.floor((Date.now() / 864e5 + 3) / 7) % xs.length; xs.forEach((x, j) => (x.hidden = j !== i)); })();</script></div></section>`;
      })
      .replace("{{UPDATES}}", () => `<section class="band updates" aria-labelledby="h-upd"><div class="inner"><h2 id="h-upd">${esc(T.ui.updH)}</h2><ul class="upd">${CHANGELOG.slice(0, 5).map(([d, t]) => `<li><time datetime="${d}">${esc(new Intl.DateTimeFormat(T.lang.locale, { day: "numeric", month: "short" }).format(new Date(d + "T12:00:00Z")))}</time><span>${esc(t[lang] || t.en)}</span></li>`).join("")}</ul></div></section>`)
      .replace("{{SUPPORT}}", () => (SITE.support ? `<a class="btn ghost" href="${esc(SITE.support)}" rel="noopener" target="_blank">${esc(T.ui.support)}</a>` : "") + "")
      .replace("{{DATA}}", () => json(g)).replace("{{T}}", () => json(T)).replace("{{LOGIC}}", () => LOGIC)
      .replaceAll("{{BASE}}", pBase);
    const cut = plannerBody.indexOf("<header");
    put(pPath, page(T.lang.locale, plannerBody.slice(0, cut), plannerBody.slice(cut)));
    if (lang === "en") files.__fragment = plannerBody;

    // Pages d'armes
    for (const it of g.items) {
      const path = `${P}weapons/${it.id}/index.html`, base = depthBase(path);
      const s = it.stats.base;
      const wt = tierMap(g)[it.id], title = fill(T.meta.weaponTitle, { name: it.name, game: g.name, kind: T.kinds[it.kind].toLowerCase(), tier: wt ? ` (${fill(T.ui.tier, { t: wt })})` : "" });
      const bb = bestBuild(g, L, it), mates = bb && bb.picks.map(([o]) => o).filter((o) => o.id !== it.id).sort((a, b) => (b.kind === it.kind) - (a.kind === it.kind));
      const desc = fill(bb && s.damage != null ? T.meta.weaponBuildDesc : T.meta.weaponDesc, { mate: mates?.[0].name, o1: mates?.[1].name, o2: mates?.[2].name, tier: wt ? ` (${fill(T.ui.tier, { t: wt })})` : "", how: obtainText(g, T, it), name: it.name, game: g.name, kind: T.kinds[it.kind].toLowerCase(), type: T.types[it.type].toLowerCase(), damage: s.damage != null && it.stats.max.damage != null ? `${L.fmt(s.damage)} → ${L.fmt(it.stats.max.damage)}` : FX30[it.id] && FX30[it.id].damage != null ? `${L.fmt(FX30[it.id].damage)} (Lv 30)` : s.damage != null ? L.fmt(s.damage) : "?" })
        .replace(/\s+/g, " ").replace(/([.。!] ?)(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
      const hd = `<title>${esc(title)}</title>\n<meta name="description" content="${esc(desc)}">\n${headTags(`weapons/${it.id}/index.html`, lang)}\n` +
        ogTags(title, desc, `${it.id}.jpg`, `weapons/${it.id}/index.html`, lang) + "\n" + (weaponFaq(g, T, L, it) || { ld: "" }).ld + "\n" +
        jsonLd({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [[T.ui.home, absUrl(lang, "index.html")], [it.name, absUrl(lang, `weapons/${it.id}/index.html`)]].map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) }) + "\n" +
        `${fontCss(base)}<style>\n${CSS}</style>\n`;
      put(path, page(T.lang.locale, hd, sub(header(T, base, `weapons/${it.id}/index.html`, `${base}${P}index.html`, g)) + weaponPage(g, T, L, it, base) + promo(T) + footer(T, base)));
    }

    // Guides : une page par étape du jeu (loadouts conseillés) et une page « où trouver chaque arme ».
    const STAGES = [...new Set((g.presets || []).map((p) => p.stage))];
    const FONT_CSS = (base) => `${fontCss(base)}<style>\n${CSS}</style>\n`;
    const stageName = (s) => (T.pg.lower === "1" ? T.stages[s].toLowerCase() : T.stages[s]);
    const buildH1 = (s) => fill(T.pg.buildH1, { stage: stageName(s) });
    const byId = Object.fromEntries(g.items.map((i) => [i.id, i]));
    const guide = (rel, title, desc, crumb, body, { only, img = "planner.jpg" } = {}) => {
      const path = `${P}${rel}`, base = depthBase(path);
      const hd = `<title>${esc(title)}</title>\n<meta name="description" content="${esc(desc)}">\n${headTags(rel, lang, only)}\n` + ogTags(title, desc, img, rel, lang) + "\n" +
        jsonLd({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [[T.ui.home, absUrl(lang, "index.html")], [crumb, absUrl(lang, rel)]].map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) }) + "\n" + FONT_CSS(base);
      put(path, page(T.lang.locale, hd, sub(header(T, base, only ? "index.html" : rel, `${base}${P}index.html`, g, rel)) +
        `<nav class="crumbs band"><div class="inner"><a href="${base}${P}index.html">${esc(T.ui.home)}</a> / ${esc(T.pg.guides)} / ${esc(crumb)}</div></nav>\n<main>${body(base)}</main>` + promo(T) + footer(T, base)));
    };
    const cardOf = (base) => (o) => `<a class="mini" href="${base}${P}weapons/${o.id}/index.html">${o.image ? `<img src="${base}assets/thumbs/${o.image}" alt="${esc(o.name)}" loading="lazy">` : ""}<span>${esc(o.name)}</span><small>${esc(T.types[o.type])}${o.zone ? ` · ${esc(o.zone)}` : ""}</small></a>`;
    const guideLinks = (base, skip) => `<p class="guide-links">${skip === "hub" ? "" : `<a href="${base}${P}builds/index.html">${esc(fill(T.pg.hubH1, { game: g.name }))}</a> · `}${STAGES.filter((s) => s !== skip).map((s) => `<a href="${base}${P}builds/${s}/index.html">${esc(buildH1(s))}</a>`).join(" · ")}${skip === "loc" ? "" : ` · <a href="${base}${P}locations/index.html">${esc(T.pg.locH1)}</a>`}${skip === "tier" ? "" : ` · <a href="${base}${P}tier-list/index.html">${esc(T.pg.tierH1)}</a>`}</p>`;
    const TYPES = g.kinds.flatMap((k) => [...new Set(g.items.filter((i) => i.kind === k).map((i) => i.type))].map((t) => [k, t]));
    const typeName = (kind, type) => fill(T.pg.typeName, { type: T.types[type], kinds: T.kindsPlural[kind] });
    const typeLinks = (base, skip) => `<p class="guide-links">${TYPES.filter(([, t]) => t !== skip).map(([k, t]) => `<a href="${base}${P}types/${t.toLowerCase()}/index.html">${esc(typeName(k, t))}</a>`).join(" · ")}</p>`;
    for (const s of STAGES) {
      const h1 = buildH1(s), zones = g.zoneOrder.filter((z) => g.items.some((i) => i.zone === z && i.stage === s));
      const upTo = STAGES.slice(0, STAGES.indexOf(s) + 1);
      guide(`builds/${s}/index.html`, fill(T.pg.buildTitle, { h1, stage: stageName(s), stagel: T.stages[s].toLowerCase(), game: g.name }), fill(T.pg.buildDesc, { h1, stage: stageName(s), game: g.name }), h1, (base) => {
        const card = cardOf(base);
        const sum = (ids, k) => ids.reduce((a, id) => a + (byId[id].stats.base[k] || 0), 0);
        const sets = g.presets.filter((p) => p.stage === s).map((p) => `<section class="wsec band"><div class="inner"><h2>${esc(T.stages[s])} · ${esc(T.focus[p.focus])}</h2>
<div class="cards">${p.ids.map((id) => card(byId[id])).join("")}</div>
<p class="trust">${esc(T.stats.damage)} ${L.fmt(sum(p.ids, "damage"))} · ${esc(T.stats.guardBreak)} ${L.fmt(sum(p.ids, "guardBreak"))} · ${esc(T.stats.status)} ${L.fmt(sum(p.ids, "status"))} <small>(${esc(T.levels.base)})</small></p>
<div class="equip"><a class="btn" href="${base}${P}index.html${L.hashOf(p.ids, g.levels[0])}">${esc(T.ui.openInPlanner)}</a></div></div></section>`).join("\n");
        const avail = g.items.filter((i) => i.stage === s);
        return `<section class="band ghead"><div class="inner"><span class="kicker">${esc(T.pg.guides)}</span><h1>${esc(h1)}</h1><p>${esc(fill(T.pg.buildIntro, { zones: zones.join(", ") }))}</p></div></section>
${sets}
<section class="wsec band"><div class="inner"><h2>${esc(T.pg.available)}</h2><div class="cards">${avail.map(card).join("")}</div></div></section>
<section class="wsec band"><div class="inner"><h2>${esc(T.pg.otherStages)}</h2>${guideLinks(base, s)}</div></section>`;
      });
    }
    // Page « meilleurs builds » : tous les loadouts par étape, puis un build par type d'arme.
    guide("builds/index.html", fill(T.pg.hubTitle, { game: g.name, date }), fill(T.pg.hubDesc, { game: g.name }), fill(T.pg.hubH1, { game: g.name }), (base) => {
      const card = cardOf(base), img = (o) => (o.image ? `<img src="${base}assets/thumbs/${o.image}" alt="${esc(o.name)}" loading="lazy">` : "");
      const stagesHtml = STAGES.map((s) => `<section class="wsec band"><div class="inner"><h2>${esc(buildH1(s))}</h2>
${g.presets.filter((p) => p.stage === s).map((p) => `<h3>${esc(T.stages[s])} · ${esc(T.focus[p.focus])}</h3><div class="cards">${p.ids.map((id) => card(byId[id])).join("")}</div><div class="equip"><a class="btn" href="${base}${P}index.html${L.hashOf(p.ids, g.levels[0])}">${esc(T.ui.openInPlanner)}</a></div>`).join("\n")}
<p class="guide-links"><a href="${base}${P}builds/${s}/index.html">${esc(T.pg.hubSee)} →</a></p></div></section>`).join("\n");
      const val = (o) => o.stats.max.damage ?? o.stats.base.damage ?? (FX30[o.id] && FX30[o.id].damage) ?? -1;
      const typeHtml = TYPES.map(([kind, type]) => {
        const main = g.items.filter((o) => o.type === type && ["agree", "verified"].includes(L.stateOf(o)) && !o.extra && val(o) > 0).sort((a, b) => val(b) - val(a))[0];
        const b = main && bestBuild(g, L, main);
        if (!b) return "";
        return `<h3>${esc(fill(T.pg.hubTypeH, { type: typeName(kind, type), name: main.name }))}</h3><div class="cards build-cards">${b.picks.map(([o, why]) => `<a class="mini${o.id === main.id ? " core" : ""}" href="${base}${P}weapons/${o.id}/index.html">${img(o)}<span>${esc(o.name)}</span><small>${esc(T.kinds[o.kind])} · ${esc(T.types[o.type])}</small>${T.bb ? `<small class="why">${esc(T.bb[why])}</small>` : ""}</a>`).join("")}</div><div class="equip"><a class="btn" href="${base}${P}index.html${b.hash}">${esc(T.ui.openInPlanner)}</a></div>`;
      }).join("\n");
      return `<section class="band ghead"><div class="inner"><span class="kicker">${esc(T.pg.guides)}</span><h1>${esc(fill(T.pg.hubH1, { game: g.name }))}</h1><p>${esc(T.pg.hubIntro)}</p></div></section>
<section class="wsec band"><div class="inner"><h2>${esc(T.pg.hubStages)}</h2></div></section>
${stagesHtml}
<section class="wsec band"><div class="inner"><h2>${esc(T.pg.hubTypes)}</h2>
${typeHtml}</div></section>
<section class="wsec band"><div class="inner"><h2>${esc(T.pg.guides)}</h2>${guideLinks(base, "hub")}${typeLinks(base)}</div></section>`;
    });
    if (g.zoneOrder) guide("locations/index.html", fill(T.pg.locTitle, { game: g.name }), fill(T.pg.locDesc, { game: g.name }), T.pg.locH1, (base) => {
      const card = cardOf(base), sec = (id, title, sub, items) => items.length ? `<section class="wsec band" id="${id}"><div class="inner"><h2>${esc(title)}${sub ? ` <small class="zstage">${esc(sub)}</small>` : ""}</h2><div class="cards">${items.map(card).join("")}</div></div></section>` : "";
      const slugOf = (z) => z.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const unknown = g.items.filter((i) => !i.stage && !i.temperOf), tempered = g.items.filter((i) => i.temperOf);
      return `<section class="band ghead"><div class="inner"><span class="kicker">${esc(T.pg.guides)}</span><h1>${esc(T.pg.locH1)}</h1><p>${esc(fill(T.pg.locIntro, { n: unknown.length }))}</p></div></section>
${sec("start", T.pg.start, T.stages.early, g.items.filter((i) => i.stage && !i.zone))}
${g.zoneOrder.map((z) => { const xs = g.items.filter((i) => i.zone === z); return sec(slugOf(z), z, xs[0] ? T.stages[xs[0].stage] : "", xs); }).join("\n")}
${tempered.length ? `<section class="wsec band" id="tempered"><div class="inner"><h2>${esc(T.pg.tempered)}</h2><div class="cards">${tempered.map((o) => `<a class="mini" href="${base}${P}weapons/${o.id}/index.html">${o.image ? `<img src="${base}assets/thumbs/${o.image}" alt="${esc(o.name)}" loading="lazy">` : ""}<span>${esc(o.name)}</span><small>${esc(fill(T.pg.temperOf, { name: byId[o.temperOf].name }))}</small></a>`).join("")}</div></div></section>` : ""}
${sec("unknown", T.pg.unknown, "", unknown)}`;
    });
    // Builds de la communauté : page publiée seulement à partir de 3 vrais builds de joueurs (data/community.json).
    if (COMMUNITY.length >= 3) guide("community/index.html", fill(T.pg.commTitle, { game: g.name }), T.pg.commDesc, T.pg.commH1, (base) => {
      const card = cardOf(base);
      return `<section class="band ghead"><div class="inner"><span class="kicker">${esc(T.pg.guides)}</span><h1>${esc(T.pg.commH1)}</h1><p>${esc(T.pg.commIntro)}</p></div></section>
${COMMUNITY.map((c) => `<section class="wsec band"><div class="inner"><h2>${esc(c.title)}</h2><p class="trust">${c.source ? `<a href="${esc(c.source)}" rel="nofollow noopener" target="_blank">${esc(fill(T.pg.commBy, { by: c.by }))}</a>` : esc(fill(T.pg.commBy, { by: c.by }))}${c.note ? ` · ${esc(c.note)}` : ""}</p><div class="cards build-cards">${c.ids.map((id) => card(byId[id])).join("")}</div><div class="equip"><a class="btn" href="${base}${P}index.html${L.hashOf(c.ids, g.levels[g.levels.length - 1])}">${esc(T.ui.openInPlanner)}</a></div></div></section>`).join("\n")}`;
    });
    // Tier list : classement par dégâts au niveau max, par famille. Les égalités partagent le même rang.
    guide("tier-list/index.html", fill(T.pg.tierTitle, { game: g.name, date }), fill(T.pg.tierDesc, { game: g.name }), T.pg.tierH1, (base) => {
      const top = g.levels[g.levels.length - 1], dmg = (i) => (i.stats[top] || {}).damage;
      const card = (o) => `<a class="mini" href="${base}${P}weapons/${o.id}/index.html">${o.image ? `<img src="${base}assets/thumbs/${o.image}" alt="${esc(o.name)}" loading="lazy">` : ""}<span>${esc(o.name)}</span><small>${esc(T.types[o.type])}${dmg(o) != null ? ` · ${esc(T.stats.damage)} ${L.fmt(dmg(o))}` : ""}${o.stage ? ` · ${esc(T.stages[o.stage])}` : ""}</small></a>`;
      const CUTS = TIER_CUTS, tiers = tierMap(g);
      const kindSec = (kind) => {
        const xs = g.items.filter((i) => i.kind === kind && dmg(i) != null).sort((a, b) => dmg(b) - dmg(a));
        const tierOf = (i) => tiers[i.id];
        const rest = g.items.filter((i) => i.kind === kind && dmg(i) == null);
        return `<section class="wsec band" id="${kind}"><div class="inner"><h2>${esc(T.kindsPlural[kind])}</h2>${CUTS.map(([t]) => { const ys = xs.filter((i) => tierOf(i) === t); return ys.length ? `<div class="tier tier-${t.toLowerCase()}"><b class="tier-tag">${t}</b><div class="cards">${ys.map(card).join("")}</div></div>` : ""; }).join("")}${rest.length ? `<div class="tier"><b class="tier-tag tier-none">–</b><div class="cards">${rest.map(card).join("")}</div></div><p class="tier-note">${esc(T.pg.tierUnranked)}</p>` : ""}</div></section>`;
      };
      return `<section class="band ghead"><div class="inner"><span class="kicker">${esc(T.pg.guides)}</span><h1>${esc(T.pg.tierH1)}</h1><p>${esc(T.pg.tierIntro)}</p></div></section>
${g.kinds.map(kindSec).join("\n")}
${DUEL_LANGS.includes(lang) ? `<section class="wsec band"><div class="inner"><h2>${lang === "fr" ? "Tu hésites entre deux armes ?" : "Torn between two weapons?"}</h2><p class="guide-links">${DUELS.map((d) => `<a href="${base}${P}${duelRel(d)}">${esc(duelName(T, L, d))}</a>`).join(" · ")}</p></div></section>\n` : ""}<section class="wsec band"><div class="inner"><h2>${esc(T.pg.byType)}</h2>${typeLinks(base)}</div></section>`;
    });
    // Duels « A vs B » les plus cherchés.
    if (DUEL_LANGS.includes(lang)) for (const duel of DUELS) {
      const mk = (base) => duelPage({ g, T, L, lang, duel, base, P, DETAILS, tiers: tierMap(g), obtain: (o) => obtainText(g, T, o), esc, fill, nb: lang === "fr" ? frNb : (x) => x });
      const x = mk("");
      guide(duelRel(duel), x.title, x.desc, x.crumb, (base) => mk(base).html, { only: DUEL_LANGS, img: `${duel[0]}.jpg` });
    }
    // Une page par type d'arme : toutes les armes du type, triées par dégâts au niveau max.
    for (const [kind, type] of TYPES) {
      const name = typeName(kind, type), rel = `types/${type.toLowerCase()}/index.html`;
      const top = g.levels[g.levels.length - 1], dmg = (i) => (i.stats[top] || {}).damage ?? -1;
      const xs = g.items.filter((i) => i.type === type).sort((a, b) => dmg(b) - dmg(a) || a.name.localeCompare(b.name));
      guide(rel, fill(T.pg.typeTitle, { name, game: g.name, n: xs.length, kinds: T.kindsPlural[kind], kindsl: T.kindsPlural[kind].toLowerCase(), type: T.types[type], typel: T.types[type].toLowerCase() }), fill(T.pg.typeDesc, { name, game: g.name, n: xs.length }), name, (base) => {
        const v = (x) => (x != null ? L.fmt(x) : "–");
        const where = (o) => o.zone ? `<a href="${base}${P}locations/index.html#${o.zone.toLowerCase().replace(/[^a-z0-9]+/g, "-")}">${esc(o.zone)}</a>` : o.temperOf ? esc(fill(T.pg.temperOf, { name: byId[o.temperOf].name })) : o.stage ? esc(T.pg.start) : "–";
        const row = (o) => `<tr><td><a href="${base}${P}weapons/${o.id}/index.html">${o.image ? `<img src="${base}assets/thumbs/${o.image}" alt="" loading="lazy">` : ""}${esc(o.name)}</a></td><td class="num">${v(o.stats.base.damage)}</td><td class="num">${v(o.stats[top].damage)}</td><td class="num">${v(o.stats[top].guardBreak)}</td><td class="num">${v(o.stats[top].status)}</td><td>${where(o)}</td></tr>`;
        return `<section class="band ghead"><div class="inner"><span class="kicker">${esc(T.kindsPlural[kind])}</span><h1>${esc(name)}</h1><p>${esc(fill(T.pg.typeIntro, { n: xs.length }))}</p></div></section>
<section class="wsec band"><div class="inner"><div class="cards">${xs.map(cardOf(base)).join("")}</div></div></section>
<section class="wsec band"><div class="inner"><h2>${esc(T.ui.statsTitle)}</h2><div class="tscroll"><table class="stat-table type-table"><thead><tr><th></th><th class="r">${esc(T.stats.damage)} · ${esc(T.levels.base)}</th><th class="r">${esc(T.stats.damage)} · ${esc(T.levels.max)}</th><th class="r">${esc(T.stats.guardBreak)}</th><th class="r">${esc(T.stats.status)}</th><th>${esc(T.ui.whereToFind)}</th></tr></thead><tbody>${xs.map(row).join("")}</tbody></table></div></div></section>
<section class="wsec band"><div class="inner"><h2>${esc(T.pg.byType)}</h2>${typeLinks(base, type)}${guideLinks(base)}</div></section>`;
      });
    }
  }
  // Wo Long 2 : page d'avant-sortie (données de la démo Alpha), une par langue, sous /wo-long-2/.
  {
    const WLCSS = read("src/wolong2.css"), WLJS = read("src/wolong2.js"), WL = JSON.parse(read("data/wolong2/demo-2026-09.json")), WT = JSON.parse(read("src/locales-wolong2.json"));
    WT.fr = frNb(WT.fr);
    const rel = "wo-long-2/index.html";
    for (const [lang, T] of Object.entries(LANGS)) {
      if (!WT[lang]) continue;
      const W = WT[lang], P = PREFIX[lang], path = `${P}${rel}`, base = depthBase(path);
      const date = new Intl.DateTimeFormat(T.lang.locale, { day: "numeric", month: "long", year: "numeric" }).format(new Date(WL.release + "T12:00:00Z"));
      const v = { date, platforms: WL.platforms.join(", ") };
      const faq = W.faq.map(([q, a]) => [fill(q, v), fill(a, v)]);
      const hd = `<title>${esc(W.title)}</title>\n<meta name="description" content="${esc(W.desc)}">\n${headTags(rel, lang, Object.keys(WT))}\n` +
        (SITE.siteUrl ? [`<meta property="og:type" content="website">`, `<meta property="og:site_name" content="InkBuilds">`, `<meta property="og:title" content="${esc(W.title)}">`, `<meta property="og:description" content="${esc(W.desc)}">`, `<meta property="og:url" content="${absUrl(lang, rel)}">`, `<meta property="og:image" content="${SITE.siteUrl.replace(/\/$/, "")}/assets/og/wo-long-2.jpg">`, `<meta property="og:image:width" content="1200">`, `<meta property="og:image:height" content="630">`, `<meta name="twitter:card" content="summary_large_image">`].join("\n") + "\n" : "") +
        jsonLd({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }) + "\n" +
        jsonLd({ "@context": "https://schema.org", "@type": "WebApplication", name: "Wo Long 2 Build Planner", url: absUrl(lang, rel), applicationCategory: "GameApplication", operatingSystem: "Any", inLanguage: T.lang.locale, offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, description: W.desc }) + "\n" +
        `<style>\n${WLCSS.replaceAll("%BASE%", base)}</style>\n`;
      const langs = Object.values(LANGS).filter((L) => WT[L.lang.code]).map((L) => `<a href="${base}${PREFIX[L.lang.code]}${rel}" hreflang="${L.lang.code}"${L.lang.code === lang ? ' aria-current="true"' : ""}>${L.lang.name}</a>`).join("");
      const foot = `<a href="${base}${P}games/index.html">${esc(T.hub.all)}</a> · ${aboutLink(T, base)} · <a href="${base}${legalPath(lang)}">${esc(T.footer.legal)}</a>`;
      const body = wolongBody({ WL, W, T, lang, base, home: `${base}${P}${rel}`, langs, faq: { date, list: faq }, js: WLJS, foot, esc, fill, json });
      files[path] = page(T.lang.locale, hd, body);
    }
  }
  const FONTS = (base) => `${fontCss(base)}<style>\n${CSS}</style>\n`;
  // Page InkBuilds : le seul endroit qui présente les deux jeux (les planners ne se citent pas entre eux).
  {
    const wlLangs = Object.keys(JSON.parse(read("src/locales-wolong2.json"))), rel = "games/index.html", hero = g.items.find((i) => i.id === "infernal-rouge");
    for (const [lang, T] of Object.entries(LANGS)) {
      const P = PREFIX[lang], path = `${P}${rel}`, base = depthBase(path), H = T.hub, wl = `${base}${wlLangs.includes(lang) ? P : ""}wo-long-2/index.html`;
      const links = [["builds/index.html", T.nav.builds], ["tier-list/index.html", T.nav.tier], ["locations/index.html", T.nav.locations]].map(([h, t]) => `<a href="${base}${P}${h}">${esc(t)}</a>`).join("");
      const hd = `<title>${esc(H.title)}</title>\n<meta name="description" content="${esc(H.desc)}">\n${headTags(rel, lang)}\n${ogTags(H.title, H.desc, "planner.jpg", rel, lang).replace("Phantom Blade Zero Build Planner", "InkBuilds")}\n` +
        jsonLd({ "@context": "https://schema.org", "@type": "WebSite", name: "InkBuilds", url: absUrl("en", "index.html") }) + `\n${FONTS(base)}`;
      const lg = Object.values(LANGS).map((L) => `<a href="${base}${PREFIX[L.lang.code]}${rel}" hreflang="${L.lang.code}"${L.lang.code === lang ? ' aria-current="true"' : ""}>${L.lang.name}</a>`).join("");
      files[path] = page(T.lang.locale, hd, `<header class="top band"><div class="inner"><span class="brand"><a href="${base}${P}${rel}">InkBuilds</a></span><details class="langs"><summary>${lang.toUpperCase()}</summary><div class="langs-menu">${lg}</div></details></div></header>
<main class="ink band"><div class="inner"><h1>InkBuilds</h1><p class="ink-i">${esc(H.intro)}</p>
<div class="ink-g"><a class="ink-t" href="${base}${P}index.html"><span class="ink-v"><img src="${base}assets/weapons/${hero.image}" alt=""></span><b>Phantom Blade Zero</b><span>${esc(H.pbz)}</span></a><p class="ink-l">${links}</p></div>
<div class="ink-g wl"><a class="ink-t" href="${wl}"><span class="ink-v" lang="zh" aria-hidden="true">臥龍</span><b>Wo Long 2: Wings of Ember</b><span>${esc(H.wl2)}</span></a></div>
</div></main><footer class="band"><div class="inner"><p>${aboutLink(T, base)} · <a href="${base}${legalPath(lang)}">${esc(T.footer.legal)}</a></p></div></footer>`);
    }
  }
  for (const lang of Object.keys(LEGAL)) {
    const T = LANGS[lang], path = legalPath(lang), base = depthBase(path);
    const hd = `<title>${esc(T.footer.legal)} · Phantom Blade Zero Build Planner</title>\n<meta name="robots" content="noindex">\n${FONTS(base)}`;
    files[path] = page(T.lang.locale, hd, sub0(g, header(T, base, "index.html", `${base}${PREFIX[lang]}index.html`, g, "legal")) + `<main class="band"><div class="inner legal">${legalBody(lang, g.updated)}</div></main>` + footer(T, base));
  }
  for (const lang of PL) {
    const T = LANGS[lang], fr = lang === "fr", path = patchPath(lang), base = depthBase(path), nb = fr ? frNb : (x) => x;
    const u = (c) => `${SITE.siteUrl.replace(/\/$/, "")}/${patchPath(c).replace(/index\.html$/, "")}`, last = PATCHES[0];
    const X = fr ? { t: `Notes de patch Phantom Blade Zero (${last.v}) : les armes qui changent`, d: `Ce que chaque mise à jour de Phantom Blade Zero change pour tes armes : Soft Snake Sword, War Wagon, Bastion et le reste du patch ${last.v}.`, h: "Patchs de Phantom Blade Zero", i: "Ce que chaque mise à jour change pour tes armes, avec le plus récent en premier. Aucun des deux patchs n'a publié de nouveaux chiffres de dégâts : le planner garde donc ses stats actuelles.", w: "Armes touchées", o: "Le reste", n: "Aucun changement de stats ou de compétences d'arme annoncé.", s: "Notes complètes sur Steam" }
      : { t: `Phantom Blade Zero Patch Notes (${last.v}): Weapon Changes`, d: `What each Phantom Blade Zero update changes for your weapons: Soft Snake Sword, War Wagon, Bastion and the rest of patch ${last.v}.`, h: "Phantom Blade Zero patches", i: "What each update changes for your weapons, newest first. Neither patch published new damage numbers, so the planner keeps its current stats.", w: "Weapons affected", o: "Everything else", n: "No weapon stat or skill changes announced.", s: "Full notes on Steam" };
    const hd = `<title>${esc(X.t)}</title>\n<meta name="description" content="${esc(X.d)}">\n${SITE.siteUrl ? `<link rel="canonical" href="${u(lang)}">\n${PL.map((c) => `<link rel="alternate" hreflang="${c}" href="${u(c)}">`).join("\n")}\n<link rel="alternate" hreflang="x-default" href="${u("en")}">\n` : ""}${ogTags(X.t, X.d, "planner.jpg", "patches/index.html", lang)}\n${FONTS(base)}`;
    const by = Object.fromEntries(g.items.map((i) => [i.id, i])), day = (d) => new Intl.DateTimeFormat(T.lang.locale, { day: "numeric", month: "long", year: "numeric" }).format(new Date(d + "T12:00:00Z"));
    const body = `<section class="band ghead"><div class="inner"><h1>${esc(X.h)}</h1><p>${esc(nb(X.i))}</p></div></section>` + PATCHES.map((x) => `<section class="wsec band patch" id="v${x.v}"><div class="inner"><h2>${esc(x.v)} <small><time datetime="${x.date}">${day(x.date)}</time></small></h2>
<h3>${esc(X.w)}</h3>${Object.keys(x.weapons).length ? `<ul class="patch-w">${Object.entries(x.weapons).map(([id, t]) => `<li><a href="${base}${PREFIX[lang]}weapons/${id}/index.html"><img src="${base}assets/thumbs/${by[id].image}" alt="" loading="lazy">${esc(by[id].name)}</a><p>${esc(nb(t[lang]))}</p></li>`).join("")}</ul>` : `<p>${esc(X.n)}</p>`}
<h3>${esc(X.o)}</h3><ul class="advice">${x.rest[lang].map((l) => `<li>${esc(nb(l))}</li>`).join("")}</ul><p class="guide-links"><a href="${esc(x.src)}" rel="noopener" target="_blank">${esc(X.s)}</a></p></div></section>`).join("\n");
    files[path] = page(T.lang.locale, hd, sub0(g, header(T, base, "index.html", `${base}${PREFIX[lang]}index.html`, g, "patches")) + `<main>${body}</main>` + footer(T, base));
  }
  for (const lang of Object.keys(ABOUT)) {
    const T = LANGS[lang], path = aboutPath(lang), base = depthBase(path);
    const title = lang === "fr" ? "À propos · Phantom Blade Zero Build Planner" : "About · Phantom Blade Zero Build Planner";
    const desc = lang === "fr" ? "Qui fait ce site de fan, d’où viennent les stats des armes de Phantom Blade Zero, comment sont faits la tier list et les builds, et comment nous contacter." : "Who makes this fan site, where the Phantom Blade Zero weapon stats come from, how the tier list and builds are made, and how to get in touch.";
    const alt = Object.keys(ABOUT).map((c) => SITE.siteUrl ? `<link rel="alternate" hreflang="${c}" href="${SITE.siteUrl.replace(/\/$/, "")}/${aboutPath(c).replace(/index\.html$/, "")}">` : "").join("\n");
    const hd = `<title>${esc(title)}</title>\n<meta name="description" content="${esc(desc)}">\n${SITE.siteUrl ? `<link rel="canonical" href="${SITE.siteUrl.replace(/\/$/, "")}/${path.replace(/index\.html$/, "")}">\n` : ""}${alt}\n${FONTS(base)}`;
    const body = ABOUT[lang].replaceAll("{{CONTACT}}", contactHtml(lang)).replaceAll("{{LEGAL}}", `${base}${legalPath(lang)}`);
    files[path] = page(T.lang.locale, hd, sub0(g, header(T, base, "index.html", `${base}${PREFIX[lang]}index.html`, g, "about")) + `<main class="band"><div class="inner legal">${body}</div></main>` + footer(T, base));
  }
  { const T = LANGS.en, F = LANGS.fr;
    files["404.html"] = page("en", `<title>${esc(T.notFound.title)} · Phantom Blade Zero Build Planner</title>\n<meta name="robots" content="noindex">\n${FONTS("/")}`,
      sub0(g, header(T, "/", "index.html", "/index.html", g, "404")) + `<main class="band"><div class="inner legal nf"><p class="kicker">404</p><h1>${esc(T.notFound.title)}</h1><p>${esc(T.notFound.text)}</p><p><a class="btn" href="/">${esc(T.notFound.back)}</a></p>` +
      (F ? `<p lang="fr" class="trust">${esc(F.notFound.text)} <a href="/fr/">${esc(F.notFound.back)}</a></p>` : "") + `</div></main>` + footer(T, "/")); }
  const frag = files.__fragment; delete files.__fragment;
  // En ligne, Cloudflare redirige /x/index.html vers /x/ : les liens internes pointent donc directement vers le dossier
  // (sinon Google signale des « pages avec redirection »). En local (file://), on garde index.html.
  const clean = process.env.CF_PAGES && !process.env.KEEP_INDEX ? (h) => h.replace(/href="([^"#?:]*?)index\.html(#[^"]*)?"/g, (m, dir, hash) => (dir === "" || dir.endsWith("/") ? `href="${dir || "./"}${hash || ""}"` : m)) : (h) => h;
  for (const [p, html] of Object.entries(files)) { mkdirSync(dirname(join(out, p)), { recursive: true }); writeFileSync(join(out, p), clean(html)); }
  cpSync(join(root, "assets"), join(out, "assets"), { recursive: true });
  writeFileSync(join(out, EPEE_FILE), EPEE);
  if (existsSync(join(root, "static"))) cpSync(join(root, "static"), out, { recursive: true });
  if (SITE.siteUrl) {
    const u = SITE.siteUrl.replace(/\/$/, "");
    const LM = join(root, "data/lastmod.json"), seen = existsSync(LM) ? JSON.parse(readFileSync(LM, "utf8")) : {}, now = new Date().toISOString().slice(0, 10), mod = {};
    for (const [p, h] of Object.entries(files)) {
      const main = (h.match(/<main[\s\S]*<\/main>/) || [h])[0].replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      const k = createHash("sha1").update((h.match(/<title>.*?<\/title>/) || [""])[0] + (h.match(/name="description" content="[^"]*"/) || [""])[0] + main).digest("hex").slice(0, 10);
      mod[p] = seen[p] && seen[p][0] === k ? seen[p] : [k, now];
    }
    writeFileSync(LM, JSON.stringify(mod, null, 0).replace(/\],/g, "],\n") + "\n");
    writeFileSync(join(out, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(files).filter((p) => p !== "404.html" && !p.includes("legal/")).map((p) => `  <url><loc>${u}/${p.replace(/index\.html$/, "")}</loc><lastmod>${mod[p][1]}</lastmod></url>`).join("\n")}\n</urlset>\n`);
    writeFileSync(join(out, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${u}/sitemap.xml\n`);
  }
  // Aperçu : même arborescence, mais la page d'accueil en fragment
  const prev = join(root, "dist/preview");
  rmSync(prev, { recursive: true, force: true });
  cpSync(out, prev, { recursive: true });
  writeFileSync(join(prev, "index.html"), frag);
  console.log(`ok  ${g.id}  ${Object.keys(files).length} pages, ${g.items.length} armes`);
}
