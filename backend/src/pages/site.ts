/**
 * Shared shell for the public site pages ("/", "/comment-ca-marche", "/gratuit", "/faq", "/confidentialite"):
 * SEO head, top nav, footer, FR/EN switch and the common stylesheet.
 *
 * Every page ships both languages: t(fr, en) prints two spans and CSS shows the one matching <html lang>.
 * publicHtml() (util.ts) adds favicons, manifest, theme-color and DataFast before </head>: don't repeat them here.
 * Inline scripts are String.raw and contain no backticks or "${".
 */

export const SITE_URL = "https://openportal.store";
export const GITHUB_URL = "https://github.com/riderx/portal-home";
const OG_IMAGE = `${SITE_URL}/og-image.png`;

// ---------- text helpers ----------

/** French typography: no line break before ? ! : ; » € % nor after «. */
export const frText = (s: string) => s.replace(/ ([?!:;»€%])/g, "\u00a0$1").replace(/« /g, "«\u00a0");

/** Bilingual inline HTML. Both arguments are trusted markup written in this repo. */
export const t = (fr: string, en: string) => `<span class="fr">${frText(fr)}</span><span class="en" lang="en">${en}</span>`;

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** aria-label in both languages (swapped by the language switch). */
export const aria = (fr: string, en: string) =>
  `aria-label="${attr(frText(fr))}" data-aria-fr="${attr(frText(fr))}" data-aria-en="${attr(en)}"`;

export const plainText = (html: string) => frText(html.replace(/<[^>]+>/g, "")).replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&");

// ---------- icons (24×24, stroke = currentColor) ----------

const ICONS = {
  photo: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m4 17 4.8-4.4 3.4 3 3.6-3.8 4.7 4.6"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  video: '<rect x="3" y="6.5" width="12.5" height="11" rx="2.5"/><path d="m15.5 11 5-2.8v7.6l-5-2.8z"/>',
  phone: '<path d="M5 4.5h3.2l1.6 4.2-2 1.5a11.5 11.5 0 0 0 6 6l1.5-2 4.2 1.6V19a1.6 1.6 0 0 1-1.7 1.6A15.6 15.6 0 0 1 3.4 6.2 1.6 1.6 0 0 1 5 4.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  cloud: '<path d="M7 18.5a4 4 0 0 1-.4-8A5.6 5.6 0 0 1 17.4 12a3.3 3.3 0 0 1-.4 6.5z"/>',
  rain: '<path d="M7 14.5a3.8 3.8 0 0 1-.4-7.6A5.6 5.6 0 0 1 17.4 8a3.3 3.3 0 0 1-.4 6.5z"/><path d="m8.5 18-.8 2M12.5 18l-.8 2M16.5 18l-.8 2"/>',
  partly: '<path d="M8.4 7.2a3.4 3.4 0 0 1 5.8-1.6M9.8 2.6v1M4.6 5l.8.8M15 3.4l-.7.8"/><path d="M7.4 19.5a3.8 3.8 0 0 1-.4-7.6 5.4 5.4 0 0 1 10.4 1.3 3.2 3.2 0 0 1-.4 6.3z"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.2V12l3.2 2"/>',
  screen: '<rect x="3" y="4.5" width="18" height="12" rx="2.5"/><path d="M9.5 16.5 8.5 20h7l-1-3.5"/>',
  send: '<path d="M20.5 4 3.5 10.6l6.2 2.6L12.4 20z"/><path d="m9.7 13.2 4.3-3.6"/>',
  qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2.5v2.5H14zM20 14v2M17.5 20H20v-1.5M14 20h.5"/>',
  sliders: '<path d="M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9"/><circle cx="15" cy="7.5" r="2"/><circle cx="9" cy="16.5" r="2"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 0 1-13.3 4.8M4.5 12a7.5 7.5 0 0 1 13.3-4.8"/><path d="M18.5 3.5v4h-4M5.5 20.5v-4h4"/>',
  shield: '<path d="M12 3.5 5 6v5.5c0 4.3 2.9 7.4 7 9 4.1-1.6 7-4.7 7-9V6z"/><path d="m9.2 12 2 2 3.6-3.9"/>',
  key: '<circle cx="8" cy="15.5" r="4"/><path d="m11 12.5 8.5-8.5M16 7.5l2.5 2.5M13.5 10l1.8 1.8"/>',
  layers: '<path d="m12 4 8.5 4.3L12 12.6 3.5 8.3z"/><path d="m4 12.2 8 4 8-4M4 16l8 4 8-4"/>',
  code: '<path d="m8.5 7.5-5 4.5 5 4.5M15.5 7.5l5 4.5-5 4.5M13.4 5l-2.8 14"/>',
  usb: '<path d="M12 3v14.5M12 3 9.8 5.8M12 3l2.2 2.8M12 14.5l-4.5-2.7V9.5M12 12l4.5-2.7V7.5"/><circle cx="12" cy="19.3" r="1.7"/><circle cx="7.5" cy="8.3" r="1.2"/><path d="M15.4 5.3h2.2v2.2h-2.2z"/>',
  laptop: '<rect x="5" y="5" width="14" height="10" rx="1.8"/><path d="M2.5 18.5h19"/>',
  heart: '<path d="M12 19.5S4 15 4 9.4A4.1 4.1 0 0 1 8.2 5.2c1.7 0 3 .9 3.8 2.4.8-1.5 2.1-2.4 3.8-2.4A4.1 4.1 0 0 1 20 9.4c0 5.6-8 10.1-8 10.1z"/>',
  eye: '<path d="M2.8 12S6.2 6 12 6s9.2 6 9.2 6-3.4 6-9.2 6-9.2-6-9.2-6z"/><circle cx="12" cy="12" r="2.6"/>',
  chart: '<path d="M4 4v16h16"/><path d="M8.5 16v-4M13 16V8M17.5 16v-6"/>',
  bug: '<path d="M12 8.5v3.8M12 15.4v.1"/><path d="M10.6 4.5 3.4 17a1.6 1.6 0 0 0 1.4 2.5h14.4a1.6 1.6 0 0 0 1.4-2.5L13.4 4.5a1.6 1.6 0 0 0-2.8 0z"/>',
  undo: '<path d="M8.5 5 4 9.5 8.5 14"/><path d="M4.5 9.5h9.3a5.2 5.2 0 0 1 0 10.4H9"/>',
  check: '<path d="m5 12.5 4.6 4.6L19 7.5"/>',
  arrow: '<path d="M4.5 12h15M13.5 6l6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  menu: '<path d="M4 8h16M4 16h16"/>',
} as const;

