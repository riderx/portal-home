// ?mock=1 — fakes the hub, the bridge (with a real local WebRTC loopback peer), contacts, feed and
// the native plugin, so every screen can be exercised in a desktop browser.
// ?scene=<name> jumps straight to a state for screenshots; ?time=HH:MM fakes the clock.
// Keyboard (mock only): i = incoming call, w = wake word, r = reminder, n = night, m = message, h = home.
import type { HubApi } from "../lib/api";
import { setHub } from "../lib/api";
import { bridge, type SocketLike } from "../lib/bridge";
import { __setMockStreams, media, ringIncoming } from "../lib/calls";
import { setNativeImpl, type PortalNativePlugin, type VoiceStatus } from "../lib/native";
import { showReminder } from "../lib/reminders";
import { getState, go, setState, type CallInfo } from "../lib/store";
import { MODELS } from "../lib/voice";
import type { AssistantResponse, BridgeOut, Contact, DeviceState, FeedItem } from "../types";
import { autumnForest, gardenPortrait, lavender, mountainsLake, portrait, sunsetSea, villageHills } from "./art";

const q = new URLSearchParams(location.search);
const scene = q.get("scene") || "";
const lang = q.get("lang") === "en" ? "en" : "fr";
const HOUR = 3600000;
const DAY = 24 * HOUR;

// ---------- fake clock ----------
const fakeTime = q.get("time");
if (fakeTime && /^\d{1,2}:\d{2}$/.test(fakeTime)) {
  const [h, m] = fakeTime.split(":").map(Number);
  const realNow = Date.now.bind(Date);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  const offset = d.getTime() - realNow();
  Date.now = () => realNow() + offset;
}

const now = () => Date.now();

// ---------- data ----------
export const contacts: Contact[] = [
  { id: "tg_1", name: "Marie", relation: lang === "fr" ? "petite-fille" : "granddaughter", favorite: true, channel: "telegram", photoUrl: portrait({ bg: "#c9805a", skin: "#f1c9a5", hair: "#5a3420", shirt: "#3f6f8f", long: true }) },
  { id: "tg_2", name: "Pierre", relation: lang === "fr" ? "fils" : "son", favorite: true, channel: "telegram", photoUrl: portrait({ bg: "#6d8fa8", skin: "#e8b995", hair: "#3b2a1f", shirt: "#7a4a3a", beard: true }) },
  { id: "tg_3", name: "Sophie", relation: lang === "fr" ? "fille" : "daughter", favorite: true, channel: "telegram", photoUrl: portrait({ bg: "#8f9d6a", skin: "#d9a27e", hair: "#1f1712", shirt: "#b9553f", long: true, glasses: true }) },
  { id: "tg_4", name: "Lucas", relation: lang === "fr" ? "petit-fils" : "grandson", channel: "telegram", photoUrl: portrait({ bg: "#a07ab8", skin: "#f3d2b4", hair: "#c98f45", shirt: "#2f5d4a" }) },
  { id: "tg_5", name: "Paul", relation: lang === "fr" ? "frère" : "brother", channel: "telegram", photoUrl: null },
  { id: "web_1", name: "Docteur Martin", relation: null, channel: "web", photoUrl: null },
  // A big family (like the real one): more than one page of contacts.
  ...(scene === "contacts-many"
    ? ([
        { id: "tg_6", name: "Géraldine", relation: lang === "fr" ? "belle-fille" : "daughter-in-law", channel: "telegram", photoUrl: null },
        { id: "tg_7", name: "Marie-ange", relation: lang === "fr" ? "nièce" : "niece", channel: "telegram", photoUrl: portrait({ bg: "#b8907a", skin: "#f0c8a8", hair: "#7a4a2a", shirt: "#556b8f", long: true }) },
        { id: "tg_8", name: "Nadège", relation: null, channel: "telegram", photoUrl: null },
      ] as Contact[])
    : []),
];

const oneYearAgo = (() => {
  const d = new Date(now());
  d.setFullYear(d.getFullYear() - 1);
  return d.getTime();
})();

