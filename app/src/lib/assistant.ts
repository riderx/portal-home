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

let closeTimer: number | null = null;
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
      showError(t().didntHear);
    }
  }, ms);
}

function canUseAssistant() {
  const s = getState();
  return !(s.call && s.call.phase !== "ended") && !s.incoming;
}

/** Native detected the wake word (it already switched itself to listening). */
export function onWake() {
  if (!canUseAssistant()) return;
  setState({ nightWokenUntil: Date.now() + 60000 });
  beginListeningUi();
}

function beginListeningUi() {
  clearCloseTimer();
  busyToken++;
  setState({
    assistant: { phase: "listening", partial: "", transcript: "", reply: "", error: null, since: Date.now() },
    dockVisible: false,
    message: null,
  });
  playListenCue();
  setWatchdog(16000);
}

/** "Parler" button / test button / follow-up question. */
export async function startListening() {
  if (!canUseAssistant()) return;
  await safeNative(() => PortalNative.stopSpeaking(), undefined);
  beginListeningUi();
  try {
    await PortalNative.startListening({ maxSec: 12 });
  } catch (e) {
    logger.warn("startListening failed", String(e));
    showError(t().didntHear);
  }
}

export function onPartial(ev: TranscriptEvent) {
  const a = getState().assistant;
  if (!a || a.phase !== "listening") {
    if (!a && ev.text && canUseAssistant()) beginListeningUi(); // native started on its own
    else return;
  }
  setState((s) => (s.assistant ? { assistant: { ...s.assistant, partial: ev.text || "" } } : {}));
}

export async function onFinal(ev: TranscriptEvent) {
  if (listenWatchdog != null) clearTimeout(listenWatchdog);
  const s = getState();
  if (!canUseAssistant()) return;
  const text = (ev.text || "").trim();
  const allowAudio = s.settings.allowCloudSpeech && !!ev.audioBase64;
  if (!text && !allowAudio) {
    if (s.assistant) showError(t().didntHear);
    return;
  }
  const token = ++busyToken;
  setState({
    assistant: { phase: "thinking", partial: "", transcript: text, reply: "", error: null, since: Date.now() },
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
  setState({ assistant: { phase: "speaking", partial: "", transcript: userText, reply: res.reply || "", error: null, since: Date.now() } });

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
  if (res.expectsFollowUp) {
    await startListening();
  } else {
    scheduleClose(9000);
  }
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
      window.dispatchEvent(new Event("ph:refresh-state"));
      break;
  }
}

function showError(msg: string, retry = false) {
  setState({ assistant: { phase: "error", partial: "", transcript: "", reply: "", error: msg, since: Date.now() } });
  void safeNative(() => PortalNative.speak({ text: msg.replace(/«|»|“|”/g, ""), language: langOf(getState().settings.language) }), { engine: "none" });
  scheduleClose(retry ? 15000 : 9000);
}

export function closeAssistant() {
  clearCloseTimer();
  if (listenWatchdog != null) clearTimeout(listenWatchdog);
  busyToken++;
  const a = getState().assistant;
  if (a && a.phase === "listening") void safeNative(() => PortalNative.stopListening(), undefined);
  if (a && a.phase === "speaking") void safeNative(() => PortalNative.stopSpeaking(), undefined);
  setState({ assistant: null });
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
