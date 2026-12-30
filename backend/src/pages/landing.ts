/**
 * Public landing page ("/") for Portal Home — French first, with an English toggle (shell in site.ts).
 * The hero shows a drawn Portal with four switchable screens, modelled on the real app
 * (app/src/screens: Home, Card, ReminderAlert, Incoming). Its text scales with the frame (cqw units).
 */
import { accordion, aria, btn, closing, icon, type IconName, more, points, SITE_URL, sitePage, t } from "./site";
import { faqItems } from "./faq";

// ---------- hero: the Portal and its four screens ----------

/** Three "family photos" side by side, like the app's collage of tall photos. */
const COLLAGE = `<svg class="fill" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
<defs>
  <linearGradient id="pa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9955a"/><stop offset=".45" stop-color="#f7c07c"/><stop offset=".62" stop-color="#fbdca4"/></linearGradient>
  <linearGradient id="pb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a5a86"/><stop offset="1" stop-color="#c98a5e"/></linearGradient>
  <linearGradient id="pc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fb9c4"/><stop offset=".6" stop-color="#e8dcb4"/></linearGradient>
  <radialGradient id="pg"><stop offset="0" stop-color="#ffe6a6"/><stop offset="1" stop-color="#ffb45a" stop-opacity="0"/></radialGradient>
  <clipPath id="c1"><path d="M0 0h527v1000H0z"/></clipPath><clipPath id="c2"><path d="M537 0h526v1000H537z"/></clipPath><clipPath id="c3"><path d="M1073 0h527v1000h-527z"/></clipPath>
</defs>
<path d="M0 0h1600v1000H0z" fill="#14100d"/>
<g clip-path="url(#c1)">
  <path d="M0 0h527v1000H0z" fill="url(#pa)"/><circle cx="352" cy="500" r="64" fill="#fff0c9"/>
  <path d="M0 565h527v175H0z" fill="#c9785a"/><path d="M296 580h112M276 606h152M308 632h88M290 660h124" stroke="#fbdca4" stroke-width="7" stroke-linecap="round" opacity=".8"/>
  <path d="M0 728c120-34 330-10 527-30v302H0z" fill="#8a5a43"/><path d="M0 800c180-30 360 10 527-14v214H0z" fill="#774a38"/>
  <g fill="#38211a"><circle cx="196" cy="468" r="33"/><path d="M160 520q36-28 72 0l20 150h-22l-9 160h-22l-3-140-3 140h-22l-9-160h-22z"/><circle cx="318" cy="640" r="25"/><path d="M294 678q24-18 48 0l15 82h-17l-6 78h-14l-2-66-2 66h-14l-6-78h-17z"/><path d="M228 530 286 660M336 690l48-34" stroke="#38211a" stroke-width="15" stroke-linecap="round" fill="none"/></g>
</g>
<g clip-path="url(#c2)">
  <path d="M537 0h526v1000H537z" fill="url(#pb)"/>
  <g fill="#ffd79a" opacity=".32"><circle cx="610" cy="190" r="46"/><circle cx="760" cy="110" r="32"/><circle cx="930" cy="210" r="54"/><circle cx="1010" cy="90" r="28"/><circle cx="700" cy="330" r="26"/><circle cx="1004" cy="380" r="34"/></g>
  <circle cx="800" cy="500" r="300" fill="url(#pg)"/>
  <path d="M537 800h526v200H537z" fill="#6b3f2d"/><ellipse cx="800" cy="812" rx="216" ry="30" fill="#f4e6d0"/>
  <path d="M640 650h320v150q-160 34-320 0z" fill="#f7e3cb"/><path d="M640 650h320v44q-20 34-40 0-20 40-40 0-20 30-40 0-20 44-40 0-20 32-40 0-20 40-40 0-20 30-40 0-20 36-40 0z" fill="#d9694e"/><ellipse cx="800" cy="650" rx="160" ry="24" fill="#e88263"/>
  <g stroke-width="13" stroke-linecap="round"><path d="M710 640v-74" stroke="#fff3dd"/><path d="M770 646v-78" stroke="#f4b266"/><path d="M830 646v-78" stroke="#fff3dd"/><path d="M890 640v-74" stroke="#f4b266"/></g>
  <g fill="#ffe9a8"><path d="M710 504q24 32 0 50-24-18 0-50z"/><path d="M770 506q24 32 0 50-24-18 0-50z"/><path d="M830 506q24 32 0 50-24-18 0-50z"/><path d="M890 504q24 32 0 50-24-18 0-50z"/></g>
</g>
<g clip-path="url(#c3)">
  <path d="M1073 0h527v1000h-527z" fill="url(#pc)"/>
  <path d="M1073 520q150-110 300-40t227-30v550h-527z" fill="#8ea277"/><path d="M1073 640q200-90 527 0v360h-527z" fill="#6f8a56"/>
  <path d="M1140 500h150v130h-150z" fill="#f3e2c6"/><path d="M1120 508 1215 420l95 88z" fill="#b8573f"/><path d="M1195 560h40v70h-40z" fill="#7a4a34"/><path d="M1156 534h26v30h-26zM1250 534h26v30h-26z" fill="#6f8f9a"/>
  <path d="M1456 700V430" stroke="#5c3d2a" stroke-width="26" stroke-linecap="round"/><g fill="#4f6f41"><circle cx="1456" cy="360" r="110"/><circle cx="1384" cy="424" r="74"/><circle cx="1532" cy="424" r="80"/></g><g fill="#e98a4a"><circle cx="1410" cy="350" r="13"/><circle cx="1480" cy="310" r="13"/><circle cx="1510" cy="410" r="13"/><circle cx="1440" cy="430" r="13"/><circle cx="1376" cy="430" r="13"/></g>
  <path d="M1073 800q260-70 527-10v210h-527z" fill="#587346"/>
  <path d="M1150 740h210v18h-210zM1172 758h16v84h-16zM1322 758h16v84h-16z" fill="#8a5a3c"/><path d="M1238 706h36v34h-36z" fill="#f7ead2"/><g fill="#d9694e"><circle cx="1246" cy="694" r="15"/><circle cx="1268" cy="690" r="15"/><circle cx="1256" cy="676" r="15"/></g>
</g></svg>`;

