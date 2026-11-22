/** 1:1 WebRTC call page — used by the Portal WebView and by family phones. */
export const callPage = (room: string) => `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Video call</title>
<style>
  :root { color-scheme: dark; }
  html,body { margin:0; height:100%; background:#000; color:#fff; font-family: system-ui, sans-serif; overflow:hidden; }
  #remote { position:fixed; inset:0; width:100%; height:100%; object-fit:cover; background:#111; }
  #local { position:fixed; right:16px; bottom:110px; width:24vw; max-width:260px; aspect-ratio:3/4; object-fit:cover;
           border-radius:16px; border:3px solid #fff3; transform:scaleX(-1); background:#222; }
  #status { position:fixed; top:40%; left:0; right:0; text-align:center; font-size:clamp(24px,5vw,56px); text-shadow:0 2px 8px #000; }
  #bar { position:fixed; left:12px; right:12px; bottom:calc(16px + env(safe-area-inset-bottom)); display:flex; gap:10px;
         justify-content:center; flex-wrap:wrap; }
  button { border:0; border-radius:999px; font-size:clamp(15px,4vw,22px); padding:12px 20px; color:#fff; background:#ffffff26; }
  #hang { background:#d92d20; font-weight:700; padding:12px 28px; }
  @media (max-width: 600px) { #local { width:30vw; bottom:96px; } }
  #sound { display:none; position:fixed; top:calc(16px + env(safe-area-inset-top)); left:50%; transform:translateX(-50%);
           background:#f29b4b; color:#111; font-weight:700; font-size:clamp(17px,4.5vw,24px); padding:14px 26px; z-index:5; }
  body.grandpa #bar { display:none; } /* Portal shows its own native hang-up button */
</style></head>
<body>
<video id="remote" autoplay playsinline poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></video>
<video id="local" autoplay playsinline muted poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></video>
<audio id="remoteAudio" autoplay playsinline></audio>
<button id="sound" type="button">🔊 Touchez pour le son</button>
<div id="status">Connexion…</div>
<div id="bar"><button id="mute">Micro</button><button id="cam">Caméra</button><button id="hang">Raccrocher</button></div>
<script>
const params = new URLSearchParams(location.search);
const role = params.get("role") || "family";
if (role === "grandpa") document.body.classList.add("grandpa");
const statusEl = document.getElementById("status");
const say = (t) => { statusEl.textContent = t; statusEl.style.display = t ? "block" : "none"; };
let pc, ws, localStream, ended = false, offerer = false, pendingIce = [];
const forceRelay = params.get("relay") === "1"; // debug: TURN only

// Signalling: whoever is already in the room makes the offer when the other one joins ("peer-joined");
// the one who joins only answers. ICE candidates that arrive before the remote description are queued.
async function makeOffer(restart) {
  offerer = true;
  const offer = await pc.createOffer(restart ? { iceRestart: true } : undefined);
  await pc.setLocalDescription(offer);
  send({ type: "offer", sdp: pc.localDescription });
}
async function flushIce() {
  const q = pendingIce; pendingIce = [];
  for (const c of q) { try { await pc.addIceCandidate(c); } catch (e) { console.warn("ice", e); } }
}

async function start() {
  const ice = await fetch("/api/ice").then(r => r.json()).catch(() => ({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] }));
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (e) { say("Caméra ou micro bloqués : " + e.message); return; }
  const localEl = document.getElementById("local");
  localEl.srcObject = localStream;
  localEl.play().catch(() => {}); // muted: always allowed, shows your own camera right away

  pc = new RTCPeerConnection({ iceServers: ice.iceServers, iceTransportPolicy: forceRelay ? "relay" : "all" });
  localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
  pc.ontrack = (e) => {
    const stream = e.streams[0];
    // Video plays muted (browsers always allow that, so it starts with no tap); sound goes through <audio>.
    const v = document.getElementById("remote");
    if (v.srcObject !== stream) { v.srcObject = stream; v.muted = true; v.play().catch(() => {}); }
    const a = document.getElementById("remoteAudio");
    if (a.srcObject !== stream) { a.srcObject = stream; playSound(); }
    say("");
  };
  pc.onicecandidate = (e) => e.candidate && send({ type: "ice", candidate: e.candidate });
  pc.onconnectionstatechange = () => {
    window.__state = pc.connectionState;
    if (pc.connectionState === "connected") say("");
    if (pc.connectionState === "failed") { say("Connexion perdue, nouvelle tentative…"); if (offerer) makeOffer(true); }
  };

  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(proto + "://" + location.host + "/call/${room}/ws");
  ws.onmessage = async (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === "welcome") say(m.peers ? "Connexion…" : "Appel en cours… en attente de l'autre personne");
    else if (m.type === "peer-joined") { say("Connexion…"); await makeOffer(false); }
    else if (m.type === "peer-left" || m.type === "bye") { say("Appel terminé"); finish(false); }
    else if (m.type === "offer") {
      if (pc.signalingState !== "stable") await pc.setLocalDescription({ type: "rollback" }).catch(() => {});
      offerer = false;
      await pc.setRemoteDescription(m.sdp);
      await flushIce();
      await pc.setLocalDescription(await pc.createAnswer());
      send({ type: "answer", sdp: pc.localDescription });
    } else if (m.type === "answer") {
      if (pc.signalingState === "have-local-offer") { await pc.setRemoteDescription(m.sdp); await flushIce(); }
    } else if (m.type === "ice") {
      if (pc.remoteDescription) { try { await pc.addIceCandidate(m.candidate); } catch {} }
      else pendingIce.push(m.candidate);
    }
  };
  ws.onclose = () => { if (!ended) { say("Connexion perdue…"); setTimeout(() => { if (!ended) { say("Appel terminé"); finish(false); } }, 10000); } };
}
// Phones may refuse sound until a tap: then show one big button, and any tap anywhere enables it.
function playSound() {
  const a = document.getElementById("remoteAudio"), btn = document.getElementById("sound");
  a.play().then(() => { btn.style.display = "none"; }).catch(() => { btn.style.display = "block"; });
}
document.getElementById("sound").onclick = playSound;
document.addEventListener("click", () => { if (document.getElementById("remoteAudio").paused) playSound(); }, true);

function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function finish(notify) {
  if (ended) return; ended = true;
  if (notify) send({ type: "bye" });
  try { localStream && localStream.getTracks().forEach(t => t.stop()); pc && pc.close(); ws && ws.close(); } catch {}
  if (window.PortalBridge) window.PortalBridge.onCallEnded();
  // The Portal app shows this page in an iframe: tell it the call is over so its call screen closes.
  try { window.parent !== window && window.parent.postMessage({ type: "portal-call-ended" }, "*"); } catch {}
}
window.hangUp = () => { say("Appel terminé"); finish(true); };
document.getElementById("hang").onclick = window.hangUp;
document.getElementById("mute").onclick = (e) => {
  const t = localStream.getAudioTracks()[0]; t.enabled = !t.enabled; e.target.textContent = t.enabled ? "Micro" : "Micro coupé";
};
document.getElementById("cam").onclick = (e) => {
  const t = localStream.getVideoTracks()[0]; t.enabled = !t.enabled; e.target.textContent = t.enabled ? "Caméra" : "Caméra coupée";
};
start();
</script></body></html>`;