const L = (fr: string, en: string) => (lang === "fr" ? fr : en);

let feed: FeedItem[] = [
  { id: "p1", kind: "photo", url: sunsetSea(), caption: L("Coucher de soleil à Biarritz, hier soir", "Sunset in Biarritz last night"), sender: "Marie", source: "telegram", createdAt: now() - 2 * HOUR, takenAt: now() - 20 * HOUR },
  { id: "p2", kind: "photo", url: lavender(), caption: L("Les champs de lavande près de Valensole", "Lavender fields near Valensole"), sender: "Sophie", source: "telegram", createdAt: now() - 5 * DAY, takenAt: now() - 6 * DAY },
  { id: "n1", kind: "note", text: L("Bon anniversaire Papy ! On pense fort à toi. On t’appelle dimanche.", "Happy birthday Grandpa! Thinking of you. We’ll call on Sunday."), sender: "Lucas", source: "telegram", createdAt: now() - 3 * DAY },
  { id: "p3", kind: "photo", url: mountainsLake(), caption: L("Randonnée au lac d’Annecy avec les enfants", "Hiking by Lake Annecy with the kids"), sender: "Pierre", source: "telegram", createdAt: now() - 9 * DAY, takenAt: now() - 9 * DAY },
  { id: "p4", kind: "photo", url: gardenPortrait(), caption: L("Les roses du jardin ont fleuri", "The garden roses are blooming"), sender: "Sophie", source: "upload", createdAt: now() - 12 * DAY, takenAt: now() - 12 * DAY },
  { id: "p5", kind: "photo", url: autumnForest(), caption: L("Promenade en forêt dimanche", "Sunday walk in the forest"), sender: "Marie", source: "google_photos", createdAt: now() - 30 * DAY, takenAt: now() - 30 * DAY },
  { id: "p6", kind: "photo", url: villageHills(), caption: L("Le village de Mamie, comme avant", "Grandma’s village, just like before"), sender: "Pierre", source: "google_photos", createdAt: now() - 200 * DAY, takenAt: oneYearAgo },
];

if (scene === "note") feed = [{ ...feed[2], createdAt: now() }, ...feed.filter((f) => f.id !== "n1")];
if (scene === "memory") feed = [{ ...feed[6], createdAt: now() - 30 * HOUR }, ...feed.filter((f) => f.id !== "p6")];
if (scene === "portrait-photo") feed = [{ ...feed[4], createdAt: now() }, ...feed.filter((f) => f.id !== "p4")];
if (scene === "empty") feed = [];

const reminders = [
  { id: "r_1", time: "08:00", days: "daily", text: L("Prendre le médicament pour la tension", "Take your blood pressure pill") },
  { id: "r_2", time: "12:30", days: "daily", text: L("Déjeuner — Sophie a préparé le repas au frigo", "Lunch — Sophie left a meal in the fridge") },
  { id: "r_3", time: "15:00", days: "tue,fri", text: L("L’infirmière passe à la maison", "The nurse is coming to the house") },
  { id: "r_4", time: "20:00", days: "daily", text: L("Prendre les gouttes pour les yeux", "Take your eye drops") },
];

function mockState(): DeviceState {
  return {
    serverTime: now(),
    settings: {
      grandpaName: L("Papy Jean", "Grandpa John"),
      language: lang,
      city: "Lyon",
      lat: 0,
      lon: 0,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris",
      wakeWord: lang === "fr" ? "bonjour portail" : "hey portal",
      bridgeUrl: "wss://mock-bridge.local/portal",
      nightStart: scene === "night" ? "00:00" : "23:58",
      nightEnd: scene === "night" ? "23:59" : "23:59",
      slideSeconds: 12,
      allowCloudSpeech: true,
      highAccuracyStt: false,
      voice: "local",
      updateChannel: "production",
      adminPin: "1234",
    },
    contacts,
    reminders,
    events: [],
    ...(scene === "agenda"
      ? {
          agenda: [
            { title: L("Médecin — Dr Martin", "Doctor"), start: new Date(now() + 2 * 3600_000).toISOString(), end: new Date(now() + 3 * 3600_000).toISOString(), allDay: false, location: null, calendar: "Papy" },
          ],
          birthdays: [{ name: "Lucie", inDays: 0, age: 8 }],
        }
      : {}),
    feedVersion: 1,
    minNativeVersion: 1,
    apk: null,
  };
}

