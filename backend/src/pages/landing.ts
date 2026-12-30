/**
 * Public landing page ("/") for Portal Home — French first, with an English toggle.
 * Self-contained: inline CSS/JS (DataFast analytics script injected by the hub).
 * Written with String.raw so backslashes stay verbatim; the inline script contains no backticks or "${".
 */
export function landingPage(): string {
  return String.raw`<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Portal Home — un écran simple pour nos aînés</title>
<meta name="description" content="Transformez un Meta Portal en cadre photo familial, assistant vocal, visio et rappels pour une personne âgée.">
<link rel="canonical" href="https://openportal.store/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Portal Home">
<meta property="og:locale" content="fr_FR">
<meta property="og:locale:alternate" content="en_US">
<meta property="og:url" content="https://openportal.store/">
<meta property="og:title" content="Portal Home — un écran simple pour nos aînés">
<meta property="og:description" content="Transformez un Meta Portal en cadre photo familial, assistant vocal, visio et rappels pour une personne âgée.">
<meta property="og:image" content="https://openportal.store/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Portal Home — un écran simple pour nos aînés sur Meta Portal">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="Portal Home — un écran simple pour nos aînés">
<meta name="twitter:description" content="Transformez un Meta Portal en cadre photo familial, assistant vocal, visio et rappels pour une personne âgée.">
<meta name="twitter:image" content="https://openportal.store/og-image.png">
<meta name="twitter:image:alt" content="Portal Home — un écran simple pour nos aînés sur Meta Portal">
<style>
  :root { color-scheme: dark; --bg:#16120F; --card:#211b16; --card2:#2a221c; --ink:#F3EEE6; --muted:#b5aa9b; --accent:#F29B4B; --accent-ink:#1d140c; --line:#3a3029; }
  * { box-sizing:border-box; }
  html { scroll-behavior:smooth; }
  body { margin:0; background:var(--bg); color:var(--ink); font:18px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
  a { color:var(--accent); }
  .wrap { max-width:1040px; margin:0 auto; padding:0 20px; }
  header.top { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:18px 0; }
  .brand { font-weight:800; font-size:20px; letter-spacing:.2px; color:var(--ink); text-decoration:none; display:flex; align-items:center; gap:10px; }
  .logo { width:34px; height:34px; border-radius:10px; display:block; flex:none; }
  .lang { display:flex; gap:4px; background:var(--card); border:1px solid var(--line); border-radius:999px; padding:4px; }
  .lang button { font:inherit; font-size:15px; border:0; border-radius:999px; padding:8px 14px; min-height:40px; background:transparent; color:var(--muted); cursor:pointer; }
  .lang button[aria-pressed="true"] { background:var(--accent); color:var(--accent-ink); font-weight:700; }
  .hero { padding:40px 0 30px; display:grid; gap:32px; grid-template-columns:1.1fr .9fr; align-items:center; }
  h1 { font-size:clamp(34px,5.2vw,56px); line-height:1.1; margin:0 0 18px; letter-spacing:-.5px; }
  .lead { font-size:clamp(19px,2.2vw,22px); color:var(--muted); margin:0 0 28px; max-width:36em; }
  .cta { display:flex; flex-wrap:wrap; gap:12px; }
  .btn { display:inline-flex; align-items:center; justify-content:center; min-height:56px; padding:14px 26px; border-radius:16px; font-weight:700; font-size:19px; text-decoration:none; }
  .btn.primary { background:var(--accent); color:var(--accent-ink); }
  .btn.primary:hover { filter:brightness(1.06); }
  .btn.ghost { border:2px solid var(--line); color:var(--ink); }
  .btn.ghost:hover { border-color:var(--accent); }
  .btn:focus-visible, .lang button:focus-visible { outline:3px solid #fff; outline-offset:3px; }
  .device { aspect-ratio:4/3; border-radius:28px; background:#0b0907; border:10px solid #2b2420; box-shadow:0 30px 80px #0008; position:relative; overflow:hidden; }
  .screen { position:absolute; inset:0; background:radial-gradient(120% 90% at 20% 10%,#5a3b22 0%,#2a1d14 45%,#120e0b 100%); padding:7% 8%; display:flex; flex-direction:column; justify-content:space-between; }
  .clock { font-size:clamp(40px,6vw,72px); font-weight:300; line-height:1; }
  .date { color:#e9dccb; font-size:clamp(14px,1.6vw,18px); }
  .bubble { align-self:flex-start; background:#000a; border:1px solid #fff2; border-radius:18px; padding:10px 14px; font-size:clamp(13px,1.5vw,17px); max-width:85%; }
  .bubble b { color:var(--accent); }
  section.block { padding:46px 0; border-top:1px solid var(--line); }
  h2 { font-size:clamp(26px,3.4vw,36px); margin:0 0 10px; line-height:1.2; }
  .sub { color:var(--muted); margin:0 0 28px; max-width:44em; }
  .grid { display:grid; gap:16px; grid-template-columns:repeat(2,1fr); }
  .card { background:var(--card); border:1px solid var(--line); border-radius:20px; padding:24px; }
  .card h3 { margin:0 0 8px; font-size:22px; display:flex; align-items:center; gap:10px; }
  .card .ico { width:44px; height:44px; border-radius:12px; background:var(--card2); display:grid; place-items:center; font-size:24px; flex:none; }
  .card p { margin:0 0 8px; color:var(--muted); }
  .card ul { margin:8px 0 0; padding-left:20px; color:var(--muted); }
  .card li { margin:4px 0; }
  q { color:var(--ink); font-style:italic; }
  .steps { counter-reset:s; list-style:none; padding:0; margin:0; display:grid; gap:14px; grid-template-columns:repeat(3,1fr); }
  .steps li { background:var(--card); border:1px solid var(--line); border-radius:20px; padding:22px; counter-increment:s; }
  .steps li::before { content:counter(s); display:grid; place-items:center; width:40px; height:40px; border-radius:50%; background:var(--accent); color:var(--accent-ink); font-weight:800; margin-bottom:10px; }
  .steps h3 { margin:0 0 6px; font-size:20px; }
  .steps p { margin:0; color:var(--muted); }
  .req { display:grid; gap:12px; }
  .req .card { display:flex; gap:16px; align-items:flex-start; padding:20px; }
  .req h3 { margin:0 0 4px; font-size:19px; }
  .req p { margin:0; }
  .note { background:#2b1f12; border:1px solid #6b4520; border-radius:16px; padding:16px 18px; color:#f1d9bd; margin-top:16px; }
  .devices { display:flex; flex-wrap:wrap; gap:10px; margin-top:14px; }
  .chip { background:var(--card2); border:1px solid var(--line); border-radius:999px; padding:8px 16px; font-weight:600; }
  .final { text-align:center; padding:56px 0 64px; }
  .final .cta { justify-content:center; }
  footer { border-top:1px solid var(--line); padding:26px 0 40px; color:var(--muted); font-size:15px; }
  footer p { margin:4px 0; }
  .en { display:none; }
  html[lang="en"] .fr { display:none; }
  html[lang="en"] .en { display:revert; }
  @media (max-width:820px) {
    .hero { grid-template-columns:1fr; padding-top:16px; }
    .device { order:-1; max-width:480px; width:100%; margin:0 auto; }
    .grid, .steps { grid-template-columns:1fr; }
  }
  @media (max-width:420px) {
    body { font-size:17px; }
    .wrap { padding:0 16px; }
    .btn { width:100%; }
    .brand span.t { display:none; }
  }
</style></head>
<body>
<div class="wrap">
  <header class="top">
    <a class="brand" href="/"><img class="logo" src="/logo.svg" alt="" width="34" height="34"><span>Portal Home</span></a>
    <div class="lang" role="group" aria-label="Langue / Language">
      <button type="button" data-lang="fr" aria-pressed="true">Français</button>
      <button type="button" data-lang="en" aria-pressed="false">English</button>
    </div>
  </header>

  <main>
    <section class="hero">
      <div>
        <h1><span class="fr">Le Meta Portal oublié devient l'écran de la famille.</span><span class="en">That forgotten Meta Portal becomes the family's screen.</span></h1>
        <p class="lead">
          <span class="fr">Portal Home transforme un Meta Portal en un écran très simple pour une personne âgée : les photos de la famille, un assistant qui répond à la voix, des appels vidéo et des rappels bienveillants. Rien à apprendre, rien à toucher.</span>
          <span class="en">Portal Home turns a Meta Portal into a very simple screen for an elderly person: family photos, an assistant that answers by voice, video calls and gentle reminders. Nothing to learn, nothing to tap.</span>
        </p>
        <div class="cta">
          <a class="btn primary" href="/inscription"><span class="fr">Créer mon Portal</span><span class="en">Set up my Portal</span></a>
          <a class="btn ghost" href="/compte"><span class="fr">J'ai déjà un compte</span><span class="en">I already have an account</span></a>
        </div>
      </div>
      <div class="device" aria-hidden="true">
        <div class="screen">
          <div><div class="clock">10:42</div><div class="date"><span class="fr">Mardi 24 novembre · 9° ensoleillé</span><span class="en">Tuesday, November 24 · 48°F sunny</span></div></div>
          <div class="bubble"><b><span class="fr">« Bonjour portail, il fait quel temps demain ? »</span><span class="en">“Hey Portal, what's the weather tomorrow?”</span></b></div>
          <div class="bubble"><span class="fr">Demain, nuageux et 7°. Pensez à votre écharpe !</span><span class="en">Tomorrow, cloudy and 45°F. Don't forget your scarf!</span></div>
        </div>
      </div>
    </section>

    <section class="block" aria-labelledby="what">
      <h2 id="what"><span class="fr">Ce que fait Portal Home</span><span class="en">What Portal Home does</span></h2>
      <p class="sub"><span class="fr">Pensé pour quelqu'un qui n'aime pas la technologie. La famille règle tout à distance.</span><span class="en">Designed for someone who doesn't like technology. The family sets everything up remotely.</span></p>
      <div class="grid">
        <article class="card">
          <h3><span class="ico" aria-hidden="true">🖼</span><span class="fr">Cadre photo familial</span><span class="en">Family photo frame</span></h3>
          <p><span class="fr">Les photos défilent en grand, toute la journée.</span><span class="en">Photos play full screen, all day long.</span></p>
          <ul>
            <li><span class="fr">Vos albums partagés Google Photos, mis à jour tout seuls.</span><span class="en">Your shared Google Photos albums, updated automatically.</span></li>
            <li><span class="fr">Les proches envoient une photo sur Telegram : elle apparaît sur l'écran.</span><span class="en">Relatives send a photo on Telegram: it shows up on the screen.</span></li>
            <li><span class="fr">Mode nuit : une horloge douce, l'écran s'assombrit.</span><span class="en">Night mode: a soft clock, the screen dims.</span></li>
          </ul>
        </article>
        <article class="card">
          <h3><span class="ico" aria-hidden="true">🎙</span><span class="fr">Assistant vocal</span><span class="en">Voice assistant</span></h3>
          <p><span class="fr">On dit <q>Bonjour portail…</q> et on pose sa question, comme à une personne. Propulsé par Claude.</span><span class="en">Say <q>Hey Portal…</q> and ask, like talking to a person. Powered by Claude.</span></p>
          <ul>
            <li><span class="fr">Répond avec des images claires : météo, photos, recettes, actualités.</span><span class="en">Answers with clear visuals: weather, photos, recipes, news.</span></li>
            <li><span class="fr">Se souvient de ce qui compte : les prénoms, les habitudes, les rendez-vous.</span><span class="en">Remembers what matters: names, habits, appointments.</span></li>
          </ul>
        </article>
        <article class="card">
          <h3><span class="ico" aria-hidden="true">⏰</span><span class="fr">Rappels qui veillent</span><span class="en">Caring reminders</span></h3>
          <p><span class="fr">À l'heure dite, le Portal demande : <q>Avez-vous pris votre comprimé ?</q></span><span class="en">At the right time, the Portal asks: <q>Did you take your pill?</q></span></p>
          <ul>
            <li><span class="fr">Pas de réponse, ou un souci ? La famille reçoit une alerte sur Telegram.</span><span class="en">No answer, or something wrong? The family gets an alert on Telegram.</span></li>
            <li><span class="fr">Rendez-vous, médicaments, anniversaires… réglés depuis votre téléphone.</span><span class="en">Appointments, medication, birthdays… set from your phone.</span></li>
          </ul>
        </article>
        <article class="card">
          <h3><span class="ico" aria-hidden="true">📞</span><span class="fr">Appels vidéo avec la famille</span><span class="en">Video calls with family</span></h3>
          <p><span class="fr">Un grand bouton avec la photo du proche, ou simplement <q>Appelle Marie</q>.</span><span class="en">A big button with the relative's photo, or simply <q>Call Marie</q>.</span></p>
          <ul>
            <li><span class="fr">La famille appelle depuis un navigateur ou Telegram, sans compte Facebook.</span><span class="en">Family calls from a browser or Telegram, no Facebook account needed.</span></li>
          </ul>
        </article>
      </div>
      <div class="devices" aria-label="Appareils compatibles">
        <span class="chip">Meta Portal</span><span class="chip">Portal Mini</span><span class="chip">Portal+</span>
      </div>
    </section>

    <section class="block" aria-labelledby="how">
      <h2 id="how"><span class="fr">Comment ça marche</span><span class="en">How it works</span></h2>
      <p class="sub"><span class="fr">Environ 5 minutes, une seule fois. Ensuite, le Portal se met à jour tout seul.</span><span class="en">About 5 minutes, once. After that, the Portal updates itself.</span></p>
      <ol class="steps">
        <li><h3><span class="fr">Créez votre compte</span><span class="en">Create your account</span></h3><p><span class="fr">Le prénom de la personne, votre email et votre clé Anthropic.</span><span class="en">The person's name, your email and your Anthropic key.</span></p></li>
        <li><h3><span class="fr">Branchez le Portal</span><span class="en">Plug in the Portal</span></h3><p><span class="fr">Câble USB‑C vers l'ordinateur, puis installation depuis Chrome ou Edge.</span><span class="en">USB‑C cable to the computer, then install from Chrome or Edge.</span></p></li>
        <li><h3><span class="fr">Invitez la famille</span><span class="en">Invite the family</span></h3><p><span class="fr">Un QR code pour rejoindre sur Telegram : photos, appels et alertes.</span><span class="en">A QR code to join on Telegram: photos, calls and alerts.</span></p></li>
      </ol>
    </section>

    <section class="block" aria-labelledby="need">
      <h2 id="need"><span class="fr">Ce qu'il vous faut</span><span class="en">What you need</span></h2>
      <p class="sub"><span class="fr">Soyons honnêtes : quelques prérequis pour l'installation.</span><span class="en">To be upfront: a few things are needed for the install.</span></p>
      <div class="req">
        <div class="card"><span class="ico" aria-hidden="true">🖥</span><div><h3><span class="fr">Un Meta Portal</span><span class="en">A Meta Portal</span></h3><p><span class="fr">Portal, Portal Mini ou Portal+. Pas besoin de compte Facebook ensuite.</span><span class="en">Portal, Portal Mini or Portal+. No Facebook account needed afterwards.</span></p></div></div>
        <div class="card"><span class="ico" aria-hidden="true">💻</span><div><h3><span class="fr">Un ordinateur avec Chrome ou Edge, et un câble USB‑C de données</span><span class="en">A computer with Chrome or Edge, and a USB‑C data cable</span></h3><p><span class="fr">Seulement pour l'installation (5 minutes). Un câble « de charge seule » ne marchera pas. Firefox et Safari ne savent pas parler à l'USB.</span><span class="en">Only for the install (5 minutes). A charge-only cable won't work. Firefox and Safari can't talk to USB devices.</span></p></div></div>
        <div class="card"><span class="ico" aria-hidden="true">🔑</span><div><h3><span class="fr">Une clé API Anthropic</span><span class="en">An Anthropic API key</span></h3><p><span class="fr">L'assistant utilise Claude. La famille paie directement sa propre consommation à Anthropic (en général quelques euros par mois). Créez une clé sur </span><span class="en">The assistant uses Claude. The family pays its own usage directly to Anthropic (usually a few dollars a month). Create a key at </span><a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>.</p></div></div>
      </div>
      <p class="note"><span class="fr">Le Portal reste connecté à votre Wi‑Fi. Vos photos, rappels et souvenirs sont liés à votre compte familial uniquement, et votre clé n'est utilisée que pour votre Portal.</span><span class="en">The Portal stays on your Wi‑Fi. Your photos, reminders and memories belong to your family account only, and your key is only used for your Portal.</span></p>
    </section>

    <section class="final">
      <h2><span class="fr">Prêt à redonner vie au Portal ?</span><span class="en">Ready to bring the Portal back to life?</span></h2>
      <p class="sub" style="margin:0 auto 24px"><span class="fr">Créez le compte maintenant, installez quand vous avez le Portal sous la main.</span><span class="en">Create the account now, install when the Portal is at hand.</span></p>
      <div class="cta">
        <a class="btn primary" href="/inscription"><span class="fr">Créer mon Portal</span><span class="en">Set up my Portal</span></a>
        <a class="btn ghost" href="/compte"><span class="fr">J'ai déjà un compte</span><span class="en">I already have an account</span></a>
      </div>
    </section>
  </main>

  <footer>
    <p><span class="fr">Portal Home est un projet indépendant, non affilié à Meta. « Portal » est une marque de Meta Platforms.</span><span class="en">Portal Home is an independent project, not affiliated with Meta. “Portal” is a trademark of Meta Platforms.</span></p>
    <p><span class="fr">Mesure d'audience respectueuse via <a href="https://datafa.st/" rel="noopener">DataFast</a>, aucune publicité.</span><span class="en">Privacy-friendly analytics via <a href="https://datafa.st/" rel="noopener">DataFast</a>, no ads.</span></p>
  </footer>
</div>
<script>
(function () {
  var root = document.documentElement;
  var buttons = document.querySelectorAll(".lang button");
  function setLang(l) {
    root.lang = l;
    for (var i = 0; i < buttons.length; i++) buttons[i].setAttribute("aria-pressed", String(buttons[i].getAttribute("data-lang") === l));
    try { localStorage.setItem("ph.lang", l); } catch (e) {}
  }
  var saved = "";
  try { saved = localStorage.getItem("ph.lang") || ""; } catch (e) {}
  if (saved === "en" || saved === "fr") setLang(saved);
  for (var i = 0; i < buttons.length; i++) buttons[i].addEventListener("click", function () { setLang(this.getAttribute("data-lang")); });
})();
</script>
</body></html>`;
}
