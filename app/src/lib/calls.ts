// Telegram video calls through the bridge (WebSocket signalling + WebRTC media to aiortc),
// plus the legacy "web" channel (hub room URL in an iframe).
import { needMedia } from "./hardware";
import type { BridgeIn, Contact } from "../types";
import { bridge } from "./bridge";
import { hub } from "./api";
import { logger } from "./logger";
import { PortalNative, safeNative } from "./native";
import { playChime, startRingtone, stopRingtone } from "./sounds";
import { getState, patchCall, setState, type CallInfo, type EndReason } from "./store";

const DEFAULT_ICE: RTCIceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];

let pc: RTCPeerConnection | null = null;
let localStream: MediaStream | null = null;
let remoteStream: MediaStream | null = null;
let pendingIce: RTCIceCandidateInit[] = [];
let startTimer: number | null = null;
let endTimer: number | null = null;
let ringTimeout: number | null = null;
let restoreBrightness: number | null = null;
let restoreVolume: number | null = null;
const mediaListeners = new Set<() => void>();

/** Overridable for mock mode (canvas streams when no camera). */
export const media = {
  getUserMedia: async (video: boolean): Promise<MediaStream> => {
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) throw new Error("getUserMedia unavailable");
    const audio: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (!video) return md.getUserMedia({ audio, video: false });
    try {
      return await md.getUserMedia({ audio, video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: "user" } });
    } catch (e: any) {
      logger.warn("gUM 720p failed, retrying", e && e.name);
      try {
        return await md.getUserMedia({ audio, video: true });
      } catch {
        return md.getUserMedia({ audio, video: false }); // camera broken: still talk
      }
    }
  },
};

export function getLocalStream() {
  return localStream;
}
export function getRemoteStream() {
  return remoteStream;
}
export function onMediaChange(l: () => void) {
  mediaListeners.add(l);
  return () => {
    mediaListeners.delete(l);
  };
}
const mediaChanged = () => mediaListeners.forEach((l) => l());

function clearTimers() {
  if (startTimer != null) clearTimeout(startTimer);
  if (endTimer != null) clearTimeout(endTimer);
  startTimer = endTimer = null;
}

let bridgeIce: RTCIceServer[] | null = null;

/** settings.iceServers (hub) > hello.iceServers (bridge) > public STUN. */
function iceServers(): RTCIceServer[] {
  const s = getState().settings.iceServers;
  if (s && s.length) return s;
  return bridgeIce && bridgeIce.length ? bridgeIce : DEFAULT_ICE;
}

function newCall(contact: Contact, direction: "in" | "out", video: boolean, callId: string | null): CallInfo {
  return {
    phase: direction === "out" ? "outgoing" : "connecting",
    callId,
    contact,
    direction,
    video,
    micMuted: false,
    camOff: false,
    remoteVideo: true,
    startedAt: null,
    endReason: null,
    endedAt: null,
    roomUrl: null,
    hasRemoteStream: false,
  };
}

async function enterCallMode() {
  await safeNative(() => PortalNative.pauseVoice(), undefined); // the WebView needs the mic
  await safeNative(() => PortalNative.stopSpeaking(), undefined);
  setState({ assistant: null, dockVisible: false });
}

async function leaveCallMode() {
  await safeNative(() => PortalNative.resumeVoice(), undefined);
}

// ---------- outgoing ----------

export async function startCall(contact: Contact, opts: { video?: boolean; callId?: string; roomUrl?: string } = {}) {
  const s = getState();
  if (s.call && s.call.phase !== "ended") return;
  clearTimers();
  const video = opts.video !== false;
  needMedia(video ? "both" : "mic", "call"); // privacy switch off → arrow to the switch (the call still starts)
  setState({ call: newCall(contact, "out", video, null), incoming: null, missedCall: null });
  await enterCallMode();

  // No Telegram bridge configured → the web call (the bot sends the family a link) is the only way.
  if (contact.channel === "web" || !getState().settings.bridgeUrl) {
    try {
      const r = opts.roomUrl && opts.callId ? { callId: opts.callId, roomUrl: opts.roomUrl } : await hub.startWebCall(contact.id);
      patchCall({ callId: r.callId, roomUrl: r.roomUrl, phase: "active", startedAt: Date.now() });
    } catch (e) {
      logger.error("web call failed", e);
      endCall("failed");
    }
    return;
  }

  if (!bridge.isOpen) {
    endCall("unavailable");
    return;
  }
  bridge.send({ type: "start_call", contactId: contact.id, video });
  // The bridge must answer with call_state carrying the new callId.
  startTimer = window.setTimeout(() => {
    const c = getState().call;
    if (c && !c.callId) endCall("failed");
  }, 20000);
}