// ---------- hub ----------
function reply(text: string): AssistantResponse {
  const t = text.toLowerCase();
  const who = contacts.find((c) => t.includes(c.name.toLowerCase()));
  if (/(appel|call)/.test(t) && who)
    return { transcript: text, reply: L(`J’appelle ${who.name} tout de suite.`, `Calling ${who.name} now.`), audioUrl: null, expectsFollowUp: false, actions: [{ type: "start_call", contactId: who.id, contactName: who.name, channel: who.channel, video: true }] };
  if (/(photo)/.test(t))
    return { transcript: text, reply: L("Voici les dernières photos de la famille.", "Here are the latest family photos."), audioUrl: null, expectsFollowUp: false, actions: [{ type: "show_photos", sender: who?.name }] };
  if (/(pleuv|temps|météo|weather|rain)/.test(t))
    return { transcript: text, reply: L("Il fait 14 degrés à Lyon avec quelques nuages. Il ne devrait pas pleuvoir aujourd’hui, mais prenez une veste cet après-midi.", "It’s 14 degrees in Lyon with a few clouds. No rain expected today, but take a jacket this afternoon."), audioUrl: null, expectsFollowUp: false, actions: [] };
  return { transcript: text, reply: L("Bien sûr. Voulez-vous que j’appelle quelqu’un de la famille ?", "Of course. Would you like me to call someone in the family?"), audioUrl: null, expectsFollowUp: true, actions: [] };
}

const mockHub: HubApi = {
  async getState() {
    return mockState();
  },
  async getEvents() {
    return { events: [] };
  },
  async getFeed() {
    return { items: feed };
  },
  async weather(query: string) {
    return (await fetch(`https://api.open-meteo.com/v1/forecast?${query}`)).json();
  },
  async live() {
    throw new Error("404 live voice not in mock");
  },
  async assistant(form) {
    await new Promise((r) => setTimeout(r, 1200));
    return reply(String(form.get("text") || ""));
  },
  async uploadScreenshot() {},
  async heartbeat(b) {
    console.debug("[mock hub] heartbeat", b);
  },
  async log() {},
  async ack() {},
  async startWebCall() {
    return { callId: "w1", roomUrl: "about:blank" };
  },
  async webCallStatus() {},
};

// ---------- canvas media (remote person + self view) ----------
function canvasStream(kind: "remote" | "self"): MediaStream {
  const c = document.createElement("canvas");
  c.width = 1280;
  c.height = 720;
  const g = c.getContext("2d")!;
  const img = new Image();
  img.src = kind === "remote" ? contacts[0].photoUrl! : portrait({ bg: "#5a4a3a", skin: "#e9c2a0", hair: "#d8d4cc", shirt: "#4a5a6a", glasses: true });
  const bg = new Image();
  bg.src = kind === "remote" ? villageHills() : autumnForest();
  let t = 0;
  const draw = () => {
    t += 1;
    g.fillStyle = "#2a2420";
    g.fillRect(0, 0, 1280, 720);
    g.globalAlpha = 0.55;
    if (bg.complete) g.drawImage(bg, 0, 0, 1280, 800);
    g.globalAlpha = 1;
    const sway = Math.sin(t / 30) * 12;
    if (img.complete) g.drawImage(img, 340 + sway, 40 + Math.sin(t / 45) * 6, 640, 680);
    requestAnimationFrame(draw);
  };
  draw();
  const s = (c as any).captureStream ? (c as any).captureStream(24) : new MediaStream();
  try {
    // add a silent audio track so the pipeline looks real
    const ac = new AudioContext();
    const dest = ac.createMediaStreamDestination();
    s.addTrack(dest.stream.getAudioTracks()[0]);
  } catch {
    /* ignore */
  }
  return s;
}