const PORTRAIT = `<svg viewBox="0 0 200 200" aria-hidden="true" focusable="false"><defs><clipPath id="av"><circle cx="100" cy="100" r="100"/></clipPath></defs><g clip-path="url(#av)"><path d="M0 0h200v200H0z" fill="#d99a68"/><circle cx="160" cy="36" r="46" fill="#edbd8b"/><path d="M50 98c0-44 22-66 52-66s50 24 50 66c0 34 8 48 4 62H48c-6-14 2-30 2-62z" fill="#4c2c1f"/><path d="M86 122h30v34H86z" fill="#e0a883"/><path d="M28 206c2-38 32-54 72-54s70 16 72 54z" fill="#6f8a7a"/><path d="M84 150q16 18 34 0v8q-18 18-34 0z" fill="#e0a883"/><ellipse cx="101" cy="94" rx="33" ry="40" fill="#f1c19c"/><path d="M66 90c0-32 18-46 38-46s34 16 34 40c-18 0-36-8-46-22-4 14-14 24-26 28z" fill="#5a3425"/><path d="M88 110q13 12 26 0" stroke="#a45b42" stroke-width="4" stroke-linecap="round" fill="none"/><g fill="#3d241a"><circle cx="89" cy="93" r="3.6"/><circle cx="114" cy="93" r="3.6"/></g></g></svg>`;

const WAVE = `<span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>`;

const FORECAST: { day: [string, string]; ico: IconName; sky: [string, string]; c: [string, string] }[] = [
  { day: ["Mardi", "Tuesday"], ico: "sun", sky: ["Ensoleillé", "Sunny"], c: ["14°", "57°"] },
  { day: ["Mercredi", "Wednesday"], ico: "partly", sky: ["Quelques nuages", "Partly cloudy"], c: ["12°", "54°"] },
  { day: ["Jeudi", "Thursday"], ico: "rain", sky: ["Pluie", "Rain"], c: ["9°", "48°"] },
  { day: ["Vendredi", "Friday"], ico: "cloud", sky: ["Nuageux", "Cloudy"], c: ["10°", "50°"] },
  { day: ["Samedi", "Saturday"], ico: "sun", sky: ["Ensoleillé", "Sunny"], c: ["13°", "55°"] },
];