/** Hang up (or cancel while ringing). */
export function hangUp() {
  const c = getState().call;
  if (!c) return;
  if (c.phase === "ended") {
    dismissCall();
    return;
  }
  if (c.roomUrl && c.callId) void hub.webCallStatus(c.callId, "ended").catch(() => {});
  else if (c.callId) bridge.send({ type: "hangup", callId: c.callId });
  endCall(c.phase === "active" ? "ended" : "cancelled");
}

export function toggleMic() {
  const c = getState().call;
  if (!c) return;
  const muted = !c.micMuted;
  localStream?.getAudioTracks().forEach((t) => (t.enabled = !muted));
  patchCall({ micMuted: muted });
}

export function toggleCamera() {
  const c = getState().call;
  if (!c) return;
  const off = !c.camOff;
  localStream?.getVideoTracks().forEach((t) => (t.enabled = !off));
  if (c.callId && !c.roomUrl) bridge.send({ type: "set_video", callId: c.callId, enabled: !off });
  patchCall({ camOff: off });
}

/** Final state shown on screen; media torn down immediately. */
export function endCall(reason: EndReason) {
  clearTimers();
  teardownMedia();
  const c = getState().call;
  if (!c) return;
  const wasActive = c.phase === "active";
  if (reason === "cancelled" || (reason === "ended" && !wasActive && c.direction === "in")) {
    setState({ call: null });
    void leaveCallMode();
    return;
  }
  patchCall({ phase: "ended", endReason: reason, endedAt: Date.now() });
  void leaveCallMode();
  // Plain "call ended" goes home quickly; problems stay longer so he can press "Call again".
  endTimer = window.setTimeout(() => dismissCall(), reason === "ended" ? 8000 : 30000);
}

export function dismissCall() {
  clearTimers();
  teardownMedia();
  setState({ call: null });
}

export function callAgain() {
  const c = getState().call;
  if (!c) return;
  const contact = c.contact;
  const video = c.video;
  dismissCall();
  void startCall(contact, { video });
}

// ---------- incoming ----------

export async function ringIncoming(info: { callId: string; contact: Contact; video: boolean; source: "bridge" | "web"; roomUrl?: string }) {
  const s = getState();
  if (s.call && s.call.phase !== "ended") {
    // Already in a call: one call at a time.
    if (info.source === "bridge") bridge.send({ type: "decline", callId: info.callId });
    return;
  }
  if (s.call) dismissCall();
  setState({ incoming: { ...info, at: Date.now() }, assistant: null, nightWokenUntil: Date.now() + 120000 });
  await safeNative(() => PortalNative.stopSpeaking(), undefined);
  await safeNative(() => PortalNative.wakeScreen({ seconds: 90 }), undefined);
  const info2 = await safeNative(() => PortalNative.getDeviceInfo(), null);
  restoreBrightness = info2 ? info2.brightness : null;
  restoreVolume = info2 ? info2.volume : null;
  await safeNative(() => PortalNative.setBrightness({ level: 100 }), { system: false });
  if (info2 && info2.volume < 85) await safeNative(() => PortalNative.setVolume({ level: 85 }), { level: 85 });
  startRingtone();
  if (ringTimeout != null) clearTimeout(ringTimeout);
  ringTimeout = window.setTimeout(() => {
    // Safety net if the bridge never sends "ended": treat as missed after 60 s.
    const inc = getState().incoming;
    if (inc && inc.callId === info.callId) stopIncoming(true);
  }, 60000);
}

function stopIncoming(missed: boolean) {
  const inc = getState().incoming;
  stopRingtone();
  if (ringTimeout != null) clearTimeout(ringTimeout);
  ringTimeout = null;
  if (restoreVolume != null) void safeNative(() => PortalNative.setVolume({ level: restoreVolume! }), { level: 0 });
  if (restoreBrightness != null && restoreBrightness >= 0) void safeNative(() => PortalNative.setBrightness({ level: restoreBrightness! }), { system: false });
  else void safeNative(() => PortalNative.setBrightness({ level: -1 }), { system: false });
  restoreVolume = restoreBrightness = null;
  if (missed && inc && inc.source === "web") void hub.webCallStatus(inc.callId, "missed").catch(() => {});
  setState({ incoming: null, missedCall: missed && inc ? { contact: inc.contact, at: Date.now() } : getState().missedCall });
}