// ---------- bridge ----------
class MockSocket implements SocketLike {
  readyState = 0;
  onopen: ((ev: any) => void) | null = null;
  onclose: ((ev: any) => void) | null = null;
  onerror: ((ev: any) => void) | null = null;
  onmessage: ((ev: { data: any }) => void) | null = null;
  private peer: RTCPeerConnection | null = null;
  private callId = "";
  private contactId = "";
  constructor() {
    setTimeout(() => {
      this.readyState = 1;
      this.onopen?.({});
      this.emit({ type: "hello", bridgeVersion: "mock", telegram: "connected" });
    }, 300);
  }
  emit(m: unknown) {
    setTimeout(() => this.onmessage?.({ data: JSON.stringify(m) }), 0);
  }
  close() {
    this.readyState = 3;
  }
  send(data: string) {
    const m = JSON.parse(data) as BridgeOut;
    switch (m.type) {
      case "ping":
        this.emit({ type: "pong" });
        break;
      case "start_call":
        this.callId = "c" + Math.floor(Math.random() * 1e6);
        this.contactId = m.contactId;
        setTimeout(() => this.emit({ type: "call_state", callId: this.callId, state: "ringing" }), 700);
        if (m.contactId === "tg_5") setTimeout(() => this.emit({ type: "call_state", callId: this.callId, state: "no_answer" }), 6000);
        break;
      case "answer":
        this.callId = m.callId;
        this.emit({ type: "call_state", callId: m.callId, state: "connecting" });
        break;
      case "rtc_offer":
        void this.answerOffer(m.callId, m.sdp);
        break;
      case "rtc_ice":
        if (this.peer && m.candidate) this.peer.addIceCandidate(m.candidate).catch(() => {});
        break;
      case "hangup":
      case "decline":
        this.peer?.close();
        this.peer = null;
        break;
    }
  }
  private async answerOffer(callId: string, sdp: string) {
    if (this.contactId === "tg_5") return; // Paul never answers
    const p = new RTCPeerConnection({ iceServers: [] });
    this.peer = p;
    canvasStream("remote").getTracks().forEach((t) => p.addTrack(t));
    p.onicecandidate = (e) => e.candidate && this.emit({ type: "rtc_ice", callId, candidate: e.candidate.toJSON() });
    await p.setRemoteDescription({ type: "offer", sdp });
    const ans = await p.createAnswer();
    await p.setLocalDescription(ans);
    setTimeout(() => {
      this.emit({ type: "rtc_answer", callId, sdp: p.localDescription!.sdp });
      setTimeout(() => this.emit({ type: "call_state", callId, state: "active" }), 1500);
    }, 1200);
  }
}

// ---------- native ----------
type Cb = (d: any) => void;
const listeners: Record<string, Cb[]> = {};
const fire = (ev: string, d: any) => (listeners[ev] || []).forEach((cb) => cb(d));

const voiceStatus: VoiceStatus = {
  state: "wake",
  wake: "ready",
  stt: "ready",
  tts: "ready",
  wakeMode: lang === "fr" ? "asr" : "kws",
  wakeWord: lang === "fr" ? "bonjour portail" : "hey portal",
  models: MODELS.filter((m) => m.lang === lang || m.lang === "multi" || (lang === "en" && m.kind === "kws")).map((m) => ({ id: m.id, kind: m.kind, state: m.kind === "asrOffline" ? "missing" : "ready", progress: 1, sizeMb: m.sizeMb })),
};

let speakTimer: number | null = null;
function scriptedUtterance(text: string) {
  const words = text.split(" ");
  words.forEach((_, i) => setTimeout(() => fire("partialTranscript", { text: words.slice(0, i + 1).join(" ") }), 500 + i * 320));
  setTimeout(() => fire("finalTranscript", { text, engine: "mock", reason: "endpoint" }), 900 + words.length * 320);
}