export type IconName = keyof typeof ICONS;

export const icon = (name: IconName, cls = "") =>
  `<svg class="i${cls ? ` ${cls}` : ""}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;

// ---------- shared blocks ----------

export const btn = (href: string, fr: string, en: string, kind: "primary" | "ghost" = "primary") =>
  `<a class="btn ${kind}" href="${href}">${t(fr, en)}</a>`;

export const more = (href: string, fr: string, en: string) => `<a class="more" href="${href}">${t(fr, en)}${icon("arrow")}</a>`;

export interface Point {
  icon: IconName;
  title: [fr: string, en: string];
  body: [fr: string, en: string];
}

/** Icon + title + sentence, one per line. */
export const points = (list: Point[]) =>
  `<ul class="points">${list
    .map((p) => `<li><span class="ico">${icon(p.icon)}</span><div><h3>${t(...p.title)}</h3><p>${t(...p.body)}</p></div></li>`)
    .join("")}</ul>`;

/** Two-column rows for long explanations: title on the left, text on the right. body = full HTML (paragraphs, lists). */
export const rows = (list: { id?: string; icon: IconName; title: [string, string]; body: string }[]) =>
  `<div class="rows">${list
    .map(
      (r) =>
        `<section class="row"${r.id ? ` id="${r.id}"` : ""}><h3><span class="ico">${icon(r.icon)}</span><span>${t(...r.title)}</span></h3><div class="prose">${r.body}</div></section>`,
    )
    .join("")}</div>`;

export const accordion = (id: string, q: [string, string], a: [string, string]) =>
  `<details class="qa" id="${id}"><summary><span>${t(...q)}</span>${icon("plus")}</summary><div class="qa-a">${t(...a)}</div></details>`;

export const pageHead = (h1: [string, string], lead: [string, string], extra = "") =>
  `<section class="page-head"><div class="wrap"><h1>${t(...h1)}</h1><p class="lead">${t(...lead)}</p>${extra}</div></section>`;

export const closing = (h2: [string, string], p: [string, string], actions: string) =>
  `<section class="closing"><div class="wrap"><h2>${t(...h2)}</h2><p>${t(...p)}</p><div class="cta">${actions}</div></div></section>`;

/** Puts Meta's home screen back (same commands as the README). */
export const RESTORE_COMMANDS = [
  "adb shell pm enable com.facebook.alohaapps.launcher",
  "adb shell cmd package set-home-activity com.facebook.alohaapps.launcher/com.facebook.aloha.app.home.touch.HomeActivity",
  "adb uninstall app.portalhome",
  "adb uninstall app.portalhome.updater",
].join("\n");

export const restoreCode = () =>
  `<pre class="code" tabindex="0" role="region" ${aria("Commandes pour remettre l’écran de Meta", "Commands to restore Meta’s home screen")}><code>${RESTORE_COMMANDS}</code></pre>`;

// ---------- layout ----------

const NAV: { href: string; label: [string, string] }[] = [
  { href: "/comment-ca-marche", label: ["Comment ça marche", "How it works"] },
  { href: "/gratuit", label: ["Pourquoi gratuit", "Why it’s free"] },
  { href: "/faq", label: ["FAQ", "FAQ"] },
  { href: "/confidentialite", label: ["Confidentialité", "Privacy"] },
];

const navLinks = (path: string) =>
  NAV.map((n) => `<a href="${n.href}"${n.href === path ? ' aria-current="page"' : ""}>${t(...n.label)}</a>`).join("");

const brand = (home: boolean) =>
  `<a class="brand" href="/"${home ? ' aria-current="page"' : ""}><img src="/logo.svg" alt="" width="34" height="34"><span>Portal Home</span></a>`;

const header = (path: string) => `<header class="top"><div class="wrap">
  ${brand(path === "/")}
  <nav class="links" ${aria("Navigation principale", "Main navigation")}>${navLinks(path)}</nav>
  <div class="tools">
    <div class="lang" role="group" aria-label="Langue / Language">
      <button type="button" data-lang="fr" aria-pressed="true" aria-label="Français">FR</button><button type="button" data-lang="en" aria-pressed="false" aria-label="English">EN</button>
    </div>
    <a class="account" href="/compte">${t("Mon compte", "Account")}</a>
    <a class="btn primary small" href="/inscription">${t("Créer mon Portal", "Set up my Portal")}</a>
    <details class="menu">
      <summary ${aria("Menu", "Menu")}>${icon("menu")}</summary>
      <nav ${aria("Menu", "Menu")}>${navLinks(path)}<a href="/compte">${t("Mon compte", "Account")}</a><a class="btn primary" href="/inscription">${t("Créer mon Portal", "Set up my Portal")}</a></nav>
    </details>
  </div>