export async function answerIncoming() {
  const inc = getState().incoming;
  if (!inc) return;
  stopIncoming(false);
  needMedia(inc.video ? "both" : "mic", "call");
  setState({ call: { ...newCall(inc.contact, "in", inc.video, inc.callId), phase: "connecting" } });
  await enterCallMode();
  if (inc.source === "web") {
    patchCall({ roomUrl: inc.roomUrl || null, phase: "active", startedAt: Date.now() });
    void hub.webCallStatus(inc.callId, "answered").catch(() => {});
    return;
  }
  if (!bridge.send({ type: "answer", callId: inc.callId })) {
    endCall("failed");
    return;
  }
  await createPeerAndOffer(inc.callId, inc.video);
}

export function declineIncoming() {
  const inc = getState().incoming;
  if (!inc) return;
  if (inc.source === "web") void hub.webCallStatus(inc.callId, "declined").catch(() => {});
  else bridge.send({ type: "decline", callId: inc.callId });
  stopIncoming(false);
}

// ---------- WebRTC ----------

async function createPeerAndOffer(callId: string, video: boolean) {
  try {
    localStream = await media.getUserMedia(video);
  } catch (e) {
    logger.error("getUserMedia failed", e);
    bridge.send({ type: "hangup", callId });
    endCall("failed");
    return;
  }
  mediaChanged();
  const cfg: any = { iceServers: iceServers(), sdpSemantics: "unified-plan", bundlePolicy: "max-bundle" };
  let peer: RTCPeerConnection;
  try {
    peer = new RTCPeerConnection(cfg);
  } catch {
    peer = new RTCPeerConnection({ iceServers: iceServers() });
  }
  pc = peer;
  pendingIce = [];
  remoteStream = null;
  localStream.getTracks().forEach((tr) => peer.addTrack(tr, localStream!));
  const hasVideo = localStream.getVideoTracks().length > 0;
  if (!hasVideo && typeof (peer as any).addTransceiver === "function") {
    try {
      peer.addTransceiver("video", { direction: "recvonly" });
    } catch {
      /* old engine */
    }
  }
  peer.ontrack = (ev) => {
    if (pc !== peer) return;
    remoteStream = ev.streams && ev.streams[0] ? ev.streams[0] : remoteStream || new MediaStream();
    if (!ev.streams || !ev.streams[0]) remoteStream.addTrack(ev.track);
    patchCall({ hasRemoteStream: true });
    mediaChanged();
  };
  peer.onicecandidate = (ev) => {
    if (ev.candidate) bridge.send({ type: "rtc_ice", callId, candidate: ev.candidate.toJSON ? ev.candidate.toJSON() : (ev.candidate as any) });
  };
  peer.oniceconnectionstatechange = () => {
    const st = peer.iceConnectionState;
    logger.info("ice", st);
    if (st === "failed" && pc === peer) {
      bridge.send({ type: "hangup", callId });
      endCall("failed");
    } else if (st === "disconnected" && pc === peer) {
      // The other side vanished (hung up without a message, network drop): give it 10 s to come back.
      window.setTimeout(() => {
        if (pc === peer && (peer.iceConnectionState === "disconnected" || peer.iceConnectionState === "failed")) {
          bridge.send({ type: "hangup", callId });
          endCall("ended");
        }
      }, 10000);
    } else if (st === "closed" && pc === peer) {
      endCall("ended");
    }
  };
  try {
    const offer = await peer.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true } as any);
    await peer.setLocalDescription(offer);
    bridge.send({ type: "rtc_offer", callId, sdp: peer.localDescription ? peer.localDescription.sdp : offer.sdp || "" });
  } catch (e) {
    logger.error("createOffer failed", e);
    bridge.send({ type: "hangup", callId });
    endCall("failed");
  }
}

function teardownMedia() {
  if (pc) {
    try {
      pc.ontrack = pc.onicecandidate = pc.oniceconnectionstatechange = null;
      pc.close();
    } catch {
      /* ignore */
    }
  }
  pc = null;
  localStream?.getTracks().forEach((t) => t.stop());
  localStream = null;
  remoteStream = null;
  pendingIce = [];
  mediaChanged();
}

// ---------- bridge events ----------

function contactFor(id: string, name?: string): Contact {
  const c = getState().contacts.find((x) => x.id === id);
  return c || { id, name: name || "?", channel: "telegram", photoUrl: null };
}