const mockNative: PortalNativePlugin = {
  async getInfo() {
    return { nativeVersion: 1, versionName: "1.0.0-mock", versionCode: 1 };
  },
  async getProvisioning() {
    return scene === "setup" ? { hubUrl: null, deviceToken: null } : { hubUrl: "https://hub.mock", deviceToken: "mock-token-123" };
  },
  async setProvisioning() {},
  async setKeepScreenOn() {},
  async wakeScreen() {},
  async setVolume(o) {
    return { level: o.level };
  },
  async setBrightness() {
    return { system: false };
  },
  async getDeviceInfo() {
    return {
      nativeVersion: 1, versionName: "1.0.0-mock", versionCode: 1, android: "9", sdkInt: 28, model: "Portal", manufacturer: "Facebook",
      webViewPackage: "com.android.webview", webViewVersion: "86.0.4240.198", totalRamMb: 2048, freeRamMb: 812, lowRam: false, battery: -1,
      charging: true, freeStorageMb: 9123, canWriteSettings: true, canInstallPackages: true, ignoringBatteryOptimizations: true, isDefaultHome: true,
      uptimeSec: 12345, volume: 70, brightness: 80,
    };
  },
  async restartApp() {
    location.reload();
  },
  async installApk() {
    return { status: "mock" };
  },
  async ensurePermissions() {
    return { camera: true, microphone: true, notifications: true };
  },
  async configureVoice() {},
  async setWakeWord() {},
  async startVoice() {},
  async stopVoice() {},
  async restartVoice() {},
  async startListening() {
    scriptedUtterance(q.get("say") || L("Appelle Marie", "Call Marie"));
  },
  async stopListening() {},
  async pauseVoice() {},
  async resumeVoice() {},
  async speak(o) {
    return new Promise((resolve) => {
      if (speakTimer != null) clearTimeout(speakTimer);
      speakTimer = window.setTimeout(() => resolve({ engine: "mock" }), Math.min(6000, 600 + o.text.length * 45));
    });
  },
  async stopSpeaking() {},
  async getVoiceStatus() {
    return voiceStatus;
  },
  async downloadModels() {},
  async addListener(ev, cb) {
    (listeners[ev] = listeners[ev] || []).push(cb);
    return { remove: async () => void (listeners[ev] = (listeners[ev] || []).filter((x) => x !== cb)) };
  },
};

// ---------- scenes ----------
function fakeCall(p: Partial<CallInfo>) {
  const contact = contacts[0];
  setState({
    call: {
      phase: "active", callId: "c1", contact, direction: "out", video: true, micMuted: false, camOff: false, remoteVideo: true,
      startedAt: now() - 154000, endReason: null, endedAt: null, roomUrl: null, hasRemoteStream: true, ...p,
    },
  });
}