</div></header>`;

const footer = () => `<footer><div class="wrap">
  <div class="f-brand">
    ${brand(false)}
    <p>${t("Une seconde vie pour les Meta Portal, au service des grands-parents et de ceux qui les aiment.", "A second life for Meta Portals, for grandparents and the people who love them.")}</p>
  </div>
  <nav ${aria("Découvrir", "Discover")}>
    <h2>${t("Découvrir", "Discover")}</h2>
    <a href="/">${t("Accueil", "Home")}</a>${navLinks("")}
  </nav>
  <nav ${aria("Votre Portal", "Your Portal")}>
    <h2>${t("Votre Portal", "Your Portal")}</h2>
    <a href="/inscription">${t("Créer mon Portal", "Set up my Portal")}</a>
    <a href="/installer">${t("Installer", "Install")}</a>
    <a href="/compte">${t("Mon compte", "Account")}</a>
  </nav>
  <nav ${aria("Projet", "Project")}>
    <h2>${t("Projet", "Project")}</h2>
    <a href="${GITHUB_URL}" rel="noopener">${t("Code sur GitHub", "Code on GitHub")}</a>
  </nav>
  <div class="f-legal">
    <p>${t('Mesure d’audience respectueuse via <a href="https://datafa.st/" rel="noopener">DataFast</a>, aucune publicité.', 'Privacy-friendly analytics via <a href="https://datafa.st/" rel="noopener">DataFast</a>, no ads.')}</p>
    <p>${t("Portal Home est un projet indépendant, non affilié à Meta. « Portal » est une marque de Meta Platforms.", "Portal Home is an independent project, not affiliated with Meta. “Portal” is a trademark of Meta Platforms.")}</p>
  </div>
