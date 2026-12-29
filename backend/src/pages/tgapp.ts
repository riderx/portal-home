/** Telegram Mini App page (/tg): profile, call, reminders, language, problem reports. API: /api/tg/* (tgapp.ts). */
export const tgAppPage = () => `<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Portal</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"></script>
<style>
  :root {
    --bg: var(--tg-theme-bg-color, #fff); --text: var(--tg-theme-text-color, #111); --hint: var(--tg-theme-hint-color, #888);
    --btn: var(--tg-theme-button-color, #2481cc); --btn-text: var(--tg-theme-button-text-color, #fff);
    --card: var(--tg-theme-secondary-bg-color, #f2f2f5); --danger: var(--tg-theme-destructive-text-color, #d92d20);
  }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font: 17px/1.4 system-ui, -apple-system, sans-serif; padding: 12px 14px 40px; }
  h2 { font-size: 15px; text-transform: uppercase; letter-spacing: .04em; color: var(--hint); margin: 22px 4px 8px; font-weight: 600; }
  .card { background: var(--card); border-radius: 16px; padding: 14px; }
  .me { display:flex; gap:16px; align-items:center; }
  .avatar { width:96px; height:96px; border-radius:50%; object-fit:cover; background:#ccc; flex:none; display:grid; place-items:center; font-size:40px; color:#fff; }
  .me b { font-size: 22px; display:block; }
  .me span { color: var(--hint); }
  button { font: inherit; border:0; border-radius:12px; padding:12px 14px; background: var(--btn); color: var(--btn-text); font-weight:600; width:100%; margin-top:10px; }
  button.secondary { background: transparent; color: var(--btn); border: 1.5px solid var(--btn); }
  button.danger { background: transparent; color: var(--danger); width:auto; padding:6px 10px; margin:0; }
  button.big { font-size: 20px; padding: 16px; }
  input, select, textarea { font: inherit; width:100%; padding:11px 12px; border-radius:10px; border:1px solid color-mix(in srgb, var(--hint) 40%, transparent); background: var(--bg); color: var(--text); margin-top:6px; }
  label { display:block; margin-top:10px; color: var(--hint); font-size: 15px; }
  .row { display:flex; gap:8px; }
  .row > * { flex:1; }
  ul { list-style:none; padding:0; margin:0; }
  li { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:10px 2px; border-bottom: 1px solid color-mix(in srgb, var(--hint) 25%, transparent); }
  li:last-child { border-bottom:0; }
  .msg { min-height: 1.2em; margin-top: 8px; color: var(--hint); }
  .switch { display:flex; align-items:center; justify-content:space-between; gap:12px; }
  .switch input { width:auto; transform: scale(1.4); }
  #err { color: var(--danger); padding: 20px 4px; }
  .grid { display:grid; grid-template-columns: repeat(3, 1fr); gap:6px; margin-top:12px; }
  .ph { position:relative; aspect-ratio:1; border-radius:10px; overflow:hidden; background:#0002; }
  .ph img { width:100%; height:100%; object-fit:cover; display:block; }
  .ph .who { position:absolute; left:4px; bottom:4px; font-size:12px; background:#000a; color:#fff; padding:1px 6px; border-radius:8px; }
  .ph .x { position:absolute; right:4px; top:4px; width:30px; height:30px; padding:0; margin:0; border-radius:50%; background:#000b; color:#fff; font-size:16px; }
  .fam { display:grid; grid-template-columns: repeat(3, 1fr); gap:14px 8px; }
  .fam .p { text-align:center; min-width:0; }
  .fam .pic { width:76px; height:76px; margin:0 auto 6px; border-radius:50%; object-fit:cover; background:#9aa4; display:grid; place-items:center; font-size:30px; color:#fff; font-weight:600; }
  .fam .p.self .pic { outline: 3px solid var(--btn); outline-offset: 2px; }
  .fam b { display:block; font-size:16px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .fam small { color: var(--hint); font-size:13px; display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  #qr { display:grid; place-items:center; margin-top:12px; }
  #qr img { width: 220px; height: 220px; image-rendering: pixelated; background:#fff; padding:8px; border-radius:12px; }
  .album a { color: var(--btn); text-decoration:none; word-break: break-all; }
</style></head>
<body>
<div id="err" hidden></div>
<div id="app" hidden>
  <div class="card me">
    <div id="avatar" class="avatar"></div>
    <div><b id="myName"></b><span id="myRel"></span><div class="msg" id="seenBy"></div></div>
  </div>
  <button class="big" id="callBtn"></button>
  <button class="secondary" id="lookBtn" hidden></button>
  <div class="msg" id="lookMsg"></div>

  <h2 id="hFamily"></h2>
  <div class="card">
    <div class="fam" id="famList"></div>
    <button class="secondary" id="inviteOpen"></button>
    <div id="invitePanel" hidden>
      <label for="invName" id="lInvName"></label><input id="invName" maxlength="40">
      <label for="invRel" id="lInvRel"></label><input id="invRel" maxlength="40">
      <button id="invSend"></button>
      <div class="row">
        <button class="secondary" id="invOther"></button>
        <button class="secondary" id="invQr"></button>
      </div>
      <div id="qr" hidden></div>
      <div class="msg" id="invMsg"></div>
    </div>
  </div>

  <h2 id="hProfile"></h2>
  <div class="card">
    <label for="nameIn" id="lName"></label><input id="nameIn" maxlength="40">
    <label for="relIn" id="lRel"></label><input id="relIn" maxlength="40">
    <button id="saveProfile"></button>
    <div class="row">
      <button class="secondary" id="photoBtn"></button>
      <button class="secondary" id="tgPhotoBtn"></button>
    </div>
    <input type="file" id="photoIn" accept="image/*" hidden>
    <div class="msg" id="profileMsg"></div>
  </div>

  <h2 id="hPhotos"></h2>
  <div class="card">
    <ul id="albumList"></ul>
    <input id="albumIn" placeholder="https://photos.app.goo.gl/…" inputmode="url">
    <button class="secondary" id="albumAdd"></button>
    <div class="msg" id="photoMsg"></div>
    <div class="grid" id="photoGrid"></div>
  </div>

  <h2 id="hRem"></h2>
  <div class="card">
    <ul id="remList"></ul>
    <div class="row"><input type="time" id="remTime" value="09:00"><input id="remText"></div>
    <button id="remAdd"></button>
    <div class="msg" id="remMsg"></div>
  </div>

  <h2 id="hLang"></h2>
  <div class="card"><select id="langSel"></select></div>

  <h2 id="hBug"></h2>
  <div class="card">
    <select id="bugKind" aria-label="Type">
      <option value="bug"></option>
      <option value="feature"></option>
    </select>
    <textarea id="bugIn" rows="3"></textarea>
    <button class="secondary" id="bugBtn"></button>
    <div class="switch" style="margin-top:12px"><span id="lSupport"></span><input type="checkbox" id="supportIn"></div>
    <div class="msg" id="bugMsg"></div>
  </div>
</div>
<script>
const tg = window.Telegram && Telegram.WebApp;
if (tg) { tg.ready(); tg.expand(); }
const initData = tg ? tg.initData : "";
const $ = (id) => document.getElementById(id);
const T = {
  fr: { family: (n) => "La famille de " + n, you: "(vous)", photos: "Photos", addAlbum: "Ajouter un album Google Photos", albumOk: "Album ajouté ✓ (il apparaît sur le Portal dans quelques minutes)", remove: "Retirer", delPhoto: "Supprimer cette photo du Portal ?", yourPhotos: "Les photos envoyées par la famille (vous pouvez supprimer les vôtres) :", call: (n) => "📹 Appeler " + n + " en vidéo", seen: (n) => n + " vous voit comme ça sur son Portal.", profile: "Mon profil", name: "Mon prénom", rel: (n) => "Mon lien avec " + n + " (fille, petit-fils, voisine…)", save: "Enregistrer", photo: "📷 Changer la photo", tgPhoto: "Photo Telegram", saved: "Enregistré ✓", photoOk: "Photo mise à jour ✓", noTgPhoto: "Pas de photo Telegram visible.", rem: (n) => "Rappels de " + n, remText: "Prendre les comprimés", add: "Ajouter le rappel", daily: "tous les jours", del: "Supprimer", lang: "Langue", bug: "Signaler un bug / proposer une idée", bugOpt: "🐛 Un problème / bug", featOpt: "✨ Une idée / fonctionnalité", bugPh: "Décrivez le problème ou la fonctionnalité souhaitée…", featPh: "Décrivez la fonctionnalité souhaitée…", send: "Envoyer", sent: "Merci, transmis au système de correction automatique ✓", sentFeat: "Merci, idée transmise au système automatique ✓", support: "Recevoir les rapports techniques", calling: "Appel en cours…", none: "Aucun rappel.", look: (n) => "👁 Voir la caméra de " + n, lookConfirm: (n) => "Ouvrir la caméra du Portal sans que " + n + " ait à répondre ? Le Portal sonne doucement et affiche votre nom.", lookOpening: "Ouverture de la caméra…", invite: "➕ Inviter quelqu'un", invName: "Son prénom (facultatif)", invRel: (n) => "Son lien avec " + n + " (facultatif)", invSend: "📨 Envoyer l'invitation sur Telegram", invOther: "SMS, WhatsApp…", invQr: "QR code", invQrHint: "Faites scanner ce code avec l'appareil photo de son téléphone.", invCopied: "Lien copié ✓ — collez-le dans un SMS ou WhatsApp.", invNote: "Vous serez prévenu quand la personne aura rejoint." },
  en: { family: (n) => n + "'s family", you: "(you)", photos: "Photos", addAlbum: "Add a Google Photos album", albumOk: "Album added ✓ (shows on the Portal in a few minutes)", remove: "Remove", delPhoto: "Delete this photo from the Portal?", yourPhotos: "Photos sent by the family (you can delete yours):", call: (n) => "📹 Video call " + n, seen: (n) => n + " sees you like this on the Portal.", profile: "My profile", name: "My first name", rel: (n) => "How " + n + " knows me (daughter, grandson, neighbour…)", save: "Save", photo: "📷 Change photo", tgPhoto: "Telegram photo", saved: "Saved ✓", photoOk: "Photo updated ✓", noTgPhoto: "No visible Telegram photo.", rem: (n) => n + "'s reminders", remText: "Take the pills", add: "Add reminder", daily: "every day", del: "Delete", lang: "Language", bug: "Report a bug / request a feature", bugOpt: "🐛 Bug / problem", featOpt: "✨ Feature / idea", bugPh: "What does not work on the Portal…", featPh: "Describe the feature you would like…", send: "Send", sent: "Thanks, sent to the auto-fix system ✓", sentFeat: "Thanks, feature sent to the auto-fix system ✓", support: "Receive technical reports", calling: "Calling…", none: "No reminders.", look: (n) => "👁 Look through " + n + "'s camera", lookConfirm: (n) => "Open the Portal's camera without " + n + " answering? The Portal chimes softly and shows your name.", lookOpening: "Opening the camera…", invite: "➕ Invite someone", invName: "Their first name (optional)", invRel: (n) => "How they know " + n + " (optional)", invSend: "📨 Send the invitation on Telegram", invOther: "SMS, WhatsApp…", invQr: "QR code", invQrHint: "Let them scan this code with their phone's camera.", invCopied: "Link copied ✓ — paste it in an SMS or WhatsApp.", invNote: "You'll be told when they have joined." },
};
let t = T.fr, me = null;
const seenErrs = new Set();
function reportClientError(where, err) {
  if (!initData) return;
  const msg = String(err && err.message ? err.message : err || "").slice(0, 800);
  if (!msg) return;
  const key = where + "|" + msg;
  if (seenErrs.has(key)) return;
  seenErrs.add(key);
  fetch("/api/tg/client-error", {
    method: "POST",
    headers: { "content-type": "application/json", "x-tg-init-data": initData },
    body: JSON.stringify({ where, message: msg, ua: navigator.userAgent }),
  }).catch(() => {});
}
window.addEventListener("error", (e) => reportClientError("onerror", e.message + " " + (e.filename || "") + ":" + (e.lineno || "")));
window.addEventListener("unhandledrejection", (e) => reportClientError("unhandledrejection", e.reason));
async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { "x-tg-init-data": initData, ...(opts.body && typeof opts.body === "string" ? { "content-type": "application/json" } : {}), ...(opts.headers || {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const err = new Error(d.error || "Erreur " + r.status); err.status = r.status; throw err; }
  return d;
}
const say = (id, text) => { $(id).textContent = text || ""; };
function render() {
  t = T[me.lang] || (me.lang === "fr" ? T.fr : T.en);
  document.documentElement.lang = me.lang;
  const g = me.grandpaName;
  const av = $("avatar");
  av.innerHTML = "";
  if (me.photoUrl) { const i = new Image(); i.src = me.photoUrl; i.className = "avatar"; av.replaceWith(i); i.id = "avatar"; }
  else av.textContent = (me.name || "?").slice(0, 1).toUpperCase();
  $("myName").textContent = me.name; $("myRel").textContent = me.relation || ""; $("seenBy").textContent = t.seen(g);
  $("callBtn").textContent = t.call(g);
  $("lookBtn").textContent = t.look(g); $("lookBtn").hidden = !me.lookIn;
  $("hProfile").textContent = t.profile; $("lName").textContent = t.name; $("lRel").textContent = t.rel(g);
  $("nameIn").value = me.name; $("relIn").value = me.relation || "";
  $("saveProfile").textContent = t.save; $("photoBtn").textContent = t.photo; $("tgPhotoBtn").textContent = t.tgPhoto;
  $("hRem").textContent = t.rem(g); $("remText").placeholder = t.remText; $("remAdd").textContent = t.add;
  const ul = $("remList"); ul.innerHTML = "";
  if (!me.reminders.length) { const li = document.createElement("li"); li.textContent = t.none; ul.appendChild(li); }
  for (const r of me.reminders) {
    const li = document.createElement("li");
    const s = document.createElement("span");
    s.textContent = r.time.replace(":", "h") + " · " + r.text + " (" + (r.days === "daily" ? t.daily : r.days.startsWith("once:") ? r.days.slice(10, 15).split("-").reverse().join("/") : r.days) + ")";
    const b = document.createElement("button"); b.className = "danger"; b.textContent = t.del;
    b.onclick = async () => { await api("/api/tg/reminders/" + encodeURIComponent(r.id), { method: "DELETE" }); load(); };
    li.append(s, b); ul.appendChild(li);
  }
  $("hLang").textContent = t.lang;
  const sel = $("langSel"); sel.innerHTML = "";
  for (const [k, v] of Object.entries(me.langs)) { const o = document.createElement("option"); o.value = k; o.textContent = v; if (k === me.lang) o.selected = true; sel.appendChild(o); }
  $("hBug").textContent = t.bug;
  const bk = $("bugKind"); bk.options[0].textContent = t.bugOpt; bk.options[1].textContent = t.featOpt;
  $("bugIn").placeholder = bk.value === "feature" ? t.featPh : t.bugPh;
  $("bugBtn").textContent = t.send; $("lSupport").textContent = t.support;
  $("supportIn").checked = !!me.support;
  $("inviteOpen").textContent = t.invite; $("lInvName").textContent = t.invName; $("lInvRel").textContent = t.invRel(g);
  $("invSend").textContent = t.invSend; $("invOther").textContent = t.invOther; $("invQr").textContent = t.invQr;
}
async function loadFamily() {
  const d = await api("/api/tg/family").catch(() => null);
  if (!d) return;
  $("hFamily").textContent = t.family(d.grandpaName);
  const box = $("famList"); box.innerHTML = "";
  const colors = ["#e07a2f", "#5b8def", "#3fa37a", "#b45bcf", "#d9534f", "#2a9fb0"];
  d.family.forEach((c, i) => {
    const div = document.createElement("div"); div.className = "p" + (c.me ? " self" : "");
    let pic;
    if (c.photoUrl) { pic = new Image(); pic.loading = "lazy"; pic.src = c.photoUrl; pic.alt = c.name; }
    else { pic = document.createElement("div"); pic.textContent = (c.name || "?").slice(0, 1).toUpperCase(); pic.style.background = colors[i % colors.length]; }
    pic.className = "pic";
    const b = document.createElement("b"); b.textContent = c.name + (c.me ? " " + t.you : "");
    const sm = document.createElement("small"); sm.textContent = c.relation || "";
    div.append(pic, b, sm); box.appendChild(div);
  });
}
async function loadPhotos() {
  const d = await api("/api/tg/photos").catch(() => null);
  if (!d) return;
  $("hPhotos").textContent = t.photos; $("albumAdd").textContent = t.addAlbum;
  const ul = $("albumList"); ul.innerHTML = "";
  for (const a of d.albums) {
    const li = document.createElement("li"); li.className = "album";
    const link = document.createElement("a"); link.href = a.url; link.textContent = "🖼 " + a.title;
    link.onclick = (e) => { e.preventDefault(); tg ? tg.openLink(a.url) : open(a.url); };
    const b = document.createElement("button"); b.className = "danger"; b.textContent = t.remove;
    b.onclick = async () => { if (!confirm(t.remove + " « " + a.title + " » ?")) return; await api("/api/tg/albums", { method: "DELETE", body: JSON.stringify({ url: a.url }) }); loadPhotos(); };
    li.append(link, b); ul.appendChild(li);
  }
  const g = $("photoGrid"); g.innerHTML = "";
  if (d.photos.length) { const p = document.createElement("p"); p.className = "msg"; p.style.gridColumn = "1/-1"; p.textContent = t.yourPhotos; g.appendChild(p); }
  for (const p of d.photos) {
    const div = document.createElement("div"); div.className = "ph";
    const img = new Image(); img.loading = "lazy"; img.src = p.url; img.alt = p.text || "";
    const who = document.createElement("span"); who.className = "who"; who.textContent = p.sender || "";
    div.append(img, who);
    if (p.mine) {
      const x = document.createElement("button"); x.className = "x"; x.textContent = "✕"; x.setAttribute("aria-label", t.remove);
      x.onclick = async () => { if (!confirm(t.delPhoto)) return; await api("/api/tg/photos/" + encodeURIComponent(p.id), { method: "DELETE" }); loadPhotos(); };
      div.appendChild(x);
    }
    g.appendChild(div);
  }
}
$("albumAdd").onclick = async () => {
  const url = $("albumIn").value.trim(); if (!url) return;
  try { await api("/api/tg/albums", { method: "POST", body: JSON.stringify({ url }) }); $("albumIn").value = ""; say("photoMsg", t.albumOk); loadPhotos(); }
  catch (e) { say("photoMsg", e.message); }
};
async function load() {
  try { me = await api("/api/tg/me"); render(); $("app").hidden = false; loadFamily(); loadPhotos(); }
  catch (e) { $("err").hidden = false; $("err").textContent = e.message; }
}
$("callBtn").onclick = async () => {
  $("callBtn").textContent = t.calling;
  try { const d = await api("/api/tg/call", { method: "POST", body: "{}" }); location.href = d.url + (d.url.includes("?") ? "&" : "?") + "from=tg"; }
  catch (e) { if (e.status !== 403 && e.status !== 503) reportClientError("call", e); alert(e.message); setTimeout(render, 500); }
};
$("lookBtn").onclick = async () => {
  const go = () => api("/api/tg/look", { method: "POST", body: "{}" }).then((d) => { say("lookMsg", ""); location.href = d.url + (d.url.includes("?") ? "&" : "?") + "from=tg"; }).catch((e) => { if (e.status !== 403 && e.status !== 503) reportClientError("look", e); say("lookMsg", e.message); });
  const ask = t.lookConfirm(me.grandpaName);
  say("lookMsg", t.lookOpening);
  if (tg && tg.showConfirm) tg.showConfirm(ask, (ok) => (ok ? go() : say("lookMsg", "")));
  else if (confirm(ask)) go(); else say("lookMsg", "");
};
$("saveProfile").onclick = async () => {
  try { await api("/api/tg/profile", { method: "POST", body: JSON.stringify({ name: $("nameIn").value, relation: $("relIn").value }) }); say("profileMsg", t.saved); load(); }
  catch (e) { say("profileMsg", e.message); }
};
$("photoBtn").onclick = () => $("photoIn").click();
$("photoIn").onchange = async () => {
  const f = $("photoIn").files[0]; if (!f) return;
  try { await api("/api/tg/photo", { method: "POST", body: f, headers: { "content-type": f.type || "image/jpeg" } }); say("profileMsg", t.photoOk); load(); }
  catch (e) { say("profileMsg", e.message); }
};
$("tgPhotoBtn").onclick = async () => {
  const d = await api("/api/tg/photo", { method: "POST", body: "{}" }).catch((e) => ({ error: e.message }));
  say("profileMsg", d.ok ? t.photoOk : d.error || t.noTgPhoto); if (d.ok) load();
};
$("remAdd").onclick = async () => {
  const text = $("remText").value.trim(); if (!text) return;
  try { await api("/api/tg/reminders", { method: "POST", body: JSON.stringify({ time: $("remTime").value, text, days: "daily" }) }); $("remText").value = ""; load(); }
  catch (e) { say("remMsg", e.message); }
};
$("langSel").onchange = async () => { await api("/api/tg/lang", { method: "POST", body: JSON.stringify({ lang: $("langSel").value }) }); load(); };
$("bugKind").onchange = () => { $("bugIn").placeholder = $("bugKind").value === "feature" ? t.featPh : t.bugPh; };
$("bugBtn").onclick = async () => {
  const text = $("bugIn").value.trim(); if (!text) return;
  const kind = $("bugKind").value === "feature" ? "feature" : "bug";
  try { await api("/api/tg/bug", { method: "POST", body: JSON.stringify({ kind, text }) }); $("bugIn").value = ""; say("bugMsg", kind === "feature" ? t.sentFeat : t.sent); }
  catch (e) { say("bugMsg", e.message); }
};
// ---- invite someone: a personal link (name/relation pre-filled when they join), sent on Telegram, by another app or as a QR code ----
let invite = null, invKey = "";
async function getInvite() {
  const key = $("invName").value.trim() + "|" + $("invRel").value.trim();
  if (!invite || key !== invKey) {
    invite = await api("/api/tg/invite", { method: "POST", body: JSON.stringify({ name: $("invName").value, relation: $("invRel").value }) });
    invKey = key;
  }
  return invite;
}
$("inviteOpen").onclick = () => { $("invitePanel").hidden = false; $("inviteOpen").hidden = true; $("invName").focus(); };
$("invSend").onclick = async () => {
  try { const d = await getInvite(); say("invMsg", t.invNote); if (tg && tg.openTelegramLink) tg.openTelegramLink(d.shareUrl); else open(d.shareUrl); }
  catch (e) { say("invMsg", e.message); }
};
$("invOther").onclick = async () => {
  try {
    const d = await getInvite();
    if (navigator.share) { try { await navigator.share({ text: d.text + "\\n" + d.url }); say("invMsg", t.invNote); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    await navigator.clipboard.writeText(d.text + "\\n" + d.url).then(() => say("invMsg", t.invCopied), () => say("invMsg", d.url));
  } catch (e) { say("invMsg", e.message); }
};
$("invQr").onclick = async () => {
  try {
    const d = await getInvite();
    const box = $("qr"); box.innerHTML = ""; box.hidden = false;
    if (typeof window.qrcode === "function") { const q = window.qrcode(0, "M"); q.addData(d.url); q.make(); const i = new Image(); i.src = q.createDataURL(8, 0); i.alt = "QR"; box.appendChild(i); }
    say("invMsg", t.invQrHint + " " + t.invNote);
  } catch (e) { say("invMsg", e.message); }
};
$("supportIn").onchange = async () => { await api("/api/tg/support", { method: "POST", body: JSON.stringify({ on: $("supportIn").checked }) }); };
load();
</script></body></html>`;
