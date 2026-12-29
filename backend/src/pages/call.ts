/**
 * Video call page (1:1 or small group, up to 6) — used by the Portal WebView and by family phones.
 * Mesh: one RTCPeerConnection per other person. Whoever is already in the room makes the offer to a newcomer.
 * Remote videos are shown whole (object-fit: contain) on a blurred copy, so a phone's portrait picture is not
 * cropped into a close-up on the Portal's landscape screen.
 *
 * Includes expired/ended call screen (expiredCallPage), Telegram in-app Mini App integration, lazy media for
 * look-in mode, front/back camera flip, local & remote zoom/pan/rotation, and WebRTC glare/restart handling.
 */

const escHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export interface ExpiredCallOpts {
  reason: "not_found" | "ended" | "declined" | "missed" | "expired";
  grandpaName: string;
  isLookIn: boolean;
  botUsername: string | null;
  fromTg: boolean;
  isGrandpa: boolean;
}

export const expiredCallPage = (opts: ExpiredCallOpts) => {
  const g = escHtml(opts.grandpaName);
  const title =
    opts.reason === "ended"
      ? "Cet appel est terminé"
      : opts.reason === "declined"
        ? "Appel refusé"
        : opts.reason === "not_found"
          ? "Appel introuvable"
          : "Cet appel a expiré";
  const sub = opts.isLookIn
    ? `Ce lien ne permet plus d'ouvrir la caméra du Portal de ${g}.`
    : `Ce lien n'est plus actif et ne fait plus sonner le Portal de ${g}. Lancez un nouvel appel pour le joindre.`;
  const tgUrl = opts.botUsername ? `https://t.me/${encodeURIComponent(opts.botUsername)}` : null;

  return `<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${title}</title>
${opts.isGrandpa ? "" : '<script src="https://telegram.org/js/telegram-web-app.js"></script>'}
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html,body { margin:0; height:100%; background:#111; color:#fff; font-family: system-ui, -apple-system, sans-serif; }
  main { min-height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:28px 24px; text-align:center; gap:14px; }
  .icon { font-size:52px; line-height:1; opacity:.9; }
  h1 { margin:0; font-size:clamp(24px,6vw,34px); font-weight:700; }
  p { margin:0; max-width:380px; font-size:clamp(16px,4.2vw,19px); line-height:1.45; color:#c8c8cc; }
  .actions { display:flex; flex-direction:column; gap:10px; width:100%; max-width:320px; margin-top:12px; }
  button, a.btn { display:block; width:100%; border:0; border-radius:999px; font:inherit; font-size:17px; font-weight:600; padding:14px 20px; color:#fff; background:#ffffff22; text-decoration:none; cursor:pointer; }
  .primary { background:#2481cc; }
  .msg { min-height:1.3em; font-size:14px; color:#f2a65a; }
  [hidden] { display:none !important; }
</style></head>
<body><main>
  <div class="icon">${opts.isLookIn ? "📷" : "📵"}</div>
  <h1>${title}</h1>
  <p>${sub}</p>
  <div class="msg" id="msg"></div>
  <div class="actions" id="actions">
    ${
      opts.isGrandpa
        ? ""
        : `<button type="button" class="primary" id="again" hidden>${opts.isLookIn ? "👁 Ouvrir la caméra maintenant" : `📞 Rappeler ${g}`}</button>
           <a class="btn secondary" id="openTg" href="/tg" hidden>Ouvrir Portal</a>
           <button type="button" id="closeBtn" hidden>Fermer</button>
           ${tgUrl ? `<a class="btn primary" id="tgBot" href="${escHtml(tgUrl)}">Lancer un nouvel appel sur Telegram</a>` : ""}`
    }
  </div>
</main>
<script>
const isGrandpa = ${JSON.stringify(opts.isGrandpa)};
const isLookIn = ${JSON.stringify(opts.isLookIn)};
const fromTg = ${JSON.stringify(opts.fromTg)};
if (isGrandpa) {
  setTimeout(() => { try { window.parent !== window && window.parent.postMessage({ type: "portal-call-ended" }, "*"); } catch {} }, 1500);
} else {
  const tg = window.Telegram && Telegram.WebApp;
  if (tg) { try { tg.ready(); tg.expand(); } catch {} }
  const initData = tg ? tg.initData : "";
  const again = document.getElementById("again");
  const openTg = document.getElementById("openTg");
  const closeBtn = document.getElementById("closeBtn");
  const tgBot = document.getElementById("tgBot");
  const msg = document.getElementById("msg");
  if (initData) {
    if (tgBot) tgBot.hidden = true;
    if (again) {
      again.hidden = false;
      again.onclick = async () => {
        again.disabled = true;
        msg.textContent = isLookIn ? "Ouverture de la caméra…" : "Appel en cours…";
        try {
          const r = await fetch(isLookIn ? "/api/tg/look" : "/api/tg/call", {
            method: "POST",
            headers: { "content-type": "application/json", "x-tg-init-data": initData },
            body: "{}",
          });
          const d = await r.json().catch(() => ({}));
          if (!r.ok || !d.url) throw new Error(d.error || "Erreur " + r.status);
          location.href = d.url + (d.url.includes("?") ? "&" : "?") + "from=tg";
        } catch (e) {
          msg.textContent = e.message || "Impossible de relancer l'appel.";
          again.disabled = false;
        }
      };
    }
    if (openTg) openTg.hidden = false;
    if (closeBtn) { closeBtn.hidden = false; closeBtn.onclick = () => { try { tg.close(); } catch { window.close(); } }; }
  } else if (fromTg && openTg) {
    openTg.hidden = false;
  }
}
</script></body></html>`;
};