export function handleBridgeMessage(m: BridgeIn) {
  const s = getState();
  const c = s.call;
  switch (m.type) {
    case "hello":
      if (m.iceServers && m.iceServers.length) bridgeIce = m.iceServers;
      break;
    case "incoming_call":
      void ringIncoming({ callId: m.callId, contact: contactFor(m.contactId, m.name), video: m.video !== false, source: "bridge" });
      break;
    case "call_state": {
      const inc = s.incoming;
      if (inc && inc.callId === m.callId && ["ended", "declined", "busy", "no_answer", "failed"].includes(m.state)) {
        stopIncoming(true); // caller gave up before he answered
        return;
      }
      if (!c || c.phase === "ended") return;
      if (!c.callId && c.direction === "out") {
        // First reply to our start_call: adopt the callId and start media.
        if (startTimer != null) clearTimeout(startTimer);
        startTimer = null;
        patchCall({ callId: m.callId });
        if (!["ended", "declined", "busy", "no_answer", "failed"].includes(m.state)) void createPeerAndOffer(m.callId, c.video);
      } else if (c.callId !== m.callId) return;
      switch (m.state) {
        case "ringing":
          patchCall({ phase: "ringing" });
          break;
        case "connecting":
          patchCall({ phase: "connecting" });
          break;
        case "active":
          patchCall({ phase: "active", startedAt: getState().call?.startedAt || Date.now() });
          break;
        case "ended":
          endCall("ended");
          break;
        case "declined":
        case "busy":
        case "no_answer":
        case "failed":
          endCall(m.state);
          break;
      }
      break;
    }
    case "rtc_answer":
      if (pc && c && c.callId === m.callId) {
        pc.setRemoteDescription({ type: "answer", sdp: m.sdp })
          .then(() => {
            const q = pendingIce;
            pendingIce = [];
            q.forEach((cand) => pc && pc.addIceCandidate(cand).catch((e) => logger.warn("addIce", e)));
          })
          .catch((e) => {
            logger.error("setRemoteDescription", e);
          });
      }
      break;
    case "rtc_ice":
      if (pc && c && c.callId === m.callId && m.candidate) {
        if (!pc.remoteDescription) pendingIce.push(m.candidate);
        else pc.addIceCandidate(m.candidate).catch((e) => logger.warn("addIce", e));
      }
      break;
    case "remote_video":
      if (c && c.callId === m.callId) patchCall({ remoteVideo: m.enabled });
      break;
  }
}

/** Legacy web-room incoming call delivered as a hub event. */
export function handleLegacyIncoming(ev: { callId?: string; from?: string; roomUrl?: string }) {
  if (!ev.callId || !ev.roomUrl) return;
  const s = getState();
  const contact = s.contacts.find((c) => c.name === ev.from || c.id === ev.from) || { id: ev.from || "web", name: ev.from || "?", channel: "web" as const };
  void ringIncoming({ callId: ev.callId, contact, video: true, source: "web", roomUrl: ev.roomUrl });
}

/**
 * Family opened the camera from Telegram ("voir la caméra"): join the web room without him answering — but never
 * silently: the screen wakes, a chime plays and the call screen says who is looking, with a big Stop button.
 */
export async function startLookIn(ev: { callId?: string; from?: string; roomUrl?: string }) {
  if (!ev.callId || !ev.roomUrl) return;
  const s = getState();
  if (s.incoming || (s.call && s.call.phase !== "ended")) {
    void hub.webCallStatus(ev.callId, "declined").catch(() => {});
    return;
  }
  if (s.call) dismissCall();
  const contact = s.contacts.find((c) => c.name === ev.from) || { id: ev.from || "web", name: ev.from || "?", channel: "web" as const, photoUrl: null };
  logger.info("look-in from", ev.from);
  setState({ nightWokenUntil: Date.now() + 10 * 60000, reminderAlert: null });
  await safeNative(() => PortalNative.wakeScreen({ seconds: 90 }), undefined);
  void playChime();
  setState({ call: { ...newCall(contact, "in", true, ev.callId), lookIn: true, phase: "connecting" } });
  await enterCallMode();
  patchCall({ roomUrl: ev.roomUrl, phase: "active", startedAt: Date.now() });
}

/** Mock mode only: show canned streams without a real peer connection. */
export function __setMockStreams(l: MediaStream | null, r: MediaStream | null) {
  localStream = l;
  remoteStream = r;
  mediaChanged();
}

// Web-room calls run in an iframe (hub /call/:room page): it posts "portal-call-ended" when the other
// person hangs up or the connection is lost, so the call screen closes by itself (after 8 s).
if (typeof window !== "undefined") {
  window.addEventListener("message", (ev) => {
    const d = ev.data as { type?: string; message?: string } | null;
    if (!d) return;
    if (d.type === "portal-call-error") {
      logger.error("call iframe error", String(d.message || ""));
      return;
    }
    if (d.type !== "portal-call-ended") return;
    const c = getState().call;
    if (c && c.roomUrl && c.phase !== "ended") {
      if (c.callId) void hub.webCallStatus(c.callId, "ended").catch(() => {});
      endCall("ended");
    }
  });
}