</div></footer>`;

export interface PageOptions {
  /** Canonical path, also used to mark the active nav link. */
  path: string;
  title: [fr: string, en: string];
  /** French: the crawled default. */
  description: string;
  main: string;
  /** Page-only CSS, added after the shared stylesheet. */
  css?: string;
  /** Page-only inline script (no backticks, no "${"). */
  script?: string;
  jsonLd?: unknown;
}

export function sitePage(o: PageOptions): string {
  const title = attr(frText(o.title[0]));
  const desc = attr(frText(o.description));
  const url = SITE_URL + o.path;
  const alt = attr("Portal Home — un écran simple pour nos aînés sur Meta Portal");
  return `<!doctype html>
<html lang="fr" data-title-fr="${title}" data-title-en="${attr(o.title[1])}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Portal Home">
<meta property="og:locale" content="fr_FR">
<meta property="og:locale:alternate" content="en_US">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="${OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${alt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<meta name="twitter:image" content="${OG_IMAGE}">
<meta name="twitter:image:alt" content="${alt}">
${o.jsonLd ? `<script type="application/ld+json">${JSON.stringify(o.jsonLd).replace(/</g, "\\u003c")}</script>\n` : ""}<script>${LANG_EARLY}</script>
<style>${CSS}${o.css ?? ""}</style>
</head>
<body>
<a class="skip" href="#main">${t("Aller au contenu", "Skip to content")}</a>
${header(o.path)}
<main id="main">
${o.main}
</main>
${footer()}
<script>${SITE_SCRIPT}${o.script ?? ""}</script>
</body></html>`;
}

// Before first paint, so an English reader never sees a flash of French.
const LANG_EARLY = String.raw`try { if (localStorage.getItem("ph.lang") === "en") document.documentElement.lang = "en"; } catch (e) {}`;

const SITE_SCRIPT = String.raw`
(function () {
  var root = document.documentElement;
  var buttons = document.querySelectorAll(".lang button");
  var labelled = document.querySelectorAll("[data-aria-fr]");
  function apply(l) {
    var i;
    root.lang = l;
    document.title = root.getAttribute("data-title-" + l);
    for (i = 0; i < buttons.length; i++) buttons[i].setAttribute("aria-pressed", String(buttons[i].getAttribute("data-lang") === l));
    for (i = 0; i < labelled.length; i++) labelled[i].setAttribute("aria-label", labelled[i].getAttribute("data-aria-" + l));
  }
  apply(root.lang === "en" ? "en" : "fr");
  for (var i = 0; i < buttons.length; i++) buttons[i].addEventListener("click", function () {
    var l = this.getAttribute("data-lang");
    apply(l);
    try { localStorage.setItem("ph.lang", l); } catch (e) {}
  });

  var menu = document.querySelector(".menu");
  document.addEventListener("click", function (e) { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && menu.open) { menu.open = false; menu.querySelector("summary").focus(); }
  });

  // A link to one question (/faq#...) opens it.
  function openTarget() {
    var el = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    if (el && el.tagName === "DETAILS") el.open = true;
  }
  openTarget();
  window.addEventListener("hashchange", openTarget);
})();
`;

const CSS = String.raw`
:root { color-scheme:dark; --bg:#16120F; --s1:#211B16; --s2:#2A221C; --ink:#F3EEE6; --muted:#B5AA9B; --accent:#F29B4B; --accent-ink:#1d140c; --line:#3A3029; --r:22px; }
*, *::before, *::after { box-sizing:border-box; }
html { scroll-behavior:smooth; -webkit-text-size-adjust:100%; }
body { margin:0; background:var(--bg); color:var(--ink); font:18px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; -webkit-font-smoothing:antialiased; overflow-wrap:break-word; }
html:not([lang="en"]) .en, html[lang="en"] .fr { display:none !important; }
h1, h2, h3, p, ul, ol { margin:0; }
ul, ol { padding:0; list-style:none; }
h1, h2, h3 { text-wrap:balance; }
p { text-wrap:pretty; }
h1 { font-size:clamp(38px,5vw,62px); line-height:1.04; letter-spacing:-.035em; font-weight:720; }
h2 { font-size:clamp(29px,3.5vw,44px); line-height:1.1; letter-spacing:-.028em; font-weight:700; }
h3 { font-size:20px; line-height:1.3; letter-spacing:-.012em; font-weight:650; }
a { color:var(--accent); text-underline-offset:.2em; text-decoration-thickness:1px; }
q { quotes:none; color:var(--ink); }
code { font:.9em/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; }
:focus-visible { outline:3px solid #FFD2A1; outline-offset:3px; border-radius:6px; }
[id] { scroll-margin-top:96px; }
.wrap { width:100%; max-width:1200px; margin:0 auto; padding:0 24px; }
.lead { font-size:clamp(19px,1.7vw,22px); line-height:1.5; color:var(--muted); max-width:34em; text-wrap:balance; }
.i { width:1.35em; height:1.35em; flex:none; display:block; }
.ico { width:44px; height:44px; border-radius:13px; background:var(--s2); border:1px solid var(--line); color:var(--accent); display:grid; place-items:center; flex:none; font-size:17px; }
.skip { position:absolute; left:16px; top:-80px; z-index:30; background:var(--accent); color:var(--accent-ink); padding:10px 16px; border-radius:10px; }
.skip:focus { top:12px; }

.btn { display:inline-flex; align-items:center; justify-content:center; min-height:54px; padding:12px 26px; border-radius:15px; border:1px solid transparent; font-weight:650; font-size:18px; line-height:1.25; text-align:center; text-decoration:none; transition:background-color .2s, border-color .2s, transform .2s; }
.btn.primary { background:var(--accent); color:var(--accent-ink); }
.btn.primary:hover { background:#FFB06A; }
.btn.ghost { border-color:#5a4a3e; color:var(--ink); }
.btn.ghost:hover { border-color:var(--accent); background:#f29b4b14; }
.btn:active { transform:translateY(1px); }
.btn.small { min-height:42px; padding:8px 17px; font-size:15.5px; border-radius:12px; }
.btn:focus-visible { border-radius:15px; }
.cta { display:flex; flex-wrap:wrap; gap:12px; }
.more { display:inline-flex; align-items:center; gap:8px; font-weight:600; text-decoration:none; padding:6px 0; }
.more .i { width:1.1em; height:1.1em; transition:transform .2s; }
.more:hover { text-decoration:underline; }
.more:hover .i { transform:translateX(4px); }

header.top { position:sticky; top:0; z-index:20; background:#16120fe0; -webkit-backdrop-filter:blur(14px); backdrop-filter:blur(14px); border-bottom:1px solid #3a302980; }
header.top .wrap { display:flex; align-items:center; gap:20px; min-height:70px; }
.brand { display:inline-flex; align-items:center; gap:11px; color:var(--ink); text-decoration:none; font-weight:700; font-size:19px; letter-spacing:-.02em; white-space:nowrap; }
.brand img { width:34px; height:34px; border-radius:10px; display:block; }
.links { display:flex; gap:4px; margin-left:12px; }
.links a, .account { color:var(--muted); text-decoration:none; font-size:15.5px; padding:9px 11px; border-radius:10px; white-space:nowrap; transition:color .2s; }
.links a:hover, .account:hover { color:var(--ink); }
.links a[aria-current] { color:var(--ink); background:var(--s2); }
.tools { display:flex; align-items:center; gap:8px; margin-left:auto; }
.lang { display:flex; border:1px solid var(--line); border-radius:11px; padding:3px; }
.lang button { font:600 14px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; min-width:38px; min-height:34px; border:0; border-radius:8px; background:none; color:var(--muted); cursor:pointer; transition:color .2s, background-color .2s; }
.lang button:hover { color:var(--ink); }
.lang button[aria-pressed="true"] { background:var(--s2); color:var(--ink); }
.menu { display:none; }
.menu summary { list-style:none; cursor:pointer; width:44px; height:44px; display:grid; place-items:center; border:1px solid var(--line); border-radius:12px; }
.menu summary::-webkit-details-marker { display:none; }
.menu nav { position:absolute; left:16px; right:16px; top:calc(100% + 8px); display:grid; background:var(--s1); border:1px solid var(--line); border-radius:20px; padding:10px; box-shadow:0 24px 60px #000a; }
.menu nav a:not(.btn) { color:var(--ink); text-decoration:none; padding:13px 14px; border-radius:12px; }
.menu nav a[aria-current] { background:var(--s2); }
.menu nav .btn { margin-top:8px; }

.sec { padding:clamp(64px,8vw,112px) 0; }
.sec + .sec { padding-top:0; }
.sec-head { max-width:44rem; margin-bottom:clamp(28px,3.5vw,48px); }
.sec-head p { color:var(--muted); font-size:19px; margin-top:14px; }
.page-head { padding:clamp(56px,8vw,104px) 0 clamp(44px,5vw,72px); background:radial-gradient(60rem 30rem at 12% -30%,#f29b4b2b,transparent 70%); }
.page-head h1 { max-width:15em; }
.page-head .lead { margin-top:22px; }
.page-head .cta { margin-top:30px; }

.panel { background:var(--s1); border:1px solid var(--line); border-radius:28px; padding:clamp(24px,3.4vw,44px); }
.panel.warm { background:linear-gradient(160deg,#4a2f1a,#2b1f16 62%); border-color:#5f4229; }
.panel.warm .ico { background:#f29b4b24; border-color:#7a5533; }
.panel.warm p { color:#dccab5; }
.points { display:grid; gap:24px; }
.points li { display:flex; gap:16px; }
.points p { color:var(--muted); font-size:17px; margin-top:3px; }

.rows { border-bottom:1px solid var(--line); }
.row { display:grid; grid-template-columns:5fr 7fr; gap:16px 48px; padding:34px 0; border-top:1px solid var(--line); }
.row > h3 { display:flex; gap:16px; align-items:center; align-self:start; font-size:23px; letter-spacing:-.018em; line-height:1.22; }
.prose { color:var(--muted); max-width:40em; min-width:0; }
.prose > * + * { margin-top:14px; }
.prose strong, .prose b { color:var(--ink); font-weight:620; }
.dots { display:grid; gap:9px; }
.dots li { position:relative; padding-left:22px; }
.dots li::before { content:""; position:absolute; left:3px; top:.68em; width:6px; height:6px; border-radius:50%; background:var(--accent); }
.code { background:#0e0b09; border:1px solid var(--line); border-radius:14px; padding:16px 18px; overflow-x:auto; font-size:14.5px; color:#dccfb9; margin:0; }
.prose .code { margin-top:14px; }
.fine { font-size:15.5px; color:var(--muted); }

.qa { border-top:1px solid var(--line); }
.qa:last-of-type { border-bottom:1px solid var(--line); }
.qa summary { list-style:none; cursor:pointer; display:flex; align-items:center; justify-content:space-between; gap:20px; padding:20px 2px; font-size:19px; font-weight:600; line-height:1.35; letter-spacing:-.01em; transition:color .2s; }
.qa summary::-webkit-details-marker { display:none; }
.qa summary:hover { color:var(--accent); }
.qa summary .i { color:var(--accent); transition:transform .25s; }
.qa[open] summary .i { transform:rotate(45deg); }
.qa-a { color:var(--muted); padding:0 48px 24px 2px; max-width:42em; }

.closing { padding:clamp(72px,9vw,128px) 0; text-align:center; border-top:1px solid var(--line); background:radial-gradient(46rem 24rem at 50% 118%,#f29b4b4d,transparent 72%); }
.closing h2 { font-size:clamp(33px,4.4vw,54px); max-width:15em; margin:0 auto; }
.closing p { color:var(--muted); font-size:20px; max-width:32em; margin:18px auto 30px; text-wrap:balance; }
.closing .cta { justify-content:center; }

footer { border-top:1px solid var(--line); padding:56px 0 48px; font-size:16px; color:var(--muted); }
footer .wrap { display:grid; grid-template-columns:1.7fr 1fr 1fr 1fr; gap:40px; }
footer h2 { font-size:16px; letter-spacing:0; font-weight:650; color:var(--ink); margin-bottom:10px; }
footer nav a { display:block; width:fit-content; color:var(--muted); text-decoration:none; padding:5px 0; }
footer nav a:hover { color:var(--ink); text-decoration:underline; }
.f-brand p { margin-top:14px; max-width:20em; }
.f-legal { grid-column:1 / -1; border-top:1px solid var(--line); padding-top:24px; font-size:15px; display:grid; gap:4px; }
.f-legal a { color:inherit; }

@media (max-width:1100px) {
  .links, .account, .tools > .btn { display:none; }
  .menu { display:block; }
}
@media (max-width:820px) {
  .row { grid-template-columns:minmax(0,1fr); padding:28px 0; }
  footer .wrap { grid-template-columns:1fr 1fr; gap:32px 24px; }
  .f-brand { grid-column:1 / -1; }
}
@media (max-width:520px) {
  body { font-size:17px; }
  .wrap { padding:0 16px; }
  .cta .btn { width:100%; }
  .panel { border-radius:22px; }
  .qa-a { padding-right:8px; }
}
@media (prefers-reduced-motion:reduce) {
  html { scroll-behavior:auto; }
  *, *::before, *::after { animation:none !important; transition:none !important; }
}
`;