const SCREENS: { id: string; ico: IconName; tab: [string, string]; html: string }[] = [
  {
    id: "photos",
    ico: "photo",
    tab: ["Photos", "Photos"],
    html: `${COLLAGE}<div class="shade"></div>
      <div class="s-clock"><b>10:42</b><span>${t("Mardi 24 novembre · 9° ensoleillé", "Tuesday, November 24 · 48° sunny")}</span></div>
      <div class="s-cap"><b>${t("Un dimanche en famille", "A Sunday with the family")}</b><span>${t("de Marie", "from Marie")}</span></div>`,
  },
  {
    id: "voix",
    ico: "mic",
    tab: ["Voix", "Voice"],
    html: `<div class="s-voice"><div class="say">
        <p class="heard">${t("« Quel temps fera‑t‑il cette semaine ? »", "“What’s the weather this week?”")}</p>
        <p class="reply">${t("Du soleil aujourd’hui, un peu de pluie jeudi. Samedi sera parfait pour le jardin.", "Sunny today, a little rain on Thursday. Saturday will be perfect for the garden.")}</p>${WAVE}
      </div><div class="card"><b>${t("Cette semaine", "This week")}</b><ul>${FORECAST.map(
        (f) => `<li><span class="d">${t(...f.day)}</span>${icon(f.ico)}<span class="k">${t(...f.sky)}</span><span class="n">${t(...f.c)}</span></li>`,
      ).join("")}</ul></div></div>`,
  },
  {
    id: "rappels",
    ico: "bell",
    tab: ["Rappels", "Reminders"],
    html: `<div class="s-mid"><p class="kick">${icon("bell")}${t("Rappel · 08:00", "Reminder · 8:00")}</p>
      <p class="ask">${t("Bonjour Papy, avez-vous pris votre comprimé ?", "Good morning Grandpa, did you take your pill?")}</p>
      ${WAVE}<p class="heard">${t("Je vous écoute…", "I’m listening…")}</p></div>`,
  },
  {
    id: "visio",
    ico: "video",
    tab: ["Visio", "Calls"],
    html: `<div class="s-mid call"><span class="face">${PORTRAIT}</span><p class="ask">Marie</p><p class="heard">${t("Marie vous appelle", "Marie is calling you")}</p>
      <p class="acts"><span class="yes">${icon("phone")}${t("Répondre", "Answer")}</span><span class="no">${icon("phone")}${t("Refuser", "Decline")}</span></p></div>`,
  },
];

const portal = () => `<div class="demo">
  <div class="portal"><div class="bezel"><span class="cam" aria-hidden="true"></span><div class="view">
    ${SCREENS.map(
      (s, i) => `<div class="scr" role="tabpanel" id="scr-${s.id}" aria-labelledby="tab-${s.id}"${i ? "" : " data-on"}>${s.html}</div>`,
    ).join("\n    ")}
  </div></div><span class="foot" aria-hidden="true"></span></div>
  <div class="tabs" role="tablist" ${aria("Aperçus de l’écran", "Screen previews")}>
    ${SCREENS.map(
      (s, i) =>
        `<button type="button" role="tab" id="tab-${s.id}" aria-controls="scr-${s.id}" aria-selected="${!i}"${i ? ' tabindex="-1"' : ""}>${icon(s.ico)}${t(...s.tab)}</button>`,
    ).join("")}
  </div>
</div>`;

// ---------- page ----------