function applyScene() {
  const s = getState();
  const L2 = (fr: string, en: string) => (lang === "fr" ? fr : en);
  switch (scene) {
    case "dock":
      setState({ dockVisible: true });
      break;
    case "photos":
      setState({ screen: "photos" });
      break;
    case "contacts":
    case "contacts-many":
      setState({ screen: "contacts" });
      break;
    case "reminders":
      setState({ screen: "reminders" });
      break;
    case "admin":
      setState({ screen: "admin" });
      break;
    case "calling":
      fakeCall({ phase: "ringing", startedAt: null, hasRemoteStream: false });
      break;
    case "incall":
      fakeCall({});
      __setMockStreams(canvasStream("self"), canvasStream("remote"));
      break;
    case "incall-muted":
      fakeCall({ micMuted: true, camOff: true });
      __setMockStreams(canvasStream("self"), canvasStream("remote"));
      break;
    case "remote-cam-off":
      fakeCall({ remoteVideo: false });
      __setMockStreams(canvasStream("self"), canvasStream("remote"));
      break;
    case "look-in":
      fakeCall({ lookIn: true, roomUrl: "about:blank", contact: contacts[0] });
      break;
    case "noanswer":
      fakeCall({ phase: "ended", endReason: "no_answer", startedAt: null, endedAt: now(), contact: contacts[1] });
      break;
    case "ended":
      fakeCall({ phase: "ended", endReason: "ended", startedAt: now() - 754000, endedAt: now() });
      break;
    case "quick":
      setState((st) => ({ hw: { ...st.hw, quick: true, privacyKnown: true, micOff: true, camOff: true } }));
      break;
    case "volume":
      setState((st) => ({ hw: { ...st.hw, volume: 60, volumeAt: now() } }));
      break;
    case "privacy":
      setState((st) => ({ hw: { ...st.hw, privacyKnown: true, micOff: true, camOff: true, hint: { what: "both", reason: "call", at: now() } } }));
      break;
    case "system":
      go("system");
      break;
    case "contacts":
    case "contacts-many":
      go("contacts");
      break;
    case "privacy-badge":
      setState((st) => ({ hw: { ...st.hw, privacyKnown: true, micOff: true, camOff: true, hint: null } }));
      break;
    case "privacy-on":
      setState((st) => ({ hw: { ...st.hw, privacyKnown: true, micOff: false, camOff: true, hint: { what: "mic", reason: "on", at: now() } } }));
      break;
    case "incoming":
      void ringIncoming({ callId: "c9", contact: contacts[0], video: true, source: "bridge" });
      break;
    case "missed":
      setState({ missedCall: { contact: contacts[1], at: now() - 600000 } });
      break;
    case "listening":
      setState({ assistant: { phase: "listening", partial: L2("Est-ce qu’il va pleuvoir", "Is it going to rain"), transcript: "", reply: "", error: null, since: now() } });
      break;
    case "thinking":
      setState({ assistant: { phase: "thinking", partial: "", transcript: L2("Est-ce qu’il va pleuvoir aujourd’hui ?", "Is it going to rain today?"), reply: "", error: null, since: now() } });
      break;
    case "speaking":
      setState({ assistant: { phase: "speaking", partial: "", transcript: L2("Est-ce qu’il va pleuvoir aujourd’hui ?", "Is it going to rain today?"), reply: reply("pleuvoir").reply, error: null, since: now() } });
      break;
    case "assistant-error":
      setState({ assistant: { phase: "error", partial: "", transcript: "", reply: "", error: L2("Je n’arrive pas à joindre le service. Réessayez dans un instant.", "I can’t reach the service. Please try again in a moment."), since: now() } });
      break;
    case "reminder":
      showReminder(reminders[0]);
      break;
    case "message":
      setState({ message: { text: L2("Papy, je passe te voir samedi vers 15 h avec les enfants. Bisous, Sophie", "Grandpa, I’ll visit on Saturday around 3 pm with the kids. Love, Sophie"), at: now() } });
      break;
    case "offline":
      setState({ online: false });
      break;
  }
  void s;
}

export function installMock() {
  // deterministic scenes: never start from a previous run's cache
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("ph.")) localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
  setHub(mockHub);
  setNativeImpl(mockNative);
  bridge.factory = () => new MockSocket();
  const real = media.getUserMedia;
  media.getUserMedia = async (video) => {
    try {
      if (q.get("realcam") === "1") return await real(video);
    } catch {
      /* fall through */
    }
    return canvasStream("self");
  };
  setState({ weather: { temp: 14, code: 2, isDay: true, max: 17, min: 8, fetchedAt: now() } });
  // apply after the first state fetch so settings/contacts are in place
  setTimeout(applyScene, 700);
  window.addEventListener("keydown", (e) => {
    if (e.key === "i") void ringIncoming({ callId: "c" + now(), contact: contacts[0], video: true, source: "bridge" });
    if (e.key === "w") {
      fire("wake", {});
      scriptedUtterance(L("Est-ce qu’il va pleuvoir aujourd’hui", "Is it going to rain today"));
    }
    if (e.key === "r") showReminder(reminders[0]);
    if (e.key === "m") setState({ message: { text: L("Coucou Papy !", "Hi Grandpa!"), at: now() } });
    if (e.key === "n") setState({ nightWokenUntil: 0, settings: { ...getState().settings, nightStart: "00:00", nightEnd: "23:59" } });
    if (e.key === "h") setState({ screen: "home", call: null, incoming: null, assistant: null, reminderAlert: null, message: null });
  });
  (window as any).__mock = { fire, setState, getState, contacts };
}
