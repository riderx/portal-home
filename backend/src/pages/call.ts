/**
 * Video call page (1:1 or small group, up to 6) — used by the Portal WebView and by family phones.
 * Mesh: one RTCPeerConnection per other person. Whoever is already in the room makes the offer to a newcomer.
 * Remote videos are shown whole (object-fit: contain) on a blurred copy, so a phone's portrait picture is not
 * cropped into a close-up on the Portal's landscape screen.
 */
export const callPage = (room: string) => `<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Appel vidéo</title>
<style>
  :root { color-scheme: dark; }
  html,body { margin:0; height:100%; background:#000; color:#fff; font-family: system-ui, sans-serif; overflow:hidden; }
  #grid { position:fixed; inset:0; display:grid; gap:4px; background:#000; grid-template-columns:1fr; grid-auto-rows:1fr; }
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
  .tile .fg { object-fit:contain; }
  .tile .name { position:absolute; left:10px; top:8px; font-size:clamp(14px,2.4vw,22px); background:#0008; padding:4px 10px; border-radius:10px; }
  #local { position:fixed; right:16px; bottom:110px; width:22vw; max-width:240px; aspect-ratio:3/4; object-fit:cover;
           border-radius:16px; border:3px solid #fff3; transform:scaleX(-1); background:#222; z-index:3; }
  #status { position:fixed; top:34%; left:0; right:0; padding:0 24px; text-align:center; font-size:clamp(24px,5vw,56px); text-shadow:0 2px 8px #000; z-index:4; white-space:pre-line; }
  #bar { position:fixed; left:12px; right:12px; bottom:calc(16px + env(safe-area-inset-bottom)); display:flex; gap:10px;
         justify-content:center; flex-wrap:wrap; z-index:4; }
  button { border:0; border-radius:999px; font-size:clamp(15px,4vw,22px); padding:12px 20px; color:#fff; background:#ffffff26; }
  #hang { background:#d92d20; font-weight:700; padding:12px 28px; }
  @media (max-width: 600px) { #local { width:28vw; bottom:96px; } }
  #sound { display:none; position:fixed; top:calc(16px + env(safe-area-inset-top)); left:50%; transform:translateX(-50%);
           background:#f29b4b; color:#111; font-weight:700; font-size:clamp(17px,4.5vw,24px); padding:14px 26px; z-index:5; }
  body.grandpa #bar { display:none; } /* Portal shows its own native hang-up button */
  body.grandpa #local { bottom:16px; }
</style></head>
<body>
<div id="grid"></div>
<video id="local" autoplay playsinline muted poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></video>
<button id="sound" type="button">🔊 Touchez pour le son</button>
<div id="status">Connexion…</div>
<div id="bar"><button id="mute">Micro</button><button id="cam">Caméra</button><button id="hang">Raccrocher</button></div>
<script>
const params = new URLSearchParams(location.search);
const role = params.get("role") || "family";
const myName = params.get("name") || "";
const callee = params.get("callee") || "";
// "Voir la caméra" from Telegram: you watch the Portal; your mic and camera start off (turn the mic on to talk).
const look = params.get("look") === "1";
if (role === "grandpa") document.body.classList.add("grandpa");
const statusEl = document.getElementById("status");
const grid = document.getElementById("grid");
const say = (t) => { statusEl.textContent = t; statusEl.style.display = t ? "block" : "none"; };
const forceRelay = params.get("relay") === "1"; // debug: TURN only
let ws, localStream, ice, ended = false, everConnected = false;
const peers = new Map(); // id -> { pc, name, pendingIce, tile, audio, offerer }

function layout() {
  const n = peers.size;
  grid.className = n ? "n" + Math.min(n, 6) : "";
  // More people = smaller pictures: lower each upload so the Portal and phones keep up.
  const maxBitrate = n <= 1 ? 1500000 : n === 2 ? 900000 : 600000;
  const scale = n <= 1 ? 1 : n === 2 ? 1.5 : 2;
  for (const p of peers.values())
    for (const s of p.pc.getSenders()) {
      if (!s.track || s.track.kind !== "video") continue;
      const prm = s.getParameters();
      if (!prm.encodings || !prm.encodings.length) prm.encodings = [{}];
      prm.encodings[0].maxBitrate = maxBitrate;
      prm.encodings[0].scaleResolutionDownBy = scale;
      s.setParameters(prm).catch(() => {});
    }
  window.__peers = n;
}

function tileFor(p) {
  if (p.tile) return p.tile;
  const t = document.createElement("div");
  t.className = "tile";
  t.innerHTML = '<video class="bg" autoplay playsinline muted></video><video class="fg" autoplay playsinline muted></video><span class="name"></span>';
  t.querySelector(".name").textContent = p.name || "";
  if (!p.name) t.querySelector(".name").style.display = "none";
  grid.appendChild(t);
  p.tile = t;
  return t;
}

function addPeer(id, name) {
  if (peers.has(id)) return peers.get(id);
  const pc = new RTCPeerConnection({ iceServers: ice.iceServers, iceTransportPolicy: forceRelay ? "relay" : "all" });
  const p = { pc, name, pendingIce: [], tile: null, audio: null, offerer: false };
  peers.set(id, p);
  localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
  // Watching without our own camera/mic (look mode, or permissions refused): still receive the Portal's picture and sound.
  for (const kind of ["audio", "video"]) if (!localStream.getTracks().some((t) => t.kind === kind)) pc.addTransceiver(kind, { direction: "recvonly" });
  pc.ontrack = (e) => {
    const stream = e.streams[0];
    const t = tileFor(p);
    // Video plays muted (always allowed, starts with no tap); sound goes through its own <audio>.
    for (const v of t.querySelectorAll("video")) if (v.srcObject !== stream) { v.srcObject = stream; v.play().catch(() => {}); }
    if (!p.audio) { p.audio = new Audio(); p.audio.autoplay = true; p.audio.setAttribute("playsinline", ""); document.body.appendChild(p.audio); }
    if (p.audio.srcObject !== stream) { p.audio.srcObject = stream; playSound(); }
    say("");
    layout();
  };
  pc.onicecandidate = (e) => e.candidate && send({ type: "ice", to: id, candidate: e.candidate });
  pc.onconnectionstatechange = () => {
    window.__state = pc.connectionState;
    if (pc.connectionState === "connected") { everConnected = true; say(""); }
    if (pc.connectionState === "failed" && p.offerer) makeOffer(id, true);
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
  // Everyone else left: the call is over.
  if (!peers.size && everConnected) { say("Appel terminé"); finish(false); }
}

async function makeOffer(id, restart) {
  const p = peers.get(id);
  if (!p) return;
  p.offerer = true;
  const offer = await p.pc.createOffer(restart ? { iceRestart: true } : undefined);
  await p.pc.setLocalDescription(offer);
  send({ type: "offer", to: id, sdp: p.pc.localDescription, name: myName });
}
async function flushIce(p) {
  const q = p.pendingIce; p.pendingIce = [];
  for (const c of q) { try { await p.pc.addIceCandidate(c); } catch (e) { console.warn("ice", e); } }
}

async function start() {
  ice = await fetch("/api/ice").then((r) => r.json()).catch(() => ({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] }));
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (e) {
    if (!look) { say("Caméra ou micro bloqués : " + e.message); return; }
    // Look mode works without our camera: try the mic only (to talk), else watch only.
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => new MediaStream());
  }
  const localEl = document.getElementById("local");
  if (look) {
    localStream.getAudioTracks().forEach((t) => (t.enabled = false));
    // The Portal checks for requests every 30 s: no answer after 75 s → say so instead of waiting forever.
    setTimeout(() => { if (!ended && !peers.size) say("Le Portal n'a pas ouvert la caméra.\\nIl est peut-être hors ligne ou en cours de mise à jour. Réessayez dans 2 minutes."); }, 75000);
    localStream.getVideoTracks().forEach((t) => (t.enabled = false));
    document.getElementById("mute").textContent = "🎤 Lui parler";
    document.getElementById("cam").textContent = "Montrer ma caméra";
    document.getElementById("hang").textContent = "Fermer";
    localEl.style.display = "none";
  }
  localEl.srcObject = localStream;
  localEl.play().catch(() => {});

  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(proto + "://" + location.host + "/call/${room}/ws?name=" + encodeURIComponent(myName) + "&role=" + role);
  ws.onmessage = async (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === "welcome") {
      say(m.peers.length ? "Connexion…" : look ? "On ouvre la caméra du Portal…\\n(jusqu'à 30 secondes)" : callee ? "On appelle " + callee + "…\\nUn message est arrivé sur son téléphone." : "Appel en cours… en attente des autres");
      // Grandpa calling: nobody joins within 60 s → say so, tell them they missed it, close.
      if (role === "grandpa" && !m.peers.length)
        setTimeout(() => {
          if (ended || peers.size) return;
          say((callee || "La personne") + " ne répond pas pour l'instant.");
          fetch("/call/${room}/missed", { method: "POST" }).catch(() => {});
          setTimeout(() => finish(true), 5000);
        }, 60000);
      // We are the newcomer: the people already here will send us their offers.
      for (const x of m.peers) addPeer(x.id, x.name);
    } else if (m.type === "peer-joined") {
      addPeer(m.id, m.name);
      await makeOffer(m.id, false);
    } else if (m.type === "peer-left" || m.type === "bye") {
      removePeer(m.type === "bye" ? m.from : m.id);
    } else if (m.type === "offer") {
      const p = addPeer(m.from, m.name);
      if (m.name && !p.name) { p.name = m.name; }
      if (p.pc.signalingState !== "stable") await p.pc.setLocalDescription({ type: "rollback" }).catch(() => {});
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
  ws.onclose = () => { if (!ended) { say("Connexion perdue…"); setTimeout(() => { if (!ended) { say("Appel terminé"); finish(false); } }, 10000); } };
}
// Phones may refuse sound until a tap: then show one big button, and any tap anywhere enables it.
function playSound() {
  const btn = document.getElementById("sound");
  const all = [...peers.values()].map((p) => p.audio).filter(Boolean);
  Promise.all(all.map((a) => a.play())).then(() => { btn.style.display = "none"; }).catch(() => { btn.style.display = "block"; });
}
document.getElementById("sound").onclick = playSound;
document.addEventListener("click", () => { if ([...peers.values()].some((p) => p.audio && p.audio.paused)) playSound(); }, true);

function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function finish(notify) {
  if (ended) return; ended = true;
  if (notify) send({ type: "bye" });
  try { localStream && localStream.getTracks().forEach((t) => t.stop()); for (const p of peers.values()) p.pc.close(); ws && ws.close(); } catch {}
  if (window.PortalBridge) window.PortalBridge.onCallEnded();
  // The Portal app shows this page in an iframe: tell it the call is over so its call screen closes.
  try { window.parent !== window && window.parent.postMessage({ type: "portal-call-ended" }, "*"); } catch {}
}
window.hangUp = () => { say("Appel terminé"); finish(true); };
document.getElementById("hang").onclick = window.hangUp;
document.getElementById("mute").onclick = (e) => {
  const t = localStream.getAudioTracks()[0]; if (!t) return; t.enabled = !t.enabled;
  e.target.textContent = look ? (t.enabled ? "🎤 On vous entend" : "🎤 Lui parler") : t.enabled ? "Micro" : "Micro coupé";
};
document.getElementById("cam").onclick = (e) => {
  const t = localStream.getVideoTracks()[0]; if (!t) return; t.enabled = !t.enabled;
  e.target.textContent = look ? (t.enabled ? "Cacher ma caméra" : "Montrer ma caméra") : t.enabled ? "Caméra" : "Caméra coupée";
  if (look) document.getElementById("local").style.display = t.enabled ? "" : "none";
};
start();
</script></body></html>`;