export function landingPage(): string {
  return sitePage({
    path: "/",
    title: ["Portal Home — un écran simple pour nos aînés", "Portal Home — a simple screen for our elders"],
    description: "Transformez un Meta Portal en cadre photo familial, assistant vocal, visio et rappels pour une personne âgée. Gratuit et open source.",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Portal Home",
      url: `${SITE_URL}/`,
      inLanguage: ["fr", "en"],
    },
    css: CSS,
    script: TABS_SCRIPT,
    main: `
<section class="hero"><div class="wrap">
  <div class="intro">
    <p class="badge">${t("100 % gratuit · Open source · Sans abonnement", "100% free · Open source · No subscription")}</p>
    <h1>${t("Le Portal oublié devient l’écran de la famille.", "The forgotten Portal becomes the family’s screen.")}</h1>
    <p class="lead">${t(
      "Portal Home transforme un Meta Portal en un écran très simple pour une personne âgée : vos photos, une voix qui répond, des rappels et des appels vidéo. Rien à apprendre.",
      "Portal Home turns a Meta Portal into a very simple screen for an older person: your photos, a voice that answers, reminders and video calls. Nothing to learn.",
    )}</p>
    <div class="cta">${btn("/inscription", "Créer mon Portal", "Set up my Portal")}${btn("/gratuit", "Pourquoi c’est gratuit ?", "Why is it free?", "ghost")}</div>
  </div>
  ${portal()}
</div></section>

<section class="sec" aria-labelledby="h-both"><div class="wrap">
  <div class="sec-head"><h2 id="h-both">${t("Simple d’un côté, complet de l’autre.", "Simple on one side, complete on the other.")}</h2><p>${t(
    "Votre proche profite de l’écran. Vous vous occupez du reste, depuis votre téléphone.",
    "Your relative enjoys the screen. You take care of the rest, from your phone.",
  )}</p></div>
  <div class="both">
    <div class="panel warm"><h3 class="big">${t("Pour votre proche", "For your relative")}</h3>
    ${points([
      { icon: "photo", title: ["Les photos de la famille, en grand", "Family photos, full screen"], body: ["Elles défilent toute la journée, avec l’heure et la météo.", "They play all day long, with the time and the weather."] },
      { icon: "mic", title: ["Une voix qui répond", "A voice that answers"], body: ["On parle normalement. La réponse est dite et affichée en gros.", "Just talk normally. The answer is spoken and shown in large type."] },
      { icon: "bell", title: ["Des rappels attentionnés", "Reminders that care"], body: ["Le Portal demande si le comprimé est pris, et attend la réponse.", "The Portal asks whether the pill was taken, and waits for the answer."] },
      { icon: "video", title: ["Un visage, un appui", "One face, one tap"], body: ["Toucher la photo de Marie, ou dire <q>« appelle Marie »</q>.", "Tap Marie’s photo, or say <q>“call Marie”</q>."] },
    ])}</div>
    <div class="panel"><h3 class="big">${t("Pour la famille à distance", "For the family far away")}</h3>
    ${points([
      { icon: "send", title: ["Une photo envoyée, une photo affichée", "Send a photo, see it on screen"], body: ["Par Telegram, ou avec un album Google Photos partagé.", "Through Telegram, or with a shared Google Photos album."] },
      { icon: "clock", title: ["Prévenue si quelque chose cloche", "Told when something is off"], body: ["Un rappel sans réponse, et la famille reçoit une alerte.", "A reminder goes unanswered, and the family gets an alert."] },
      { icon: "sliders", title: ["Tous les réglages depuis chez vous", "Every setting from your own home"], body: ["Avec une capture de l’écran pour voir ce que voit votre proche.", "With a screenshot, to see what your relative sees."] },
      { icon: "refresh", title: ["Des mises à jour sans déplacement", "Updates without the trip"], body: ["Une fois installé, le Portal se met à jour tout seul.", "Once installed, the Portal updates itself."] },
    ])}</div>
  </div>
</div></section>

<section class="free" aria-labelledby="h-free"><div class="wrap">
  <div>
    <h2 id="h-free">${t("100 % gratuit. Pourquoi ?", "100% free. Why?")}</h2>
    <p class="lead">${t(
      "Parce que Portal Home coûte très peu à faire tourner. L’hébergement est léger, la voix est traitée sur le Portal, et chaque famille utilise sa propre clé pour l’assistant. Il ne reste rien à facturer.",
      "Because Portal Home costs very little to run. Hosting is lightweight, voice is handled on the Portal, and each family uses its own key for the assistant. There is nothing left to bill.",
    )}</p>
    ${more("/gratuit", "Voir le détail des coûts", "See the full cost breakdown")}
  </div>
  <dl class="bill">
    <div><dt>${t("Portal Home", "Portal Home")}<small>${t("L’application, le site, les mises à jour", "The app, the site, the updates")}</small></dt><dd>${t("0 €", "€0")}</dd></div>
    <div><dt>${t("Hébergement", "Hosting")}<small>${t("Cloudflare, pris en charge par le projet", "Cloudflare, covered by the project")}</small></dt><dd>${t("0 €", "€0")}</dd></div>
    <div><dt>${t("Voix", "Voice")}<small>${t("Reconnue directement sur le Portal", "Recognized right on the Portal")}</small></dt><dd>${t("0 €", "€0")}</dd></div>
    <div class="pay"><dt>${t("Assistant Claude", "Claude assistant")}<small>${t("Payé à Anthropic avec votre clé, sans marge", "Paid to Anthropic with your key, no markup")}</small></dt><dd>${t("2 à 5 €", "€2 to €5")}<small>${t("par mois, environ", "a month, roughly")}</small></dd></div>
  </dl>
</div></section>

<section class="sec" aria-labelledby="h-steps"><div class="wrap">
  <div class="sec-head"><h2 id="h-steps">${t("Installé en cinq minutes, une seule fois.", "Set up in five minutes, just once.")}</h2></div>
  <ol class="steps">
    <li><h3>${t("Créez votre compte", "Create your account")}</h3><p>${t("Le prénom de votre proche, votre e-mail et votre clé Anthropic.", "Your relative’s name, your email and your Anthropic key.")}</p></li>
    <li><h3>${t("Branchez le Portal", "Plug in the Portal")}</h3><p>${t("Un câble USB-C vers l’ordinateur. Chrome ou Edge s’occupe de l’installation.", "A USB-C cable to the computer. Chrome or Edge handles the install.")}</p></li>
    <li><h3>${t("Invitez la famille", "Invite the family")}</h3><p>${t("Un QR code à scanner, et chacun peut envoyer des photos et appeler.", "One QR code to scan, and everyone can send photos and call.")}</p></li>
  </ol>
  <div class="hw">
    <ul class="chips" ${aria("Appareils", "Devices")}><li>Meta Portal</li><li>Portal Mini</li><li>Portal+</li></ul>
    <p class="fine">${t("Testé sur Portal Mini. Les autres Portal sous Android devraient fonctionner.", "Tested on Portal Mini. Other Android-based Portals should work.")}</p>
    ${more("/comment-ca-marche", "Voir comment ça marche", "See how it works")}
  </div>
</div></section>

<section class="sec" aria-labelledby="h-faq"><div class="wrap faq4">
  <div><h2 id="h-faq">${t("On nous demande souvent", "People often ask")}</h2>${more("/faq", "Toutes les questions", "All questions")}</div>
  <div>${faqItems("abonnement", "memoire", "restaurer", "ecoute")
    .map((f) => accordion(f.id, f.q, f.a))
    .join("")}</div>
</div></section>

${closing(
  ["Il y a peut-être un Portal dans un placard.", "There may be a Portal in a cupboard somewhere."],
  ["Il peut redevenir la fenêtre par laquelle on voit grandir les petits-enfants.", "It can become a window again, one through which grandchildren are seen growing up."],
  btn("/inscription", "Créer mon Portal", "Set up my Portal") + btn("/comment-ca-marche", "Voir comment ça marche", "See how it works", "ghost"),
)}`,
  });
}

