// Voice assistant flow: wake/tap → live transcript → POST /api/device/assistant → reply + actions.
import type { AssistantAction, AssistantResponse } from "../types";
import { hub, hubUrl } from "./api";
import { answerIncoming, hangUp, startCall } from "./calls";
import { langOf, t } from "./i18n";
import { logger } from "./logger";
import { PortalNative, safeNative, type TranscriptEvent } from "./native";
import { playListenCue, playUrl } from "./sounds";
import { getState, go, setState, type Turn } from "./store";
import { localIso } from "./time";
import { weatherString } from "./weather";
import { cachedLocation } from "./location";
import { liveActive, liveEnabled, startLive, stopLive } from "./live";
import { needMedia } from "./hardware";

/** He ends the conversation with one of these (French and English). */
const STOP_RE =
  /^(stop|arr[eê]te|ça suffit|ca suffit|c'?est tout|c'?est bon|merci( beaucoup| bien)?( c'?est tout)?|au revoir|bonne nuit|à plus|a plus|non merci|rien|laisse tomber|tais[- ]toi|that'?s all|thanks?( you)?|goodbye|bye|never ?mind)[\s.!,]*$/i;

/** A transcript with no real word in it (noise, a cough, "."). */
const isNoise = (t: string) => t.replace(/[^\p{L}\p{N}]/gu, "").length < 2;

let closeTimer: number | null = null;

/** Conversation hooks used by reminder check-ins (reminders.ts). */
export const conversation = {
  /** Set to true as soon as he says something real in this conversation. */
  answered: false,
  onClose: null as null | ((answered: boolean) => void),
};
let listenWatchdog: number | null = null;
let busyToken = 0;

function clearCloseTimer() {
  if (closeTimer != null) clearTimeout(closeTimer);
  closeTimer = null;
}

function scheduleClose(ms: number) {
  clearCloseTimer();
  closeTimer = window.setTimeout(() => closeAssistant(), ms);
}

function setWatchdog(ms: number) {
  if (listenWatchdog != null) clearTimeout(listenWatchdog);
  listenWatchdog = window.setTimeout(() => {
    const a = getState().assistant;
    if (a && a.phase === "listening") {
      void safeNative(() => PortalNative.stopListening(), undefined);
      if (a.followUp) closeAssistant(); // he stopped talking: the conversation is over
      else showError(t().didntHear);
    }
  }, ms);
}

function canUseAssistant() {
  const s = getState();
  return !(s.call && s.call.phase !== "ended") && !s.incoming;
}

/** Native detected the wake word (it already switched itself to listening). */
export function onWake(trailingText = "") {
  if (!canUseAssistant()) return;
  setState({ nightWokenUntil: Date.now() + 60000 });
  if (liveEnabled()) {
    beginChain(trailingText);
    return;
  }
  beginListeningUi();
}

/**
 * "Bonjour Portail, quelle est la météo de la semaine ?" in one breath: the wake engine keeps listening after
 * the wake phrase. If he goes on talking, wait for the end of his sentence and hand it to the live voice as
 * text; if he stops after the wake phrase, open the live conversation right away (it plays the listen cue).
 */
let chain: { timer: number | null; watchdog: number } | null = null;
function endChain() {
  if (!chain) return;
  if (chain.timer != null) clearTimeout(chain.timer);
  clearTimeout(chain.watchdog);
  chain = null;
}
function beginChain(trailing = "") {
  if (liveActive() || chain) return;
  setState({
    assistant: { phase: "listening", partial: trailing, transcript: "", reply: "", error: null, since: Date.now(), card: null, followUp: false },
    dockVisible: false,
    message: null,
  });
  chain = {
    // Nothing more after the wake phrase within 1 s → live conversation now.
    timer: trailing.trim()
      ? null
      : window.setTimeout(() => {
          endChain();
          void beginLive();
        }, 1000),
    // The sentence never ends (noise): give up waiting after 15 s.
    watchdog: window.setTimeout(() => {
      endChain();
      void beginLive();
    }, 15000),
  };
}

/** Hybrid live voice (Gemini Live talks, Claude acts). Falls back to the classic turn-by-turn voice. */
async function beginLive(firstText = "") {
  if (liveActive()) return;
  clearCloseTimer();
  if (listenWatchdog != null) clearTimeout(listenWatchdog);
  busyToken++;
  setState({
    assistant: { phase: firstText ? "thinking" : "listening", partial: "", transcript: firstText, reply: "", error: null, since: Date.now(), card: null, followUp: false },
    dockVisible: false,
    message: null,
  });
  const ok = await startLive({ buildContext, runAction, pushHistory, closeAssistant }, firstText);
  if (ok || !getState().assistant) return;
  // Live voice unavailable: the classic flow takes over (wake engine back on, then listen).
  await safeNative(() => PortalNative.resumeVoice(), undefined);
  await startListening();
}

function beginListeningUi(followUp = false) {
  clearCloseTimer();
  busyToken++;
  const prev = getState().assistant;
  setState({
    assistant: {
      phase: "listening",
      partial: "",
      transcript: "",
      reply: followUp && prev ? prev.reply : "",
      error: null,
      since: Date.now(),
      card: followUp && prev ? prev.card : null,
      followUp,
    },
    dockVisible: false,
    message: null,
  });
  if (!followUp) playListenCue();
  setWatchdog(followUp ? 12000 : 16000);
}

/** "Parler" button / test button / follow-up question. */
export async function startListening(followUp = false) {
  if (!canUseAssistant()) return;
  if (!needMedia("mic", "voice")) return; // privacy switch: show where to turn the mic back on
  if (!followUp && !liveActive() && liveEnabled() && !conversation.onClose) return beginLive();
  await safeNative(() => PortalNative.stopSpeaking(), undefined);
  beginListeningUi(followUp);
  try {
    await PortalNative.startListening({ maxSec: 12 });
  } catch (e) {
    logger.warn("startListening failed", String(e));
    showError(t().didntHear);
  }
}

export function onPartial(ev: TranscriptEvent) {
  if (chain) {
    // He goes on after the wake phrase: wait for the end of the sentence.
    if ((ev.text || "").trim() && chain.timer != null) {
      clearTimeout(chain.timer);
      chain.timer = null;
    }
    setState((s) => (s.assistant ? { assistant: { ...s.assistant, partial: ev.text || "" } } : {}));
    return;
  }
  if (liveActive()) return;
  const a = getState().assistant;
  if (!a || a.phase !== "listening") {
    if (!a && ev.text && canUseAssistant()) beginListeningUi(); // native started on its own
    else return;
  }
  setState((s) => (s.assistant ? { assistant: { ...s.assistant, partial: ev.text || "" } } : {}));
}

export async function onFinal(ev: TranscriptEvent) {
  if (chain) {
    endChain();
    const said = (ev.text || "").trim();
    logger.info("wake + request", JSON.stringify(said));
    void beginLive(said && !isNoise(said) ? said : "");
    return;
  }
  if (liveActive()) return;
  if (listenWatchdog != null) clearTimeout(listenWatchdog);
  const s = getState();
  if (!canUseAssistant()) return;
  const text = (ev.text || "").trim();
  const followUp = !!s.assistant?.followUp;
  const allowAudio = s.settings.allowCloudSpeech && !!ev.audioBase64 && !followUp;
  // Nothing real was said: after a wake word that was noise, or silence after an answer → close quietly.
  if ((!text || isNoise(text)) && !allowAudio) {
    if (s.assistant && !followUp && !text) showError(t().didntHear);
    else closeAssistant();
    return;
  }
  if (text) conversation.answered = true;
  if (text && STOP_RE.test(text)) {
    closeAssistant();
    return;
  }
  const token = ++busyToken;
  const keepCard = s.assistant?.card ?? null;
  setState({
    assistant: { phase: "thinking", partial: "", transcript: text, reply: "", error: null, since: Date.now(), card: keepCard },
  });
  const form = new FormData();
  if (text) form.append("text", text);
  else if (ev.audioBase64) form.append("audio", base64ToBlob(ev.audioBase64, "audio/wav"), "speech.wav");
  form.append("context", JSON.stringify(buildContext()));
  form.append("wantAudio", s.settings.voice === "local" ? "false" : "true");
  let res: AssistantResponse;
  try {
    res = await hub.assistant(form);
  } catch (e) {
    logger.warn("assistant failed", String(e));
    if (token === busyToken) showError(t().assistantOffline, true);
    return;
  }
  if (token !== busyToken || !getState().assistant) return; // closed meanwhile
  await handleResponse(res, text);
}

async function handleResponse(res: AssistantResponse, text: string) {
  const userText = (res.transcript || text || "").trim();
  pushHistory({ role: "user", text: userText }, { role: "assistant", text: res.reply || "" });
  const card = (res.actions || []).find((a) => a.type === "show_card") as { card: import("../types").Card } | undefined;
  setState({
    assistant: {
      phase: "speaking",
      partial: "",
      transcript: userText,
      reply: res.reply || "",
      error: null,
      since: Date.now(),
      card: card ? card.card : getState().assistant?.card ?? null,
    },
  });

  // Actions that change the screen run after the reply is shown, calls run first (no waiting).
  const actions = res.actions || [];
  const callAction = actions.find((a) => a.type === "start_call" || a.type === "answer_call" || a.type === "end_call");
  for (const a of actions) if (a !== callAction) runAction(a);

  const token = busyToken;
  if (callAction) {
    // Say it briefly, then act. The call screen replaces the assistant.
    await speak(res);
    if (token !== busyToken) return;
    setState({ assistant: null });
    runAction(callAction);
    return;
  }
  await speak(res);
  if (token !== busyToken || !getState().assistant) return;
  // Keep the conversation open: he can just keep talking. Silence (≈4 s) or "merci, c'est tout" ends it.
  await startListening(true);
}

async function speak(res: AssistantResponse) {
  const s = getState();
  if (res.audioUrl && s.settings.voice === "cloud") {
    await safeNative(() => PortalNative.pauseVoice(), undefined);
    await playUrl(hubUrl(res.audioUrl));
    await safeNative(() => PortalNative.resumeVoice(), undefined);
  } else if (res.reply) {
    await safeNative(() => PortalNative.speak({ text: res.reply, language: langOf(s.settings.language) }), { engine: "none" });
  }
}

export function runAction(a: AssistantAction) {
  const s = getState();
  switch (a.type) {
    case "start_call": {
      const contact = s.contacts.find((c) => c.id === a.contactId) || {
        id: a.contactId,
        name: a.contactName || "?",
        channel: a.channel || "telegram",
        photoUrl: null,
      };
      void startCall({ ...contact, channel: a.channel || contact.channel }, { video: a.video !== false, callId: a.callId, roomUrl: a.roomUrl });
      break;
    }
    case "show_photos":
      go("photos", { photosSender: a.sender || null });
      break;
    case "set_volume":
      void safeNative(() => PortalNative.setVolume({ level: clamp(a.level) }), { level: 0 });
      break;
    case "set_brightness":
      void safeNative(() => PortalNative.setBrightness({ level: clamp(a.level), persist: true }), { system: false });
      break;
    case "show_home":
      setState({ assistant: null });
      go("home");
      break;
    case "end_call":
      hangUp();
      break;
    case "answer_call":
      void answerIncoming();
      break;
    case "reminders_changed":
    case "settings_changed":
      window.dispatchEvent(new Event("ph:refresh-state"));
      break;
    case "show_card":
      break; // shown with the reply (handleResponse)
    case "open_settings":
      // Let him hear the confirmation, then open the system screen (Back returns home).
      window.setTimeout(() => {
        closeAssistant();
        void openSystemSettings(a.what);
      }, 2500);
      break;
  }
}

function showError(msg: string, retry = false) {
  setState({ assistant: { phase: "error", partial: "", transcript: "", reply: "", error: msg, since: Date.now() } });
  void safeNative(() => PortalNative.speak({ text: msg.replace(/«|»|“|”/g, ""), language: langOf(getState().settings.language) }), { engine: "none" });
  scheduleClose(retry ? 15000 : 9000);
}

export function closeAssistant() {
  if (chain) {
    endChain();
    void safeNative(() => PortalNative.stopListening(), undefined);
  }
  stopLive();
  clearCloseTimer();
  if (listenWatchdog != null) clearTimeout(listenWatchdog);
  busyToken++;
  const a = getState().assistant;
  if (a && a.phase === "listening") void safeNative(() => PortalNative.stopListening(), undefined);
  if (a && a.phase === "speaking") void safeNative(() => PortalNative.stopSpeaking(), undefined);
  setState({ assistant: null });
  const cb = conversation.onClose;
  conversation.onClose = null;
  if (cb) cb(conversation.answered);
}

/**
 * The Portal starts the conversation itself (a reminder is due): the hub writes the opening question
 * ("Bonjour, avez-vous pris votre comprimé ?"), then it is a normal conversation. Returns false when the
 * hub cannot be reached (the caller falls back to the plain reminder screen).
 */
/** "Répondre" on a family message: the assistant asks what to answer, then sends it (hub tool send_message). */
export function startReply(to: string, text: string) {
  void startCheckIn({ type: "reply", to, text: text.slice(0, 300) } as never, () => undefined);
}

export async function startCheckIn(trigger: { type: "reminder"; text: string; time: string; repeat: number }, onClose: (answered: boolean) => void) {
  if (!canUseAssistant()) return false;
  clearCloseTimer();
  const token = ++busyToken;
  conversation.answered = false;
  conversation.onClose = null;
  setState({
    assistant: { phase: "thinking", partial: "", transcript: "", reply: "", error: null, since: Date.now(), card: null },
    dockVisible: false,
    message: null,
  });
  const form = new FormData();
  form.append("trigger", JSON.stringify(trigger));
  form.append("context", JSON.stringify(buildContext()));
  form.append("wantAudio", getState().settings.voice === "local" ? "false" : "true");
  let res: AssistantResponse;
  try {
    res = await hub.assistant(form);
  } catch (e) {
    logger.warn("check-in failed", String(e));
    if (token === busyToken) setState({ assistant: null });
    return false;
  }
  if (token !== busyToken || !getState().assistant) return true;
  conversation.onClose = onClose;
  await handleResponse(res, "");
  return true;
}

function pushHistory(...turns: Turn[]) {
  setState((s) => ({ history: [...s.history, ...turns.filter((x) => x.text)].slice(-12) }));
}

function buildContext() {
  const s = getState();
  const screen = s.incoming ? "incoming_call" : s.call ? "call" : s.reminderAlert ? "reminder" : s.night ? "night" : s.screen;
  return {
    history: s.history.slice(-6),
    screen,
    weather: weatherString(),
    localTime: localIso(Date.now(), s.settings.timezone),
    location: (() => {
      if ((s.settings as { locationFixed?: boolean }).locationFixed) return { city: s.settings.city, lat: s.settings.lat, lon: s.settings.lon, source: "fixed" };
      const l = cachedLocation();
      return l ? { city: l.city, lat: l.lat, lon: l.lon, source: l.source || "ip" } : s.settings.city ? { city: s.settings.city } : null;
    })(),
  };
}

function clamp(n: number) {
  return Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
}

function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type });
}

/** Wi-Fi / system settings (native 3+; Meta's Settings app handles these screens on the Portal). */
export async function openSystemSettings(what: "wifi" | "all" | "bluetooth" | "sound" | "display" = "wifi") {
  try {
    await PortalNative.openSettings!({ what });
  } catch (e) {
    logger.warn("openSettings failed", String(e));
  }
}

/** Show the "join the family" QR code (admin screen, or when asked by voice). */
export function showFamilyInvite() {
  const inv = getState().invite;
  if (!inv) return;
  clearCloseTimer();
  busyToken++;
  setState({
    assistant: {
      phase: "speaking",
      partial: "",
      transcript: "",
      reply: "Scannez le QR code avec votre téléphone : Telegram s'ouvre et vous rejoignez la famille.",
      error: null,
      since: Date.now(),
      card: { kind: "invite", title: "Rejoindre la famille", subtitle: `@${inv.bot} · code ${inv.code}`, items: null, points: null, unit: null, value: inv.url },
    },
    dockVisible: false,
  });
  scheduleClose(120000);
}