export interface CallPageOpts {
  grandpaName?: string;
  botUsername?: string | null;
  isGrandpa?: boolean;
}

export const callPage = (room: string, opts: CallPageOpts = {}) => {
  const isGrandpa = !!opts.isGrandpa;
  const grandpaName = opts.grandpaName || "le Portal";
  const botUsername = opts.botUsername || null;

  return `<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Appel vidéo</title>
${isGrandpa ? "" : '<script src="https://telegram.org/js/telegram-web-app.js"></script>'}
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html,body { margin:0; height:100%; background:#000; color:#fff; font-family: system-ui, -apple-system, sans-serif; overflow:hidden; }
  #grid { position:fixed; inset:0; display:grid; gap:4px; background:#000; grid-template-columns:1fr; grid-auto-rows:1fr; touch-action:none; }
  #grid.n2 { grid-template-columns:1fr 1fr; }
  #grid.n3, #grid.n4 { grid-template-columns:1fr 1fr; }
  #grid.n5, #grid.n6 { grid-template-columns:1fr 1fr 1fr; }
  @media (orientation: portrait) {
    #grid.n2 { grid-template-columns:1fr; }
    #grid.n5, #grid.n6 { grid-template-columns:1fr 1fr; }
  }
  .tile { position:relative; overflow:hidden; background:#111; min-height:0; }
  .tile video { position:absolute; inset:0; width:100%; height:100%; }
  .tile .bg { object-fit:cover; filter:blur(28px) brightness(.55); transform:scale(1.15); }
  .tile .fg { object-fit:contain; transform-origin:center center; transition:transform .12s ease-out; }
  .tile .name { position:absolute; left:10px; top:calc(8px + env(safe-area-inset-top)); font-size:clamp(14px,2.4vw,22px); background:#0008; padding:4px 10px; border-radius:10px; z-index:2; }
  #localWrap { position:fixed; right:14px; bottom:calc(96px + env(safe-area-inset-bottom)); width:24vw; max-width:220px; min-width:96px; aspect-ratio:3/4; z-index:3; display:none; }
  #local { width:100%; height:100%; object-fit:cover; border-radius:16px; border:2.5px solid #fff4; transform:scaleX(-1); background:#222; display:block; }
  #local.back { transform:none; }
  #lz { display:none; position:absolute; left:6px; top:6px; border:0; border-radius:999px; background:#000a; color:#fff; font-size:13px; font-weight:700; padding:4px 9px; z-index:4; }
  #status { position:fixed; top:34%; left:0; right:0; padding:0 24px; text-align:center; font-size:clamp(22px,5vw,48px); text-shadow:0 2px 8px #000; z-index:4; white-space:pre-line; pointer-events:none; }
  #viewbar { display:none; position:fixed; top:calc(12px + env(safe-area-inset-top)); right:12px; gap:4px; align-items:center; background:#0009; backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); padding:5px 7px; border-radius:999px; z-index:5; }
  #viewbar button { background:#ffffff22; padding:6px 11px; font-size:16px; font-weight:700; min-width:36px; border-radius:999px; }
  #viewbar #zLbl { font-size:14px; min-width:44px; background:transparent; }
  #bar { position:fixed; left:10px; right:10px; bottom:calc(14px + env(safe-area-inset-bottom)); display:flex; gap:8px; justify-content:center; flex-wrap:wrap; z-index:5; }
  button, a.btn { border:0; border-radius:999px; font:inherit; font-size:clamp(14px,3.6vw,18px); padding:11px 16px; color:#fff; background:#ffffff2b; backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); cursor:pointer; text-decoration:none; }
  button:active { background:#ffffff44; }
  #hang { background:#d92d20; font-weight:700; padding:11px 22px; }
  #flip { padding:11px 14px; }
  #sound { display:none; position:fixed; top:calc(62px + env(safe-area-inset-top)); left:50%; transform:translateX(-50%); background:#f29b4b; color:#111; font-weight:700; font-size:clamp(16px,4.2vw,22px); padding:12px 22px; z-index:6; }
  #extBtn { display:none; margin:16px auto 0; background:#2481cc; font-weight:600; }
  #endBox { display:none; position:fixed; inset:0; background:#000d; z-index:10; flex-direction:column; align-items:center; justify-content:center; gap:12px; padding:28px 24px; text-align:center; }
  #endBox h2 { margin:0 0 4px; font-size:clamp(24px,6vw,34px); }
  #endBox p { margin:0 0 8px; color:#c8c8cc; font-size:16px; max-width:340px; line-height:1.4; }
  #endBox button, #endBox a.btn { width:100%; max-width:300px; padding:14px 20px; font-size:17px; font-weight:600; }
  #endBox .primary { background:#2481cc; }
  @media (max-width: 600px) { #localWrap { width:26vw; bottom:calc(88px + env(safe-area-inset-bottom)); right:10px; } }
  body.grandpa #bar, body.grandpa #viewbar, body.grandpa #endBox { display:none !important; }
  body.grandpa #localWrap { bottom:16px; right:16px; }
</style></head>
<body>
<div id="grid"></div>
<div id="localWrap">
  <video id="local" autoplay playsinline muted poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></video>
  <button id="lz" type="button">1×</button>
</div>
<div id="viewbar">
  <button id="zOut" type="button" aria-label="Dézoomer">−</button>
  <button id="zLbl" type="button" aria-label="Réinitialiser le zoom">1×</button>
  <button id="zIn" type="button" aria-label="Zoomer">+</button>
  <button id="rotBtn" type="button" aria-label="Pivoter">↻</button>
</div>
<button id="sound" type="button">🔊 Touchez pour le son</button>
<div id="status">Connexion…</div>
<div id="bar">
  <button id="mute" type="button">Micro</button>
  <button id="cam" type="button">Caméra</button>
  <button id="flip" type="button" title="Changer de caméra">🔄</button>
  <button id="hang" type="button">Raccrocher</button>
</div>
<div id="endBox">
  <h2 id="endTitle">Appel terminé</h2>
  <p id="endSub"></p>
  <button id="endAgain" type="button" class="primary" hidden></button>
  <a id="endTg" class="btn" href="/tg" hidden>Ouvrir Portal</a>
  <a id="endBot" class="btn primary" hidden>Lancer un nouvel appel sur Telegram</a>
  <button id="endClose" type="button" hidden>Fermer</button>
</div>
<script>
const ROOM = ${JSON.stringify(room)};
const GRANDPA_NAME = ${JSON.stringify(grandpaName)};
const BOT_USER = ${JSON.stringify(botUsername)};
const params = new URLSearchParams(location.search);
const role = params.get("role") || "family";
const isGrandpa = role === "grandpa";
const myName = params.get("name") || "";
const callee = params.get("callee") || "";
const look = params.get("look") === "1";
const fromTg = params.get("from") === "tg";
const homeParam = params.get("h") || "";
const forceRelay = params.get("relay") === "1";
if (isGrandpa) document.body.classList.add("grandpa");

const tg = !isGrandpa && window.Telegram && Telegram.WebApp ? Telegram.WebApp : null;
if (tg) {
  try { tg.ready(); tg.expand(); tg.enableClosingConfirmation && tg.enableClosingConfirmation(); } catch {}
}

const statusEl = document.getElementById("status");
const grid = document.getElementById("grid");
const localWrap = document.getElementById("localWrap");
const localEl = document.getElementById("local");
const lzBtn = document.getElementById("lz");
const viewbar = document.getElementById("viewbar");
const zLbl = document.getElementById("zLbl");
const muteBtn = document.getElementById("mute");
const camBtn = document.getElementById("cam");
const flipBtn = document.getElementById("flip");
const hangBtn = document.getElementById("hang");

const say = (t) => { statusEl.textContent = t; statusEl.style.display = t ? "block" : "none"; };

let ws, localStream = new MediaStream(), ice, myId = "", ended = false, everConnected = false, gotWelcome = false;
let facing = "user", currentDeviceId = "", flipping = false, localZoom = 1, localZoomCaps = null;
let remoteZoom = 1, remoteHwZoom = 1, remotePanX = 0, remotePanY = 0, remoteRot = 0;
let noAnswerTimer = null, lastZoomSent = 0, lastPinchDist = 0, dragX = 0, dragY = 0, dragging = false, lastTap = 0;
const ZOOM_STEPS = [1, 1.5, 2, 3, 4];
const peers = new Map(); // id -> { pc, name, pendingIce, tile, audio, stream, offerer, polite, makingOffer, audioTx, videoTx, restarted }
const reportedErrs = new Set();

function reportErr(kind, message) {
  const msg = String(message || "").slice(0, 800);
  if (!msg) return;
  const key = kind + "|" + msg;
  if (reportedErrs.has(key)) return;
  reportedErrs.add(key);
  fetch("/api/call-error" + (homeParam ? "?h=" + encodeURIComponent(homeParam) : ""), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ room: ROOM, role, kind, message: msg, ua: navigator.userAgent }),
  }).catch(() => {});
  if (isGrandpa) {
    try { window.parent !== window && window.parent.postMessage({ type: "portal-call-error", message: kind + ": " + msg }, "*"); } catch {}
  }
}
window.addEventListener("error", (e) => reportErr("onerror", (e.message || "error") + " " + (e.lineno || "")));
window.addEventListener("unhandledrejection", (e) => reportErr("unhandledrejection", e.reason && e.reason.message ? e.reason.message : e.reason));

function hasMedia() {
  return !!(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function");
}

function showEndBox(title, sub) {
  if (isGrandpa) return;
  const box = document.getElementById("endBox");
  document.getElementById("endTitle").textContent = title || "Appel terminé";
  document.getElementById("endSub").textContent = sub || "";
  const again = document.getElementById("endAgain");
  const openTg = document.getElementById("endTg");
  const endBot = document.getElementById("endBot");
  const endClose = document.getElementById("endClose");
  const initData = tg ? tg.initData : "";
  if (initData) {
    again.hidden = false;
    again.textContent = look ? "👁 Ouvrir la caméra à nouveau" : "📞 Rappeler " + GRANDPA_NAME;
    again.onclick = async () => {
      again.disabled = true;
      document.getElementById("endSub").textContent = look ? "Ouverture de la caméra…" : "Appel en cours…";
      try {
        const r = await fetch(look ? "/api/tg/look" : "/api/tg/call", {
          method: "POST",
          headers: { "content-type": "application/json", "x-tg-init-data": initData },
          body: "{}",
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.url) throw new Error(d.error || "Erreur " + r.status);
        location.href = d.url + (d.url.includes("?") ? "&" : "?") + "from=tg";
      } catch (e) {
        document.getElementById("endSub").textContent = e.message || "Impossible de relancer l'appel.";
        again.disabled = false;
      }
    };
    openTg.hidden = false;
    endClose.hidden = false;
    endClose.onclick = () => { try { tg.close(); } catch { window.close(); } };
  } else {
    if (BOT_USER) {
      endBot.hidden = false;
      endBot.href = "https://t.me/" + encodeURIComponent(BOT_USER);
    }
    if (fromTg) openTg.hidden = false;
  }
  box.style.display = "flex";
}

function showExternalFallback() {
  if (isGrandpa || !tg || !tg.openLink) return;
  if (document.getElementById("extBtn")) return;
  const b = document.createElement("button");
  b.id = "extBtn";
  b.type = "button";
  b.style.display = "inline-block";
  b.style.position = "fixed";
  b.style.left = "50%";
  b.style.top = "58%";
  b.style.transform = "translateX(-50%)";
  b.style.zIndex = "7";
  b.textContent = "Ouvrir dans le navigateur";
  b.onclick = () => tg.openLink(location.href);
  document.body.appendChild(b);
}

function applyLocalPreview() {
  const vt = localStream.getVideoTracks()[0];
  const show = !!vt && vt.enabled;
  localWrap.style.display = show ? "block" : "none";
  flipBtn.style.display = show && !isGrandpa ? "" : "none";
  localEl.classList.toggle("back", facing !== "user");
  if (localEl.srcObject !== localStream) localEl.srcObject = localStream;
  if (show) localEl.play().catch(() => {});
}

function syncLocalZoom() {
  if (isGrandpa) { lzBtn.style.display = "none"; return; }
  const vt = localStream.getVideoTracks()[0];
  const caps = vt && vt.getCapabilities ? vt.getCapabilities() : null;
  if (vt && vt.enabled && caps && caps.zoom && caps.zoom.max > caps.zoom.min) {
    localZoomCaps = caps.zoom;
    localZoom = Math.max(caps.zoom.min, Math.min(caps.zoom.max, localZoom));
    lzBtn.textContent = (localZoom % 1 === 0 ? localZoom : localZoom.toFixed(1)) + "×";
    lzBtn.style.display = "block";
  } else {
    localZoomCaps = null;
    lzBtn.style.display = "none";
  }
}

lzBtn.onclick = (e) => {
  e.stopPropagation();
  const vt = localStream.getVideoTracks()[0];
  if (!vt || !localZoomCaps) return;
  const targets = [1, 2, 3].map((v) => Math.max(localZoomCaps.min, Math.min(localZoomCaps.max, v)));
  let next = targets.find((v) => v > localZoom + 0.05);
  if (next == null) next = localZoomCaps.min;
  localZoom = next;
  vt.applyConstraints({ advanced: [{ zoom: next }] }).catch(() => {});
  lzBtn.textContent = (next % 1 === 0 ? next : next.toFixed(1)) + "×";
};

function updateButtons() {
  const at = localStream.getAudioTracks()[0];
  const vt = localStream.getVideoTracks()[0];
  const aOn = !!at && at.enabled;
  const vOn = !!vt && vt.enabled;
  muteBtn.textContent = look ? (aOn ? "🎤 On vous entend" : "🎤 Parler") : aOn ? "Micro" : "Micro coupé";
  camBtn.textContent = look ? (vOn ? "Cacher ma cam" : "📹 Ma cam") : vOn ? "Caméra" : "Caméra coupée";
  hangBtn.textContent = look ? "Fermer" : "Raccrocher";
  applyLocalPreview();
  syncLocalZoom();
}

function layout() {
  const n = peers.size;
  grid.className = n ? "n" + Math.min(n, 6) : "";
  if (!isGrandpa) viewbar.style.display = n > 0 ? "flex" : "none";
  // More people = smaller pictures: lower each upload so the Portal and phones keep up.
  const maxBitrate = n <= 1 ? 1500000 : n === 2 ? 900000 : 600000;
  const scale = n <= 1 ? 1 : n === 2 ? 1.5 : 2;
  for (const p of peers.values()) {
    for (const s of p.pc.getSenders()) {
      if (!s.track || s.track.kind !== "video") continue;
      const prm = s.getParameters();
      if (!prm || !prm.encodings || !prm.encodings.length) continue; // avoid INVALID_STATE before negotiation
      prm.encodings[0].maxBitrate = maxBitrate;
      prm.encodings[0].scaleResolutionDownBy = scale;
      s.setParameters(prm).catch(() => {});
    }
  }
  window.__peers = n;
  applyView();
}

function applyView() {
  const cssScale = Math.max(1, remoteZoom / Math.max(1, remoteHwZoom));
  if (cssScale <= 1.01) { remotePanX = 0; remotePanY = 0; }
  const maxX = (grid.clientWidth * (cssScale - 1)) / 2;
  const maxY = (grid.clientHeight * (cssScale - 1)) / 2;
  remotePanX = Math.max(-maxX, Math.min(maxX, remotePanX));
  remotePanY = Math.max(-maxY, Math.min(maxY, remotePanY));
  for (const v of document.querySelectorAll(".tile .fg")) {
    let rotFit = 1;
    if (remoteRot % 180 !== 0 && v.videoWidth && v.videoHeight) {
      const box = v.parentElement.getBoundingClientRect();
      if (box.width && box.height) {
        const s0 = Math.min(box.width / v.videoWidth, box.height / v.videoHeight);
        const s90 = Math.min(box.width / v.videoHeight, box.height / v.videoWidth);
        if (s0 > 0) rotFit = s90 / s0;
      }
    }
    v.style.transform =
      "translate(" + remotePanX.toFixed(1) + "px," + remotePanY.toFixed(1) + "px) " +
      "scale(" + (cssScale * rotFit).toFixed(3) + ") " +
      "rotate(" + remoteRot + "deg)";
  }
  zLbl.textContent = (remoteZoom % 1 === 0 ? remoteZoom : remoteZoom.toFixed(1)) + "×";
}

function sendRemoteZoom(force) {
  const now = Date.now();
  if (!force && now - lastZoomSent < 200) return;
  lastZoomSent = now;
  for (const id of peers.keys()) send({ type: "cam-zoom", to: id, zoom: remoteZoom });
}

function setRemoteZoom(z, sendNow) {
  remoteZoom = Math.max(1, Math.min(4, Math.round(z * 100) / 100));
  if (remoteZoom <= 1.01) { remoteZoom = 1; remotePanX = 0; remotePanY = 0; }
  applyView();
  sendRemoteZoom(!!sendNow);
}

document.getElementById("zIn").onclick = () => {
  const next = ZOOM_STEPS.find((s) => s > remoteZoom + 0.05) || 4;
  setRemoteZoom(next, true);
};
document.getElementById("zOut").onclick = () => {
  const prev = [...ZOOM_STEPS].reverse().find((s) => s < remoteZoom - 0.05) || 1;
  setRemoteZoom(prev, true);
};
zLbl.onclick = () => setRemoteZoom(1, true);
document.getElementById("rotBtn").onclick = () => { remoteRot = (remoteRot + 90) % 360; applyView(); };

if (!isGrandpa) {
  grid.addEventListener("touchstart", (e) => {
    if (!peers.size) return;
    if (e.touches.length === 2) {
      dragging = false;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      lastPinchDist = Math.hypot(dx, dy);
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTap < 280) {
        setRemoteZoom(remoteZoom > 1.1 ? 1 : 2, true);
        lastTap = 0;
        return;
      }
      lastTap = now;
      if (remoteZoom > 1.01) {
        dragging = true;
        dragX = e.touches[0].clientX;
        dragY = e.touches[0].clientY;
      }
    }
  }, { passive: true });
  grid.addEventListener("touchmove", (e) => {
    if (e.touches.length === 2 && lastPinchDist > 0) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (dist > 0) {
        setRemoteZoom(remoteZoom * (dist / lastPinchDist), false);
        lastPinchDist = dist;
      }
    } else if (e.touches.length === 1 && dragging) {
      e.preventDefault();
      const x = e.touches[0].clientX, y = e.touches[0].clientY;
      remotePanX += x - dragX;
      remotePanY += y - dragY;
      dragX = x; dragY = y;
      applyView();
    }
  }, { passive: false });
  grid.addEventListener("touchend", () => { lastPinchDist = 0; dragging = false; }, { passive: true });
}

function tileFor(p) {
  if (p.tile) return p.tile;
  const t = document.createElement("div");
  t.className = "tile";
  t.innerHTML = '<video class="bg" autoplay playsinline muted></video><video class="fg" autoplay playsinline muted></video><span class="name"></span>';
  const nm = t.querySelector(".name");
  nm.textContent = p.name || "";
  if (!p.name) nm.style.display = "none";
  const fg = t.querySelector(".fg");
  fg.addEventListener("loadedmetadata", applyView);
  grid.appendChild(t);
  p.tile = t;
  return t;
}

function findTx(p, kind) {
  return p.pc.getTransceivers().find((tx) => (tx.sender.track && tx.sender.track.kind === kind) || (tx.receiver.track && tx.receiver.track.kind === kind));
}

function addPeer(id, name) {
  if (peers.has(id)) {
    const existing = peers.get(id);
    if (name && !existing.name) {
      existing.name = name;
      if (existing.tile) {
        const nm = existing.tile.querySelector(".name");
        nm.textContent = name;
        nm.style.display = "";
      }
    }
    return existing;
  }
  const pc = new RTCPeerConnection({ iceServers: ice.iceServers, iceTransportPolicy: forceRelay ? "relay" : "all" });
  const p = { pc, name, pendingIce: [], tile: null, audio: null, stream: null, offerer: false, polite: myId ? myId < id : true, makingOffer: false, audioTx: null, videoTx: null, restarted: false };
  peers.set(id, p);
  localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
  // Watching without our own camera/mic (look mode, or permissions refused): still receive the Portal's picture and sound.
  for (const kind of ["audio", "video"]) {
    if (!localStream.getTracks().some((t) => t.kind === kind)) pc.addTransceiver(kind, { direction: "recvonly" });
  }
  p.audioTx = findTx(p, "audio") || null;
  p.videoTx = findTx(p, "video") || null;
  pc.ontrack = (e) => {
    if (!p.stream) p.stream = (e.streams && e.streams[0]) || new MediaStream();
    if (!e.streams || !e.streams[0]) {
      if (!p.stream.getTracks().some((tr) => tr.id === e.track.id)) p.stream.addTrack(e.track);
    } else if (p.stream !== e.streams[0]) {
      p.stream = e.streams[0];
    }
    const t = tileFor(p);
    // Video plays muted (always allowed, starts with no tap); sound goes through its own <audio>.
    for (const v of t.querySelectorAll("video")) if (v.srcObject !== p.stream) { v.srcObject = p.stream; v.play().catch(() => {}); }
    if (!p.audio) { p.audio = new Audio(); p.audio.autoplay = true; p.audio.setAttribute("playsinline", ""); document.body.appendChild(p.audio); }
    if (p.audio.srcObject !== p.stream) { p.audio.srcObject = p.stream; playSound(); }
    say("");
    layout();
  };
  pc.onicecandidate = (e) => e.candidate && send({ type: "ice", to: id, candidate: e.candidate });
  pc.onconnectionstatechange = () => {
    window.__state = pc.connectionState;
    if (pc.connectionState === "connected") {
      everConnected = true;
      p.restarted = false;
      if (noAnswerTimer) { clearTimeout(noAnswerTimer); noAnswerTimer = null; }
      say("");
      layout();
    }
    if (pc.connectionState === "failed") {
      if (p.restarted) {
        reportErr("webrtc_failed", "connectionState=failed after restart");
      } else {
        p.restarted = true;
        if (p.offerer) makeOffer(id, true);
        else send({ type: "restart", to: id });
      }
    }
  };
  layout();
  return p;
}

function removePeer(id) {
  const p = peers.get(id);
  if (!p) return;
  peers.delete(id);
  try { p.pc.close(); } catch {}
  if (p.tile) p.tile.remove();
  if (p.audio) { p.audio.srcObject = null; p.audio.remove(); }
  layout();
  if (!peers.size && everConnected) { say("Appel terminé"); finish(false, "Appel terminé"); }
}

async function makeOffer(id, restart) {
  const p = peers.get(id);
  if (!p) return;
  try {
    p.makingOffer = true;
    p.offerer = true;
    const offer = await p.pc.createOffer(restart ? { iceRestart: true } : undefined);
    if (p.pc.signalingState !== "stable" && !restart) return;
    await p.pc.setLocalDescription(offer);
    send({ type: "offer", to: id, sdp: p.pc.localDescription, name: myName });
  } catch (e) {
    console.warn("offer", e);
  } finally {
    p.makingOffer = false;
  }
}

async function flushIce(p) {
  const q = p.pendingIce; p.pendingIce = [];
  for (const c of q) { try { await p.pc.addIceCandidate(c); } catch (e) { console.warn("ice", e); } }
}

async function acquireVideo(targetFacing) {
  const tries = [
    { video: { facingMode: { exact: targetFacing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
    { video: { facingMode: targetFacing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
    { video: true, audio: false },
  ];
  let lastErr = null;
  for (const c of tries) {
    try { return await navigator.mediaDevices.getUserMedia(c); } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("camera unavailable");
}

async function getInitialMedia() {
  if (!hasMedia()) throw new Error("Caméra/micro non disponibles dans cette fenêtre.");
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: facing },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch {
    try {
      return await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    } catch {
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    }
  }
}

async function attachTrackToPeers(kind, track) {
  for (const [id, p] of peers.entries()) {
    const tx = (kind === "video" ? p.videoTx : p.audioTx) || findTx(p, kind);
    if (tx) {
      if (kind === "video") p.videoTx = tx;
      else p.audioTx = tx;
      await tx.sender.replaceTrack(track).catch(() => {});
      if (tx.direction !== "sendrecv") {
        try { tx.direction = "sendrecv"; } catch {}
      }
    } else {
      p.pc.addTrack(track, localStream);
    }
    await makeOffer(id, false);
  }
}

async function flipCamera() {
  if (isGrandpa || flipping || !hasMedia()) return;
  const oldTrack = localStream.getVideoTracks()[0];
  if (!oldTrack) return;
  flipping = true;
  const prevFacing = facing;
  const prevDeviceId = currentDeviceId;
  const nextFacing = facing === "user" ? "environment" : "user";
  const wasEnabled = oldTrack.enabled;
  const replaceOnPeers = async (track) => {
    for (const p of peers.values()) {
      const tx = p.videoTx || findTx(p, "video");
      if (tx) await tx.sender.replaceTrack(track).catch(() => {});
    }
  };
  try {
    oldTrack.stop();
    localStream.removeTrack(oldTrack);
    let stream = null;
    for (const c of [
      { video: { facingMode: { exact: nextFacing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
      { video: { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
    ]) {
      try { stream = await navigator.mediaDevices.getUserMedia(c); break; } catch {}
    }
    if (!stream && navigator.mediaDevices.enumerateDevices) {
      const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
      if (cams.length > 1) {
        const idx = cams.findIndex((d) => d.deviceId === prevDeviceId);
        const nextCam = cams[(idx + 1) % cams.length];
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: nextCam.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } catch {}
      }
    }
    if (!stream) throw new Error("no other camera");
    const newTrack = stream.getVideoTracks()[0];
    newTrack.enabled = wasEnabled;
    localStream.addTrack(newTrack);
    facing = nextFacing;
    currentDeviceId = (newTrack.getSettings && newTrack.getSettings().deviceId) || currentDeviceId;
    localZoom = 1;
    await replaceOnPeers(newTrack);
    updateButtons();
  } catch {
    if (!localStream.getVideoTracks().length) {
      try {
        const back = await navigator.mediaDevices.getUserMedia({
          video: prevDeviceId ? { deviceId: { exact: prevDeviceId } } : { facingMode: prevFacing },
          audio: false,
        });
        const bt = back.getVideoTracks()[0];
        bt.enabled = wasEnabled;
        localStream.addTrack(bt);
        await replaceOnPeers(bt);
      } catch {}
    }
    updateButtons();
  } finally {
    flipping = false;
  }
}

async function start() {
  ice = await fetch("/api/ice" + (homeParam ? "?h=" + encodeURIComponent(homeParam) : ""))
    .then((r) => r.json())
    .catch(() => ({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] }));

  if (!look) {
    try {
      localStream = await getInitialMedia();
      const vt = localStream.getVideoTracks()[0];
      if (vt && vt.getSettings) currentDeviceId = vt.getSettings().deviceId || "";
    } catch (e) {
      const m = e && e.message ? e.message : String(e);
      reportErr("media_blocked", m);
      say("Caméra ou micro bloqués : " + m);
      showExternalFallback();
      return;
    }
  }
  updateButtons();

  const proto = location.protocol === "https:" ? "wss" : "ws";
  const wsUrl = proto + "://" + location.host + "/call/" + ROOM + "/ws?name=" + encodeURIComponent(myName) + "&role=" + role + (homeParam ? "&h=" + encodeURIComponent(homeParam) : "");
  ws = new WebSocket(wsUrl);
  ws.onmessage = async (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === "welcome") {
      gotWelcome = true;
      myId = m.id || "";
      say(
        m.peers.length
          ? "Connexion…"
          : look
            ? "On ouvre la caméra du Portal…\\n(jusqu'à 30 secondes)"
            : callee
              ? "On appelle " + callee + "…\\nUn message est arrivé sur son téléphone."
              : "Appel en cours… en attente des autres",
      );
      if (isGrandpa && !m.peers.length) {
        if (callee) {
          noAnswerTimer = setTimeout(() => {
            if (ended || peers.size) return;
            say(callee + " ne répond pas pour l'instant.");
            fetch("/call/" + ROOM + "/missed" + (homeParam ? "?h=" + encodeURIComponent(homeParam) : ""), { method: "POST" }).catch(() => {});
            setTimeout(() => finish(true), 5000);
          }, 60000);
        } else {
          noAnswerTimer = setTimeout(() => {
            if (ended || peers.size) return;
            finish(false);
          }, 60000);
        }
      } else if (!isGrandpa && !m.peers.length) {
        const waitMs = look ? 75000 : 95000;
        noAnswerTimer = setTimeout(() => {
          if (ended || everConnected || peers.size) return;
          const msg = look
            ? "Le Portal n'a pas ouvert la caméra.\\nIl est peut-être hors ligne ou en cours de mise à jour."
            : GRANDPA_NAME + " ne répond pas pour l'instant.";
          if (look) reportErr("look_in_timeout", "Portal did not open camera within 75s");
          say(msg);
          finish(false, look ? "Caméra indisponible" : "Pas de réponse", msg.replace(/\\n/g, " "));
        }, waitMs);
      }
      // We are the newcomer: the people already here will send us their offers.
      for (const x of m.peers) addPeer(x.id, x.name);
    } else if (m.type === "peer-joined") {
      addPeer(m.id, m.name);
      await makeOffer(m.id, false);
    } else if (m.type === "peer-left" || m.type === "bye") {
      removePeer(m.type === "bye" ? m.from : m.id);
    } else if (m.type === "restart") {
      await makeOffer(m.from, true);
    } else if (m.type === "cam-zoom") {
      if (!isGrandpa) return;
      const vt = localStream && localStream.getVideoTracks()[0];
      const caps = vt && vt.getCapabilities ? vt.getCapabilities() : null;
      if (!vt || !caps || !caps.zoom) {
        send({ type: "cam-zoom-ack", to: m.from, applied: 1, supported: false });
        return;
      }
      const z = Math.max(caps.zoom.min || 1, Math.min(caps.zoom.max || 1, Number(m.zoom) || 1));
      vt.applyConstraints({ advanced: [{ zoom: z }] }).then(
        () => send({ type: "cam-zoom-ack", to: m.from, applied: z, supported: true }),
        () => send({ type: "cam-zoom-ack", to: m.from, applied: 1, supported: false }),
      );
    } else if (m.type === "cam-zoom-ack") {
      remoteHwZoom = m.supported && Number(m.applied) > 0 ? Number(m.applied) : 1;
      applyView();
    } else if (m.type === "offer") {
      const p = addPeer(m.from, m.name);
      const offerCollision = p.makingOffer || p.pc.signalingState !== "stable";
      if (offerCollision && !p.polite) return;
      if (offerCollision) await p.pc.setLocalDescription({ type: "rollback" }).catch(() => {});
      p.offerer = false;
      await p.pc.setRemoteDescription(m.sdp);
      await flushIce(p);
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      send({ type: "answer", to: m.from, sdp: p.pc.localDescription });
    } else if (m.type === "answer") {
      const p = peers.get(m.from);
      if (p && p.pc.signalingState === "have-local-offer") { await p.pc.setRemoteDescription(m.sdp); await flushIce(p); }
    } else if (m.type === "ice") {
      const p = peers.get(m.from);
      if (!p) return;
      if (p.pc.remoteDescription) { try { await p.pc.addIceCandidate(m.candidate); } catch {} }
      else p.pendingIce.push(m.candidate);
    }
  };
  ws.onclose = () => {
    if (ended) return;
    if (!gotWelcome) {
      say("Cet appel a expiré ou est terminé.");
      finish(false, "Cet appel a expiré", "Ce lien n'est plus actif. Lancez un nouvel appel.");
      return;
    }
    say("Connexion perdue…");
    setTimeout(() => { if (!ended) { say("Appel terminé"); finish(false, "Connexion perdue"); } }, 10000);
  };
}

// Phones may refuse sound until a tap: then show one big button, and any tap anywhere enables it.
function playSound() {
  const btn = document.getElementById("sound");
  const all = [...peers.values()].map((p) => p.audio).filter(Boolean);
  if (!all.length) return;
  Promise.all(all.map((a) => a.play())).then(() => { btn.style.display = "none"; }).catch(() => { btn.style.display = "block"; });
}
document.getElementById("sound").onclick = playSound;
document.addEventListener("click", () => { if ([...peers.values()].some((p) => p.audio && p.audio.paused)) playSound(); }, true);

function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function finish(notify, endTitle, endSub) {
  if (ended) return;
  ended = true;
  if (noAnswerTimer) { clearTimeout(noAnswerTimer); noAnswerTimer = null; }
  if (notify) send({ type: "bye" });
  try { tg && tg.disableClosingConfirmation && tg.disableClosingConfirmation(); } catch {}
  try { localStream && localStream.getTracks().forEach((t) => t.stop()); for (const p of peers.values()) p.pc.close(); ws && ws.close(); } catch {}
  if (window.PortalBridge) window.PortalBridge.onCallEnded();
  // The Portal app shows this page in an iframe: tell it the call is over so its call screen closes.
  try { window.parent !== window && window.parent.postMessage({ type: "portal-call-ended" }, "*"); } catch {}
  if (!isGrandpa) showEndBox(endTitle || "Appel terminé", endSub || "");
}
window.hangUp = () => { say("Appel terminé"); finish(true, "Appel terminé"); };
hangBtn.onclick = window.hangUp;
flipBtn.onclick = () => { void flipCamera(); };
localEl.onclick = () => { if (!isGrandpa) void flipCamera(); };
muteBtn.onclick = async () => {
  let t = localStream.getAudioTracks()[0];
  if (!t) {
    if (!hasMedia()) { say("Micro non disponible dans cette fenêtre."); showExternalFallback(); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      t = s.getAudioTracks()[0];
      localStream.addTrack(t);
      await attachTrackToPeers("audio", t);
    } catch (e) {
      say("Micro bloqué : " + (e && e.message ? e.message : e));
      showExternalFallback();
      return;
    }
  } else {
    t.enabled = !t.enabled;
  }
  updateButtons();
};
camBtn.onclick = async () => {
  let t = localStream.getVideoTracks()[0];
  if (!t) {
    if (!hasMedia()) { say("Caméra non disponible dans cette fenêtre."); showExternalFallback(); return; }
    try {
      const s = await acquireVideo(facing);
      t = s.getVideoTracks()[0];
      if (t.getSettings) currentDeviceId = t.getSettings().deviceId || "";
      localStream.addTrack(t);
      await attachTrackToPeers("video", t);
    } catch (e) {
      say("Caméra bloquée : " + (e && e.message ? e.message : e));
      showExternalFallback();
      return;
    }
  } else {
    t.enabled = !t.enabled;
  }
  updateButtons();
};
start();
</script></body></html>`;
};