const TABS_SCRIPT = String.raw`
(function () {
  var tabs = Array.prototype.slice.call(document.querySelectorAll("[role=tab]"));
  function select(tab, focus) {
    tabs.forEach(function (x) {
      var on = x === tab;
      x.setAttribute("aria-selected", String(on));
      x.tabIndex = on ? 0 : -1;
      document.getElementById(x.getAttribute("aria-controls")).toggleAttribute("data-on", on);
    });
    if (focus) tab.focus();
  }
  tabs.forEach(function (tab, i) {
    tab.addEventListener("click", function () { select(tab); });
    tab.addEventListener("keydown", function (e) {
      var n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (n === undefined) return;
      e.preventDefault();
      select(tabs[(n + tabs.length) % tabs.length], true);
    });
  });
})();
`;

const CSS = String.raw`
.hero { background:radial-gradient(48rem 34rem at 78% 34%,#f29b4b38,transparent 70%); overflow:hidden; }
.hero .wrap { display:grid; grid-template-columns:minmax(0,10fr) minmax(0,13fr); gap:56px; align-items:center; padding-top:clamp(36px,5vw,76px); padding-bottom:clamp(56px,7vw,100px); }
.badge { display:inline-block; font-size:15.5px; font-weight:600; line-height:1.35; color:#FFD2A1; background:#f29b4b1c; border:1px solid #f29b4b55; border-radius:999px; padding:7px 16px; margin-bottom:24px; }
.hero .lead { margin:22px 0 32px; }

.portal { container-type:inline-size; position:relative; }
.bezel { position:relative; z-index:1; background:linear-gradient(#26201b,#0b0908 30%); border-radius:4.6cqw; padding:4.2cqw 3.2cqw 3.6cqw; box-shadow:inset 0 1px 0 #ffffff2b, inset 0 0 0 1px #ffffff12, 0 5cqw 9cqw -2cqw #000c; }
.cam { position:absolute; top:1.6cqw; left:50%; width:1.2cqw; height:1.2cqw; margin-left:-.6cqw; border-radius:50%; background:#2c3a42; box-shadow:0 0 0 .35cqw #17110d; }
.foot { display:block; width:30%; height:3.4cqw; margin:-.4cqw auto 0; background:linear-gradient(#17120e,#4a3d33); clip-path:polygon(9% 0,91% 0,100% 100%,0 100%); border-radius:0 0 1cqw 1cqw; }
.view { position:relative; aspect-ratio:16/10; border-radius:2cqw; overflow:hidden; background:#14110e; color:#f7f0e4; }
.scr { position:absolute; inset:0; opacity:0; visibility:hidden; transition:opacity .4s, visibility 0s .4s; background:radial-gradient(90% 110% at 15% 0,#4a3020,#1b1410 62%,#14110e); }
.scr[data-on] { opacity:1; visibility:visible; transition:opacity .4s; }
.scr p { text-wrap:balance; }
.fill { position:absolute; inset:0; width:100%; height:100%; }
.shade { position:absolute; inset:0; background:linear-gradient(#0c0907b8,transparent 42%,transparent 60%,#0c0907d9); }
.s-clock, .s-cap { position:absolute; left:4.4cqw; display:grid; text-shadow:0 1px 1.6cqw #000a; }
.s-clock { top:3cqw; }
.s-clock b { font-size:12cqw; font-weight:350; line-height:1; letter-spacing:-.04em; font-variant-numeric:tabular-nums; }
.s-clock span { font-size:3.2cqw; line-height:1.4; }
.s-cap { bottom:3.4cqw; line-height:1.3; }
.s-cap b { font-size:4.6cqw; font-weight:600; letter-spacing:-.015em; }
.s-cap > span { font-size:3.2cqw; color:#dccfb9; }
.s-voice { height:100%; display:grid; grid-template-columns:9fr 10fr; gap:3.6cqw; padding:4cqw; align-items:center; }
.heard { color:#dccfb9; font-size:3.2cqw; line-height:1.35; }
.reply { font-size:4cqw; line-height:1.28; font-weight:600; letter-spacing:-.015em; margin:2.4cqw 0 3.4cqw; }
.card { background:#f4ead8; color:#2a1f16; border-radius:2.4cqw; padding:2.8cqw 3cqw 1.4cqw; }
.card > b { font-size:3.8cqw; line-height:1.3; letter-spacing:-.015em; }
.card li { display:grid; grid-template-columns:1fr auto auto; align-items:center; gap:0 1.8cqw; font-size:3.1cqw; line-height:1.3; padding:1.7cqw 0; border-top:1px solid #d9c7a8; }
.card ul { margin-top:1.4cqw; }
.card .d { font-weight:600; }
.card .i { color:#b05a14; width:4.2cqw; height:4.2cqw; }
.card .k { display:none; }
.card .n { font-weight:650; min-width:2.4em; text-align:right; font-variant-numeric:tabular-nums; }
.s-mid { height:100%; display:grid; justify-items:center; align-content:center; text-align:center; padding:4cqw 7cqw; }
.kick { display:flex; align-items:center; gap:1.4cqw; font-size:3.4cqw; color:#f7b878; font-weight:600; }
.ask { font-size:6.6cqw; line-height:1.14; font-weight:680; letter-spacing:-.03em; margin:2.4cqw 0 4cqw; }
.wave { display:flex; align-items:center; gap:.9cqw; height:6cqw; }
.wave i { width:1cqw; height:100%; border-radius:1cqw; background:var(--accent); transform:scaleY(.35); animation:wave 1.3s ease-in-out infinite alternate; }
.wave i:nth-child(2n) { animation-delay:-.5s; transform:scaleY(.7); }
.wave i:nth-child(3n) { animation-delay:-.9s; transform:scaleY(1); }
@keyframes wave { from { transform:scaleY(.22); } to { transform:scaleY(1); } }
.s-mid .wave + .heard { margin-top:2.4cqw; }
.face { width:20cqw; height:20cqw; border-radius:50%; box-shadow:0 0 0 1.4cqw #f29b4b3d, 0 0 0 3cqw #f29b4b1f; }
.face svg { display:block; width:100%; height:100%; }
.call .ask { margin:4cqw 0 .4cqw; }
.acts { display:flex; gap:12cqw; margin-top:3.6cqw; font-size:3.4cqw; font-weight:650; line-height:1.2; }
.acts > span { display:flex; align-items:center; gap:1.4cqw; padding:2cqw 4cqw; border-radius:2.4cqw; color:#fff; }
.yes { background:#1d7440; }
.no { background:#b42a20; }
.no .i { transform:rotate(135deg); }

.tabs { display:grid; grid-template-columns:repeat(4,1fr); gap:6px; margin:22px auto 0; max-width:520px; padding:5px; background:var(--s1); border:1px solid var(--line); border-radius:17px; }
.tabs button { font:600 15.5px/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; display:flex; align-items:center; justify-content:center; gap:8px; min-height:46px; border:0; border-radius:12px; background:none; color:var(--muted); cursor:pointer; transition:color .2s, background-color .2s; }
.tabs button:hover { color:var(--ink); }
.tabs [aria-selected="true"], .tabs [aria-selected="true"]:hover { background:var(--accent); color:var(--accent-ink); }
.tabs button:focus-visible { border-radius:12px; }

.both { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
.big { font-size:clamp(23px,2.2vw,28px); letter-spacing:-.025em; margin-bottom:28px; }

.free { background:var(--ink); color:#2a1f16; }
.free .wrap { display:grid; grid-template-columns:1fr 1fr; gap:40px 80px; align-items:center; padding-top:clamp(56px,7vw,96px); padding-bottom:clamp(56px,7vw,96px); }
.free h2 { font-size:clamp(34px,4.4vw,56px); }
.free .lead { color:#5a4636; margin:20px 0 18px; }
.free a { color:#8f4508; }
.free :focus-visible { outline-color:#8f4508; }
.bill { margin:0; }
.bill > div { display:flex; justify-content:space-between; align-items:baseline; gap:20px; padding:17px 0; border-top:1px solid #d5c6ae; }
.bill dt { font-weight:650; font-size:19px; }
.bill dd { margin:0; font-size:25px; font-weight:700; letter-spacing:-.03em; white-space:nowrap; text-align:right; }
.bill small { display:block; font-size:16px; font-weight:400; letter-spacing:0; color:#5a4636; }
.bill .pay { border-top:2px solid #2a1f16; }
.bill .pay dd { color:#8f4508; }

.steps { counter-reset:s; display:grid; grid-template-columns:repeat(3,1fr); gap:40px; }
.steps li { counter-increment:s; border-top:2px solid var(--accent); padding-top:20px; }
.steps li::before { content:counter(s); display:block; font-size:44px; line-height:1; font-weight:300; letter-spacing:-.04em; color:var(--accent); margin-bottom:18px; }
.steps h3 { font-size:22px; }
.steps p { color:var(--muted); margin-top:6px; }
.hw { display:flex; flex-wrap:wrap; align-items:center; gap:14px 22px; margin-top:44px; }
.hw .more { margin-left:auto; }
.chips { display:flex; flex-wrap:wrap; gap:8px; }
.chips li { border:1px solid var(--line); background:var(--s1); border-radius:999px; padding:7px 16px; font-size:16px; font-weight:600; }
.faq4 { display:grid; grid-template-columns:4fr 8fr; gap:28px 64px; align-items:start; }
.faq4 .more { margin-top:16px; }

@media (max-width:960px) {
  .hero .wrap { grid-template-columns:minmax(0,1fr); gap:44px; }
  .demo { width:100%; max-width:640px; }
  .both, .free .wrap, .faq4 { grid-template-columns:minmax(0,1fr); }
  .steps { gap:28px; }
  .hw .more { margin-left:0; }
}
@media (max-width:720px) { .steps { grid-template-columns:1fr; } }
@media (max-width:520px) {
  .badge { font-size:14px; padding:7px 13px; }
  .tabs button { flex-direction:column; gap:4px; font-size:14px; padding:8px 2px; }
}
`;
