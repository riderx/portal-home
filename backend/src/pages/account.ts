/**
 * Family dashboard ("/compte"): login with the admin token (kept in localStorage["ph.adminToken"]),
 * then status, settings, Anthropic key, family invite QR, memory, alerts and remote screenshot.
 * Self-contained; written with String.raw and the inline script contains no backticks or "${".
 * External JS: qrcode-generator 1.4.4 from jsDelivr (exact version).
 */
export function accountPage(): string {
  return String.raw`<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mon compte — Portal Home</title>
<meta name="robots" content="noindex">
<style>
  :root { color-scheme: dark; --bg:#16120F; --card:#211b16; --card2:#2a221c; --ink:#F3EEE6; --muted:#b5aa9b; --accent:#F29B4B; --accent-ink:#1d140c; --line:#3a3029; --ok:#6fcf8f; --err:#ff8a7a; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:18px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
  a { color:var(--accent); }
  main { max-width:720px; margin:0 auto; padding:20px 16px 72px; }
  header.top { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:18px; }
  .brand { display:inline-flex; align-items:center; gap:10px; font-weight:800; color:var(--ink); text-decoration:none; }
  .logo { width:32px; height:32px; border-radius:10px; background:linear-gradient(135deg,#F29B4B,#c9652a); display:grid; place-items:center; color:#1d140c; }
  h1 { font-size:clamp(26px,5.5vw,34px); line-height:1.15; margin:0 0 6px; }
  p.sub { color:var(--muted); margin:0 0 20px; }
  section.card { background:var(--card); border:1px solid var(--line); border-radius:20px; padding:20px; margin-bottom:16px; }
  h2 { font-size:21px; margin:0 0 12px; display:flex; align-items:center; gap:10px; }
  label { display:block; font-weight:600; margin:14px 0 6px; }
  .hint { display:block; font-weight:400; color:var(--muted); font-size:15px; }
  input[type=text], input[type=password], input[type=url], input[type=number], input[type=time], input:not([type]), select, textarea {
    width:100%; font:inherit; min-height:52px; padding:12px 14px; border-radius:12px; border:1px solid var(--line); background:var(--bg); color:var(--ink); }
  input:focus, select:focus, textarea:focus { outline:3px solid var(--accent); outline-offset:1px; border-color:transparent; }
  .check { display:flex; gap:12px; align-items:flex-start; font-weight:600; margin:16px 0 4px; cursor:pointer; }
  .check input { width:26px; height:26px; flex:none; accent-color:var(--accent); margin:1px 0 0; }
  button, a.btn { font:inherit; font-weight:700; border:0; border-radius:14px; min-height:52px; padding:12px 18px; background:var(--accent); color:var(--accent-ink); cursor:pointer; display:inline-flex; align-items:center; justify-content:center; text-decoration:none; }
  button.wide, a.btn.wide { width:100%; margin-top:16px; }
  button.secondary, a.btn.secondary { background:var(--card2); color:var(--ink); border:1px solid var(--line); }
  button.danger { background:transparent; color:var(--err); border:1px solid #5a2f2a; }
  button.icon { min-height:48px; min-width:48px; padding:8px 12px; }
  button:disabled { opacity:.6; cursor:progress; }
  button:focus-visible, a:focus-visible { outline:3px solid #fff; outline-offset:3px; }
  .row { display:flex; gap:10px; align-items:flex-end; } .row > * { flex:1; min-width:0; }
  .msg { margin-top:10px; min-height:1.4em; font-size:16px; color:var(--muted); }
  .msg.err { color:var(--err); } .msg.ok { color:var(--ok); }
  .status { display:flex; align-items:center; gap:14px; }
  .dot { width:18px; height:18px; border-radius:50%; background:#6b6158; flex:none; box-shadow:0 0 0 4px #ffffff10; }
  .dot.on { background:var(--ok); box-shadow:0 0 0 4px #6fcf8f33; }
  .dot.off { background:var(--err); box-shadow:0 0 0 4px #ff8a7a26; }
  .big { font-size:22px; font-weight:700; }
  dl.meta { display:grid; grid-template-columns:auto 1fr; gap:4px 14px; margin:14px 0 0; color:var(--muted); font-size:16px; }
  dl.meta dt { color:var(--muted); } dl.meta dd { margin:0; color:var(--ink); word-break:break-word; }
  ul.list { list-style:none; padding:0; margin:0; }
  ul.list li { display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 0; border-bottom:1px solid var(--line); }
  ul.list li:last-child { border-bottom:0; }
  ul.list .txt { flex:1; min-width:0; word-break:break-word; }
  ul.list .when { display:block; color:var(--muted); font-size:14px; }
  .empty { color:var(--muted); font-style:italic; }
  .lvl { display:inline-block; font-size:13px; font-weight:700; border-radius:999px; padding:2px 10px; margin-right:6px; background:var(--card2); border:1px solid var(--line); }
  .lvl.warn, .lvl.warning { color:#ffd27a; border-color:#6b5520; }
  .lvl.urgent, .lvl.critical, .lvl.error, .lvl.alert { color:var(--err); border-color:#5a2f2a; }
  .qr { background:#fff; border-radius:16px; padding:14px; width:min(280px,100%); margin:6px auto 10px; }
  .qr svg, .qr img { display:block; width:100%; height:auto; }
  .center { text-align:center; }
  .shot { margin-top:12px; border-radius:14px; overflow:hidden; border:1px solid var(--line); background:#000; }
  .shot img { display:block; width:100%; height:auto; }
  details.adv { margin-top:14px; } details.adv summary { cursor:pointer; color:var(--accent); font-weight:600; min-height:40px; display:flex; align-items:center; }
  .albums li input { min-height:48px; }
  .footer-actions { display:flex; flex-wrap:wrap; gap:10px; }
  .footer-actions > * { flex:1 1 200px; }
  [hidden] { display:none !important; }
  @media (max-width:480px) { .row.stack { flex-direction:column; align-items:stretch; } section.card { padding:16px; } }
</style></head>
<body><main>
<header class="top">
  <a class="brand" href="/"><span class="logo" aria-hidden="true">☀</span>Portal Home</a>
  <button id="logoutTop" class="secondary" type="button" hidden>Se déconnecter</button>
</header>

<!-- Login -->
<div id="loginView" hidden>
  <h1>Mon compte</h1>
  <p class="sub">Collez le code administrateur reçu à l'inscription.</p>
  <form id="loginForm" class="card" style="background:var(--card);border:1px solid var(--line);border-radius:20px;padding:20px">
    <label for="tokenIn" style="margin-top:0">Code administrateur</label>
    <input id="tokenIn" type="password" autocomplete="current-password" spellcheck="false" required>
    <button class="wide" type="submit" id="loginBtn">Se connecter</button>
    <div class="msg" id="loginMsg" role="alert"></div>
    <p class="hint" style="margin-top:12px">Pas encore de Portal Home ? <a href="/inscription">Créer mon Portal</a></p>
  </form>
</div>

<!-- Dashboard -->
<div id="appView" hidden>
  <h1 id="title">Mon Portal</h1>
  <p class="sub">Tout se règle d'ici ; le Portal se met à jour tout seul en quelques secondes.</p>

  <section class="card" aria-labelledby="hStatus">
    <h2 id="hStatus">État du Portal</h2>
    <div class="status"><span class="dot" id="dot" aria-hidden="true"></span><div><div class="big" id="statusText">Chargement…</div><div class="hint" id="statusSub"></div></div></div>
    <dl class="meta" id="statusMeta"></dl>
    <div class="row stack" style="margin-top:14px">
      <button type="button" class="secondary" id="refreshStatus">Actualiser</button>
      <a class="btn secondary" href="/installer">Installer / réinstaller</a>
    </div>
  </section>

  <section class="card" aria-labelledby="hShot">
    <h2 id="hShot">Capture d'écran</h2>
    <p class="hint" style="margin:0">Voir ce qu'affiche le Portal en ce moment.</p>
    <button type="button" class="wide" id="shotBtn">Capture d'écran</button>
    <div class="msg" id="shotMsg" aria-live="polite"></div>
    <div class="shot" id="shotBox" hidden><img id="shotImg" alt="Capture d'écran du Portal"></div>
  </section>

  <section class="card" aria-labelledby="hSettings">
    <h2 id="hSettings">Réglages</h2>
    <form id="settingsForm" novalidate>
      <label for="s_grandpaName">Comment appelle-t-on la personne ?<span class="hint">Le Portal l'appellera ainsi.</span></label>
      <input id="s_grandpaName" type="text" maxlength="40">

      <label for="s_assistantName">Nom de l'assistant<span class="hint">Facultatif, par exemple « Rosalie ».</span></label>
      <input id="s_assistantName" type="text" maxlength="40">

      <div class="row stack">
        <div><label for="s_language">Langue</label>
          <select id="s_language"><option value="fr">Français</option><option value="en">English</option></select></div>
        <div><label for="s_wakeWord">Mot de réveil</label><input id="s_wakeWord" type="text" maxlength="40" placeholder="bonjour portail"></div>
      </div>

      <label for="s_city">Ville<span class="hint">Pour la météo et l'heure.</span></label>
      <input id="s_city" type="text" maxlength="80" placeholder="Lyon">
      <label class="check"><input id="s_locationFixed" type="checkbox"><span>Ville fixe<span class="hint">Cochez pour toujours utiliser cette ville, au lieu de la position devinée par le réseau.</span></span></label>

      <label>Albums Google Photos<span class="hint">Liens d'albums partagés (photos.app.goo.gl/… ou photos.google.com/share/…).</span></label>
      <ul class="list albums" id="albums"></ul>
      <div class="row">
        <div><label for="albumNew" class="hint" style="font-weight:400;margin:6px 0 4px">Nouveau lien</label><input id="albumNew" type="url" inputmode="url" placeholder="https://photos.app.goo.gl/…"></div>
        <button type="button" id="albumAdd" class="secondary" style="flex:0 0 auto">Ajouter</button>
      </div>

      <label class="check"><input id="s_nightMode" type="checkbox"><span>Mode nuit<span class="hint">Horloge discrète et écran sombre pendant la nuit.</span></span></label>
      <div class="row" id="nightRow">
        <div><label for="s_nightStart">Début</label><input id="s_nightStart" type="time"></div>
        <div><label for="s_nightEnd">Fin</label><input id="s_nightEnd" type="time"></div>
      </div>

      <label for="s_slideSeconds">Durée de chaque photo (secondes)</label>
      <input id="s_slideSeconds" type="number" min="3" max="600" step="1" inputmode="numeric">

      <details class="adv">
        <summary>Réglages avancés</summary>
        <label for="s_timezone">Fuseau horaire<span class="hint">Par exemple Europe/Paris.</span></label>
        <input id="s_timezone" type="text" placeholder="Europe/Paris">
        <div class="row">
          <div><label for="s_lat">Latitude</label><input id="s_lat" type="number" step="any" inputmode="decimal"></div>
          <div><label for="s_lon">Longitude</label><input id="s_lon" type="number" step="any" inputmode="decimal"></div>
        </div>
      </details>

      <button class="wide" type="submit" id="saveSettings">Enregistrer</button>
      <div class="msg" id="settingsMsg" aria-live="polite"></div>
    </form>
  </section>

  <section class="card" aria-labelledby="hInvite">
    <h2 id="hInvite">Inviter la famille</h2>
    <p class="hint" style="margin:0 0 8px">Les proches scannent ce QR code avec leur téléphone pour rejoindre sur Telegram : envoyer des photos, appeler, recevoir les alertes.</p>
    <div class="qr" id="qr" hidden></div>
    <p class="center" id="inviteLinkP" hidden><a id="inviteLink" href="#" target="_blank" rel="noopener">Ouvrir le lien d'invitation</a></p>
    <div class="row stack">
      <button type="button" class="secondary" id="copyInvite" hidden>Copier le lien</button>
      <button type="button" class="secondary" id="shareInvite" hidden>Partager</button>
    </div>
    <div class="msg" id="inviteMsg" aria-live="polite"></div>
  </section>

  <section class="card" aria-labelledby="hConn">
    <h2 id="hConn">Connexions</h2>
    <p class="hint" style="margin:0 0 8px">Connectez un compte Google pour que le Portal connaisse les <b>contacts</b> (numéros, anniversaires, photos) et les <b>rendez-vous de l'agenda</b>. Lecture seule : rien n'est modifié dans le compte.</p>
    <div id="gState" class="txt">Chargement…</div>
    <div class="row stack">
      <button type="button" id="gConnect" hidden>Connecter un compte Google</button>
      <button type="button" class="secondary" id="gSync" hidden>Mettre à jour maintenant</button>
      <button type="button" class="danger" id="gOff" hidden>Déconnecter Google</button>
    </div>
    <div class="msg" id="gMsg" aria-live="polite"></div>
  </section>

  <section class="card" aria-labelledby="hBug">
    <h2 id="hBug">Signaler un problème</h2>
    <p class="hint" style="margin:0 0 8px">Un rapport technique (journaux, versions, capture d'écran, dernière conversation) est envoyé aux responsables techniques. Le Portal en envoie aussi tout seul quand une erreur se répète, ou quand on lui dit « ça ne marche pas ».</p>
    <form id="bugForm">
      <label for="bugIn">Ce qui ne marche pas</label>
      <textarea id="bugIn" rows="3" placeholder="Ex. : la météo de la semaine reste vide"></textarea>
      <button class="wide" type="submit">Envoyer le rapport</button>
    </form>
    <p class="hint" id="supState" style="margin:14px 0 4px"></p>
    <label for="hookIn">Webhook (agent de correction, facultatif)</label>
    <input id="hookIn" type="url" placeholder="https://…" autocomplete="off" spellcheck="false">
    <p class="hint" style="margin:4px 0 0">Chaque rapport y est envoyé en POST JSON, signé avec l'en-tête <code>x-portal-signature</code> (HMAC-SHA256 du corps) et ce secret : <code id="hookSecret">…</code></p>
    <div class="row stack">
      <button type="button" class="secondary" id="hookSave">Enregistrer le webhook</button>
      <button type="button" class="secondary" id="bugTest">Envoyer un test</button>
    </div>
    <div class="msg" id="bugMsg" aria-live="polite"></div>
  </section>

  <section class="card" aria-labelledby="hAlerts">
    <h2 id="hAlerts">Alertes récentes</h2>
    <ul class="list" id="alerts"><li class="empty">Chargement…</li></ul>
  </section>

  <section class="card" aria-labelledby="hMemory">
    <h2 id="hMemory">Ce dont l'assistant se souvient</h2>
    <p class="hint" style="margin:0 0 6px">Supprimez un souvenir s'il est faux ou si vous préférez qu'il l'oublie.</p>
    <ul class="list" id="memory"><li class="empty">Chargement…</li></ul>
    <div class="msg" id="memoryMsg" aria-live="polite"></div>
  </section>

  <section class="card" aria-labelledby="hKey">
    <h2 id="hKey">Clé API Anthropic</h2>
    <p class="hint" style="margin:0">Remplacez la clé utilisée par l'assistant. Elle est vérifiée avant d'être enregistrée. <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">Gérer mes clés</a></p>
    <form id="keyForm">
      <label for="keyIn">Nouvelle clé</label>
      <input id="keyIn" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-…">
      <button class="wide" type="submit" id="keyBtn">Mettre à jour la clé</button>
      <div class="msg" id="keyMsg" aria-live="polite"></div>
    </form>
  </section>

  <div class="footer-actions">
    <a class="btn secondary" href="/installer">Installer sur le Portal</a>
    <button type="button" class="danger" id="logout">Se déconnecter</button>
  </div>
</div>

<script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"></script>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var KEY = "ph.adminToken";
  function getToken() { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function setToken(v) { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (e) {} }
  var token = getToken();
  var settings = {};
  var albums = [];

  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) { if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]); }
    if (text != null) n.textContent = text;
    return n;
  }
  function say(id, text, kind) { var m = $(id); m.textContent = text || ""; m.className = "msg" + (kind ? " " + kind : ""); }
  function errText(e) { return e && e.message ? e.message : String(e); }

  function AuthError(msg) { this.message = msg; this.auth = true; }
  async function api(path, opts) {
    opts = opts || {};
    var headers = { authorization: "Bearer " + token };
    if (opts.body && typeof opts.body === "string") headers["content-type"] = "application/json";
    var r = await fetch(path, { method: opts.method || "GET", headers: headers, body: opts.body, cache: "no-store" });
    if (r.status === 401 || r.status === 403) { throw new AuthError("Code administrateur refusé."); }
    if (opts.raw) return r;
    var data = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(data.error || ("Erreur " + r.status));
    return data;
  }
  function handleAuth(e) { if (e && e.auth) { logout("Votre session a expiré ou le code est invalide. Reconnectez-vous."); return true; } return false; }

  function toMs(t) {
    if (t == null || t === "") return NaN;
    if (typeof t === "number") return t < 1e12 ? t * 1000 : t;
    var n = Number(t); if (!isNaN(n)) return n < 1e12 ? n * 1000 : n;
    var d = Date.parse(String(t).indexOf("T") < 0 && String(t).indexOf(" ") > 0 ? String(t).replace(" ", "T") + "Z" : t);
    return d;
  }
  function ago(ms, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ms) / 1000));
    if (s < 60) return "à l'instant";
    var m = Math.round(s / 60); if (m < 60) return "il y a " + m + " min";
    var h = Math.round(m / 60); if (h < 48) return "il y a " + h + " h";
    return "il y a " + Math.round(h / 24) + " jours";
  }
  function fmtDate(t) {
    var ms = toMs(t); if (isNaN(ms)) return "";
    try { return new Date(ms).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }); } catch (e) { return new Date(ms).toLocaleString(); }
  }

  /* ---------- views ---------- */
  function showLogin(message) {
    $("loginView").hidden = false; $("appView").hidden = true; $("logoutTop").hidden = true;
    if (message) say("loginMsg", message, "err");
    $("tokenIn").focus();
  }
  function showApp() {
    $("loginView").hidden = true; $("appView").hidden = false; $("logoutTop").hidden = false;
    loadAll();
  }
  function logout(message) { token = ""; setToken(""); stopTimers(); showLogin(message || ""); }
  $("logout").onclick = function () { logout(); };
  $("logoutTop").onclick = function () { logout(); };

  $("loginForm").addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var t = $("tokenIn").value.trim();
    if (!t) return say("loginMsg", "Collez votre code administrateur.", "err");
    $("loginBtn").disabled = true; say("loginMsg", "Vérification…");
    token = t;
    try { await api("/api/admin/status"); setToken(t); $("tokenIn").value = ""; say("loginMsg", ""); showApp(); }
    catch (e) { token = ""; say("loginMsg", e.auth ? "Code incorrect." : "Connexion impossible : " + errText(e), "err"); }
    finally { $("loginBtn").disabled = false; }
  });

  var statusTimer = null;
  function stopTimers() { if (statusTimer) clearInterval(statusTimer); statusTimer = null; }
  function loadAll() {
    loadStatus(); loadSettings(); loadInvite(); loadAlerts(); loadMemory(); loadGoogle(); loadSupport();
    stopTimers(); statusTimer = setInterval(loadStatus, 30000);
  }

  /* ---------- status ---------- */
  async function loadStatus() {
    try {
      var s = await api("/api/admin/status");
      var now = toMs(s.now); if (isNaN(now)) now = Date.now();
      var app = s.app || null;
      var meta = $("statusMeta"); meta.textContent = "";
      function row(k, v) { if (v == null || v === "") return; meta.appendChild(el("dt", null, k)); meta.appendChild(el("dd", null, String(v))); }
      if (!app || isNaN(toMs(app.at))) {
        $("dot").className = "dot";
        $("statusText").textContent = "Pas encore installé";
        $("statusSub").textContent = "Le Portal ne s'est jamais connecté. Lancez l'installation depuis un ordinateur.";
      } else {
        var at = toMs(app.at), online = now - at < 5 * 60 * 1000;
        $("dot").className = "dot " + (online ? "on" : "off");
        $("statusText").textContent = online ? "En ligne" : "Hors ligne";
        $("statusSub").textContent = "Dernier signe de vie " + ago(at, now) + ".";
        row("Version", app.bundleVersion);
      }
      var up = s.updater || null;
      if (up && up.at != null && !isNaN(toMs(up.at))) row("Mise à jour auto", "active, vue " + ago(toMs(up.at), now));
    } catch (e) {
      if (handleAuth(e)) return;
      $("statusText").textContent = "Statut indisponible"; $("statusSub").textContent = errText(e);
    }
  }
  $("refreshStatus").onclick = loadStatus;

  /* ---------- settings ---------- */
  var TEXT_KEYS = ["grandpaName", "assistantName", "language", "city", "timezone", "wakeWord", "nightStart", "nightEnd"];
  function renderAlbums() {
    var ul = $("albums"); ul.textContent = "";
    if (!albums.length) { ul.appendChild(el("li", { class: "empty" }, "Aucun album pour l'instant.")); return; }
    albums.forEach(function (url, i) {
      var li = el("li");
      var inp = el("input", { type: "url", "aria-label": "Album " + (i + 1) }); inp.value = url;
      inp.addEventListener("change", function () { albums[i] = inp.value.trim(); });
      var del = el("button", { type: "button", class: "danger icon", "aria-label": "Retirer l'album " + (i + 1) }, "Retirer");
      del.onclick = function () { albums.splice(i, 1); renderAlbums(); };
      li.appendChild(inp); li.appendChild(del); ul.appendChild(li);
    });
  }
  $("albumAdd").onclick = function () {
    var v = $("albumNew").value.trim();
    if (!v) return;
    if (!/^https?:\/\//i.test(v)) { say("settingsMsg", "Le lien doit commencer par https://", "err"); return; }
    albums.push(v); $("albumNew").value = ""; renderAlbums(); say("settingsMsg", "Album ajouté — pensez à enregistrer.");
  };
  $("albumNew").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); $("albumAdd").click(); } });
  function syncNight() { $("nightRow").style.opacity = $("s_nightMode").checked ? "1" : ".5"; }
  $("s_nightMode").addEventListener("change", syncNight);

  async function loadSettings() {
    try {
      var d = await api("/api/admin/settings");
      settings = d.settings || {};
      TEXT_KEYS.forEach(function (k) { var n = $("s_" + k); if (n) n.value = settings[k] == null ? "" : String(settings[k]); });
      if (["fr", "en"].indexOf(settings.language) < 0) $("s_language").value = "fr";
      $("s_locationFixed").checked = !!settings.locationFixed;
      $("s_nightMode").checked = settings.nightMode === true;
      $("s_slideSeconds").value = settings.slideSeconds == null ? "" : settings.slideSeconds;
      $("s_lat").value = settings.lat == null ? "" : settings.lat;
      $("s_lon").value = settings.lon == null ? "" : settings.lon;
      var a = settings.googleAlbumUrls;
      albums = Array.isArray(a) ? a.slice() : (typeof a === "string" ? a.split(/[\s,]+/).filter(Boolean) : []);
      renderAlbums(); syncNight();
      if (settings.grandpaName) $("title").textContent = "Le Portal de " + settings.grandpaName;
    } catch (e) { if (!handleAuth(e)) say("settingsMsg", "Impossible de charger les réglages : " + errText(e), "err"); }
  }

  $("settingsForm").addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var patch = {};
    TEXT_KEYS.forEach(function (k) { var n = $("s_" + k); if (n) patch[k] = n.value.trim(); });
    if (!patch.grandpaName) { say("settingsMsg", "Le prénom ne peut pas être vide.", "err"); $("s_grandpaName").focus(); return; }
    if (!patch.wakeWord) delete patch.wakeWord;
    if (!patch.nightStart) delete patch.nightStart;
    if (!patch.nightEnd) delete patch.nightEnd;
    if (!patch.timezone) delete patch.timezone;
    patch.locationFixed = $("s_locationFixed").checked;
    patch.nightMode = $("s_nightMode").checked;
    var sec = parseInt($("s_slideSeconds").value, 10); if (!isNaN(sec)) patch.slideSeconds = Math.min(600, Math.max(3, sec));
    var lat = parseFloat($("s_lat").value), lon = parseFloat($("s_lon").value);
    if (!isNaN(lat) && lat !== Number(settings.lat)) patch.lat = lat;
    if (!isNaN(lon) && lon !== Number(settings.lon)) patch.lon = lon;
    var pending = $("albumNew").value.trim(); if (/^https?:\/\//i.test(pending)) { albums.push(pending); $("albumNew").value = ""; }
    patch.googleAlbumUrls = albums.map(function (u) { return String(u).trim(); }).filter(Boolean);
    $("saveSettings").disabled = true; say("settingsMsg", "Enregistrement…");
    try {
      var d = await api("/api/admin/settings", { method: "PATCH", body: JSON.stringify(patch) });
      if (d && d.settings) settings = d.settings;
      say("settingsMsg", "Enregistré ✓ Le Portal se met à jour dans quelques secondes.", "ok");
      loadSettings();
    } catch (e) { if (!handleAuth(e)) say("settingsMsg", "Échec : " + errText(e), "err"); }
    finally { $("saveSettings").disabled = false; }
  });

  /* ---------- anthropic key ---------- */
  $("keyForm").addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var k = $("keyIn").value.trim();
    if (k.indexOf("sk-ant-") !== 0) { say("keyMsg", "La clé doit commencer par « sk-ant- ».", "err"); return; }
    $("keyBtn").disabled = true; say("keyMsg", "Vérification de la clé…");
    try { await api("/api/admin/anthropic-key", { method: "PUT", body: JSON.stringify({ key: k }) }); $("keyIn").value = ""; say("keyMsg", "Clé mise à jour ✓", "ok"); }
    catch (e) { if (!handleAuth(e)) say("keyMsg", "Clé refusée : " + errText(e), "err"); }
    finally { $("keyBtn").disabled = false; }
  });

  /* ---------- invite ---------- */
  var inviteUrl = "";
  async function loadInvite() {
    try {
      var d = await api("/api/admin/invite");
      inviteUrl = d.url || "";
      if (!inviteUrl) { say("inviteMsg", "Lien d'invitation indisponible pour le moment."); return; }
      $("inviteLink").href = inviteUrl; $("inviteLinkP").hidden = false; $("copyInvite").hidden = false;
      if (navigator.share) $("shareInvite").hidden = false;
      if (typeof window.qrcode === "function") {
        var qr = window.qrcode(0, "M"); qr.addData(inviteUrl); qr.make();
        $("qr").innerHTML = qr.createSvgTag(6, 2);
        var svg = $("qr").querySelector("svg"); if (svg) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "QR code d'invitation Telegram"); svg.removeAttribute("width"); svg.removeAttribute("height"); }
        $("qr").hidden = false;
      } else {
        say("inviteMsg", "Le QR code n'a pas pu être affiché ; partagez le lien ci-dessus.");
      }
      if (d.code) say("inviteMsg", "Code famille : " + d.code);
    } catch (e) { if (!handleAuth(e)) say("inviteMsg", "Invitation indisponible : " + errText(e), "err"); }
  }
  $("copyInvite").onclick = async function () {
    try { await navigator.clipboard.writeText(inviteUrl); say("inviteMsg", "Lien copié ✓", "ok"); }
    catch (e) { say("inviteMsg", inviteUrl); }
  };
  $("shareInvite").onclick = function () {
    navigator.share({ title: "Portal Home", text: "Rejoins le Portal de la famille sur Telegram :", url: inviteUrl }).catch(function () {});
  };

  /* ---------- alerts ---------- */
  var LEVELS = { info: "Info", warn: "Attention", warning: "Attention", urgent: "Urgent", critical: "Urgent", error: "Erreur", alert: "Alerte" };
  async function loadAlerts() {
    var ul = $("alerts");
    try {
      var d = await api("/api/admin/alerts");
      var list = (d.alerts || []).slice(0, 30);
      ul.textContent = "";
      if (!list.length) { ul.appendChild(el("li", { class: "empty" }, "Aucune alerte. Tout va bien.")); return; }
      list.forEach(function (a) {
        var li = el("li"), t = el("div", { class: "txt" });
        var lvl = String(a.level || "info").toLowerCase();
        t.appendChild(el("span", { class: "lvl " + lvl }, LEVELS[lvl] || lvl));
        t.appendChild(document.createTextNode(a.text || ""));
        t.appendChild(el("span", { class: "when" }, fmtDate(a.created_at)));
        li.appendChild(t); ul.appendChild(li);
      });
    } catch (e) { if (handleAuth(e)) return; ul.textContent = ""; ul.appendChild(el("li", { class: "empty" }, "Alertes indisponibles : " + errText(e))); }
  }

  /* ---------- problem reports ---------- */
  async function loadSupport() {
    try {
      var d = await api("/api/admin/support");
      $("hookIn").value = d.webhookUrl || "";
      $("hookSecret").textContent = d.secret;
      $("supState").textContent = d.chats
        ? "Responsables techniques sur Telegram : " + d.chats + "."
        : "Aucun responsable technique sur Telegram : envoyez /support au bot de la famille pour recevoir les rapports.";
    } catch (e) { handleAuth(e); }
  }
  $("bugForm").onsubmit = async function (ev) {
    ev.preventDefault();
    var t = $("bugIn").value.trim();
    if (!t) { say("bugMsg", "Décrivez le problème.", "err"); return; }
    say("bugMsg", "Envoi…");
    try {
      var r = await api("/api/admin/report", { method: "POST", body: JSON.stringify({ summary: t }) });
      $("bugIn").value = "";
      say("bugMsg", "Rapport envoyé ✓" + (r.delivered.length ? "" : " (gardé ici : aucun destinataire configuré)"), "ok");
    } catch (e) { if (!handleAuth(e)) say("bugMsg", "Échec : " + errText(e), "err"); }
  };
  $("hookSave").onclick = async function () {
    var u = $("hookIn").value.trim();
    if (u && !/^https:\/\//.test(u)) { say("bugMsg", "L'adresse doit commencer par https://", "err"); return; }
    try { await api("/api/admin/settings", { method: "PATCH", body: JSON.stringify({ supportWebhookUrl: u || null }) }); say("bugMsg", "Webhook enregistré ✓", "ok"); }
    catch (e) { if (!handleAuth(e)) say("bugMsg", "Échec : " + errText(e), "err"); }
  };
  $("bugTest").onclick = async function () {
    say("bugMsg", "Envoi du test…");
    try {
      var r = await api("/api/admin/report", { method: "POST", body: JSON.stringify({ test: true }) });
      say("bugMsg", r.delivered.length ? "Test envoyé : " + r.delivered.join(", ") : "Aucun destinataire : envoyez /support au bot ou ajoutez un webhook.", r.delivered.length ? "ok" : "err");
    } catch (e) { if (!handleAuth(e)) say("bugMsg", "Échec : " + errText(e), "err"); }
  };

  /* ---------- connexions: Google ---------- */
  async function loadGoogle() {
    var st = $("gState");
    try {
      var g = await api("/api/admin/google");
      $("gConnect").hidden = g.connected || !g.configured;
      $("gSync").hidden = $("gOff").hidden = !g.connected;
      if (!g.configured) { st.textContent = "Bientôt disponible."; return; }
      if (!g.connected) { st.textContent = "Aucun compte Google connecté."; return; }
      st.textContent = "Connecté : " + (g.email || "compte Google") + " — " + g.contacts + " contacts, " + g.events + " rendez-vous à venir" +
        (g.lastSync ? " (mis à jour " + fmtDate(g.lastSync) + ")" : "") + ".";
      if (g.error) say("gMsg", g.error, "err");
    } catch (e) { if (!handleAuth(e)) st.textContent = "Indisponible : " + errText(e); }
  }
  $("gConnect").onclick = async function () {
    try { var d = await api("/api/admin/google/start", { method: "POST", body: "{}" }); location.href = d.url; }
    catch (e) { if (!handleAuth(e)) say("gMsg", "Échec : " + errText(e), "err"); }
  };
  $("gSync").onclick = async function () {
    $("gSync").disabled = true; say("gMsg", "Mise à jour…");
    try { await api("/api/admin/google/sync", { method: "POST", body: "{}" }); say("gMsg", "À jour ✓", "ok"); loadGoogle(); }
    catch (e) { if (!handleAuth(e)) say("gMsg", "Échec : " + errText(e), "err"); }
    $("gSync").disabled = false;
  };
  $("gOff").onclick = async function () {
    if (!confirm("Déconnecter le compte Google ? Le Portal oubliera ses contacts et son agenda.")) return;
    try { await api("/api/admin/google", { method: "DELETE" }); say("gMsg", "Déconnecté ✓", "ok"); loadGoogle(); }
    catch (e) { if (!handleAuth(e)) say("gMsg", "Échec : " + errText(e), "err"); }
  };
  (function () {
    var q = new URLSearchParams(location.search).get("google");
    if (!q) return;
    history.replaceState(null, "", location.pathname);
    setTimeout(function () { say("gMsg", q === "ok" ? "Compte Google connecté ✓" : q === "cancelled" ? "Connexion Google annulée." : "La connexion Google a échoué, réessayez.", q === "ok" ? "ok" : "err"); }, 300);
  })();

  /* ---------- memory ---------- */
  async function loadMemory() {
    var ul = $("memory");
    try {
      var d = await api("/api/admin/memory");
      var list = d.memory || [];
      ul.textContent = "";
      if (!list.length) { ul.appendChild(el("li", { class: "empty" }, "Rien pour l'instant. L'assistant retiendra ce qui compte au fil des conversations.")); return; }
      list.forEach(function (m) {
        var li = el("li"), t = el("div", { class: "txt" }, m.text || "");
        t.appendChild(el("span", { class: "when" }, fmtDate(m.created_at)));
        var del = el("button", { type: "button", class: "danger icon", "aria-label": "Oublier : " + (m.text || "") }, "Oublier");
        del.onclick = async function () {
          if (!confirm("Faire oublier ce souvenir à l'assistant ?")) return;
          del.disabled = true;
          try { await api("/api/admin/memory/" + encodeURIComponent(m.id), { method: "DELETE" }); li.remove(); say("memoryMsg", "Oublié ✓", "ok"); if (!ul.children.length) loadMemory(); }
          catch (e) { del.disabled = false; if (!handleAuth(e)) say("memoryMsg", "Échec : " + errText(e), "err"); }
        };
        li.appendChild(t); li.appendChild(del); ul.appendChild(li);
      });
    } catch (e) { if (handleAuth(e)) return; ul.textContent = ""; ul.appendChild(el("li", { class: "empty" }, "Souvenirs indisponibles : " + errText(e))); }
  }

  /* ---------- screenshot ---------- */
  var shotUrl = "";
  async function fetchShot() {
    var r = await api("/api/admin/screenshot", { raw: true });
    if (!r.ok) return null;
    var type = r.headers.get("content-type") || "";
    if (type.indexOf("image/") !== 0) return null;
    var b = await r.blob();
    var key = [r.headers.get("last-modified") || "", r.headers.get("etag") || "", b.size].join("|");
    return { blob: b, key: key };
  }
  function showShot(s) {
    if (shotUrl) URL.revokeObjectURL(shotUrl);
    shotUrl = URL.createObjectURL(s.blob);
    $("shotImg").src = shotUrl; $("shotBox").hidden = false;
  }
  $("shotBtn").onclick = async function () {
    var btn = $("shotBtn"); btn.disabled = true;
    say("shotMsg", "Demande envoyée au Portal…");
    try {
      var before = await fetchShot().catch(function () { return null; });
      await api("/api/admin/command", { method: "POST", body: JSON.stringify({ command: "screenshot" }) });
      var started = Date.now(), got = null;
      while (Date.now() - started < 45000) {
        await new Promise(function (r) { setTimeout(r, 2500); });
        var s = await fetchShot().catch(function (e) { if (e && e.auth) throw e; return null; });
        if (s && (!before || s.key !== before.key)) { got = s; break; }
        say("shotMsg", "En attente du Portal… (" + Math.round((Date.now() - started) / 1000) + " s)");
      }
      if (got) { showShot(got); say("shotMsg", "Capture reçue " + new Date().toLocaleTimeString("fr-FR") + " ✓", "ok"); }
      else if (before) { showShot(before); say("shotMsg", "Le Portal n'a pas répondu à temps : voici la dernière capture connue. Est-il en ligne ?", "err"); }
      else say("shotMsg", "Le Portal n'a pas répondu. Vérifiez qu'il est allumé et connecté au Wi‑Fi.", "err");
    } catch (e) { if (!handleAuth(e)) say("shotMsg", "Échec : " + errText(e), "err"); }
    finally { btn.disabled = false; }
  };

  if (token) showApp(); else showLogin();
})();
</script>
</main></body></html>`;
}
