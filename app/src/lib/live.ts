// Hybrid live voice (Gemini Live + Claude).
// Gemini Live holds the real-time conversation: it hears him while it talks and stops when he interrupts.
// Anything that needs an action, the screen, memory or careful thinking goes to Claude through the hub
// (tool ask_claude → POST /api/device/assistant), and Gemini says Claude's answer.
//
// Audio stays in the WebView: getUserMedia with echo cancellation puts Android in communication mode, so the
// Portal's own call echo canceller removes the voice coming out of its speaker (the same path as video calls).
// The mic is captured at the device rate and down-sampled to 16 kHz PCM in an AudioWorklet; replies arrive as
// 24 kHz PCM and are queued on a second AudioContext.
import { hub } from "./api";
import { langOf } from "./i18n";
import { logger } from "./logger";
import { PortalNative, safeNative } from "./native";
import { playListenCue } from "./sounds";
import { getState, setState } from "./store";
import type { AssistantAction, AssistantResponse, Card } from "../types";

export interface LiveHooks {
  buildContext: () => unknown;
  runAction: (a: AssistantAction) => void;
  pushHistory: (...turns: { role: "user" | "assistant"; text: string }[]) => void;
  closeAssistant: () => void;
}

export interface LiveSession {
  url: string;
  token: string;
  setup: unknown;
}

const NO_SPEECH_MS = 12000; // after the wake word: nothing said → close
const IDLE_MS = 15000; // after an answer: nothing more said → close
const CHATTER_MS = 25000; // speech heard but the model stays silent (TV…) → close
const STOP_WORDS = /\b(stop|arr[eê]te[sz]?|chut|tais[- ]toi|taisez[- ]vous|silence|ça suffit|ca suffit|assez)\b/i;
const MAX_MS = 10 * 60000;
// "Tu peux arrêter / partir / y aller", "merci c'est tout", "au revoir", "laisse-moi"… anywhere in what he says → "D'accord" and close.
const DISMISS =
  /(tu peux (t'|te )?(arr[eê]ter|partir|y aller|aller|fermer|disposer|taire|en aller|couper)|vous pouvez (vous )?(arr[eê]ter|partir|y aller|fermer|disposer|taire)|merci,? c'est tout|c'est tout pour (le moment|aujourd'hui|maintenant)|au revoir|bonne nuit|va[- ]t'en|allez[- ]vous[- ]en|laisse[- ]moi( tranquille)?|ferme[- ](toi|la|l'[ée]cran)|la ferme|ta gueule|on arr[eê]te|arr[eê]te[- ]toi|arr[eê]te de parler|tais[- ]toi|taisez[- ]vous|that'?s all|you can (stop|go)|go away|good ?bye|shut up)/i;
// The whole utterance is just "stop", "arrête", "chut", "c'est bon", "ça ira", "merci"… → same.
const DISMISS_ALONE =
  /^[\s,.!…]*(ok(ay)?|bon|non|merci)?[\s,.!…]*(stop|arr[eê]te[sz]?|chut|silence|ça suffit|ca suffit|assez|c'est bon|ça ira|ca ira|ça va|merci|fini|termin[ée]|enough|bye)([\s,.!…]*(merci|stop|ça suffit|c'est bon|au revoir))*[\s,.!…]*$/i;

let active: Session | null = null;
let disabledUntil = 0;

export function liveEnabled() {
  const s = getState().settings as { liveVoice?: string | boolean };
  return s.liveVoice !== "off" && s.liveVoice !== false && Date.now() > disabledUntil && typeof WebSocket !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

export function liveActive() {
  return !!active;
}

/** Start a live conversation. Resolves false when it cannot start (the caller falls back to the classic voice). */
export async function startLive(hooks: LiveHooks, firstText = ""): Promise<boolean> {
  if (active) return true;
  const s = new Session(hooks, firstText);
  active = s;
  try {
    await s.start();
    return true;
  } catch (e) {
    logger.warn("live: start failed, classic voice", String(e));
    s.stop("start failed");
    if (/404/.test(String(e))) disabledUntil = Date.now() + 3600_000; // not configured for this home
    else disabledUntil = Date.now() + 5 * 60_000;
    return false;
  }
}

/** Remote test: type something to the live voice as if it had been said. */
export function liveSay(text: string) {
  active?.say(text);
}

/** Silence the current answer (tap on the screen while it talks). */
export function liveHush() {
  active?.hush("tap");
}

export function stopLive(reason = "closed") {
  active?.stop(reason);
}

function b64FromBytes(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000) as unknown as number[]);
  return btoa(s);
}

function bytesFromB64(b64: string) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// Down-samples whatever the mic gives to 16 kHz mono s16le, posts 40 ms chunks (640 samples).
const WORKLET = `
class PcmOut extends AudioWorkletProcessor {
  constructor() { super(); this.ratio = sampleRate / 16000; this.pos = 0; this.buf = new Int16Array(640); this.n = 0; this.prev = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.pos += 1;
      if (this.pos >= this.ratio) {
        this.pos -= this.ratio;
        const v = Math.max(-1, Math.min(1, ch[i]));
        this.buf[this.n++] = v < 0 ? v * 32768 : v * 32767;
        if (this.n === 640) { this.port.postMessage(this.buf.buffer.slice(0)); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor("pcm-out", PcmOut);
`;

class Session {
  private ws: WebSocket | null = null;
  private stream: MediaStream | null = null;
  private inCtx: AudioContext | null = null;
  private outCtx: AudioContext | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private playEnd = 0;
  private ready = false;
  private pending: string[] = []; // audio captured before the session was ready
  private stopped = false;
  private userText = "";
  private replyText = "";
  private lines: string[] = []; // this conversation, for Claude's context
  private lastActivity = Date.now();
  private lastModelAt = Date.now(); // last time the model said or did something (TV chatter alone doesn't count)
  private hushed = false; // he said "stop" / tapped the screen: drop the rest of this answer
  private heardSpeech = false;
  private toolBusy = false;
  private after: null | (() => void) = null; // run once the current answer has been played (call, end)
  private afterAt = 0;
  private afterTurnDone = false; // the model finished the turn that follows the tool response
  private ticker: number | null = null;
  private started = Date.now();
  private interruptions = 0;
  private dismissTimer: number | null = null;

  /** firstText: what was said in the same breath as the wake word ("Bonjour Portail, quel temps…"). */
  constructor(private hooks: LiveHooks, private firstText = "") {}

  async start() {
    // The native wake-word engine holds the mic: release it for the WebView.
    await safeNative(() => PortalNative.stopListening(), undefined);
    await safeNative(() => PortalNative.pauseVoice(), undefined);
    const [cfg] = await Promise.all([
      hub.live(this.hooks.buildContext()),
      this.openMic(),
    ]);
    if (this.stopped) throw new Error("stopped");
    this.outCtx = new AudioContext();
    await this.connect(cfg);
    this.ticker = window.setInterval(() => this.tick(), 1000);
  }

  private async openMic() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    this.inCtx = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    await this.inCtx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const src = this.inCtx.createMediaStreamSource(this.stream);
    const node = new AudioWorkletNode(this.inCtx, "pcm-out");
    node.port.onmessage = (e) => this.onMic(e.data as ArrayBuffer);
    src.connect(node);
    const tr = this.stream.getAudioTracks()[0];
    logger.info("live: mic", JSON.stringify(tr?.getSettings?.() ?? {}), "muted", tr?.muted, tr?.readyState, "ctx", this.inCtx.sampleRate, this.inCtx.state);
    // Keep the graph pulled without making a sound.
    const mute = this.inCtx.createGain();
    mute.gain.value = 0;
    node.connect(mute).connect(this.inCtx.destination);
  }

  private connect(cfg: LiveSession) {
    return new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(cfg.token ? `${cfg.url}?access_token=${encodeURIComponent(cfg.token)}` : cfg.url);
      this.ws = ws;
      const timer = window.setTimeout(() => reject(new Error("live: setup timeout")), 8000);
      ws.onopen = () => ws.send(JSON.stringify({ setup: cfg.setup }));
      ws.onerror = () => reject(new Error("live: socket error"));
      ws.onclose = (e) => {
        clearTimeout(timer);
        if (!this.ready) reject(new Error(`live: closed ${e.code} ${e.reason}`));
        else if (!this.stopped) {
          logger.warn("live: socket closed", e.code, e.reason);
          this.stop("socket closed");
        }
      };
      ws.onmessage = async (e) => {
        const text = typeof e.data === "string" ? e.data : await (e.data as Blob).text();
        let m: any;
        try {
          m = JSON.parse(text);
        } catch {
          return;
        }
        if (m.setupComplete) {
          clearTimeout(timer);
          this.ready = true;
          this.lastActivity = Date.now();
          if (this.firstText) {
            // The request was already heard by the wake engine: send it as text, drop the audio meanwhile.
            this.pending.length = 0;
            this.say(this.firstText);
          } else {
            playListenCue();
            for (const c of this.pending.splice(0)) this.sendAudio(c);
          }
          logger.info("live: ready", Date.now() - this.started + " ms");
          resolve();
          return;
        }
        this.onServer(m);
      };
    });
  }

  // Diagnostics: is the mic really giving us sound? (logged when the session ends)
  micFrames = 0;
  micPeak = 0;
  private onMic(buf: ArrayBuffer) {
    if (this.stopped) return;
    this.micFrames++;
    const pcm = new Int16Array(buf);
    for (let i = 0; i < pcm.length; i += 4) {
      const v = Math.abs(pcm[i]);
      if (v > this.micPeak) this.micPeak = v;
    }
    const b64 = b64FromBytes(new Uint8Array(buf));
    if (!this.ready) {
      this.pending.push(b64);
      if (this.pending.length > 100) this.pending.shift(); // keep the last 4 s
      return;
    }
    this.sendAudio(b64);
  }

  private sendAudio(b64: string) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ realtimeInput: { audio: { data: b64, mimeType: "audio/pcm;rate=16000" } } }));
  }

  private send(m: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private playing() {
    return !!this.outCtx && this.outCtx.currentTime < this.playEnd - 0.05;
  }

  private play(b64: string) {
    const c = this.outCtx;
    if (!c) return;
    const bytes = bytesFromB64(b64);
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
    if (!pcm.length) return;
    const buf = c.createBuffer(1, pcm.length, 24000);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(c.destination);
    const at = Math.max(c.currentTime + 0.03, this.playEnd);
    src.start(at);
    this.playEnd = at + buf.duration;
    this.sources.push(src);
    src.onended = () => {
      this.sources = this.sources.filter((x) => x !== src);
    };
  }

  private flushPlayback() {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* already ended */
      }
    }
    this.sources = [];
    this.playEnd = 0;
  }

  private ui(patch: Partial<NonNullable<ReturnType<typeof getState>["assistant"]>>) {
    setState((s) => ({
      assistant: {
        phase: "listening",
        partial: "",
        transcript: "",
        reply: "",
        error: null,
        since: Date.now(),
        card: null,
        followUp: true,
        ...(s.assistant || {}),
        ...patch,
      },
    }));
  }

  private onServer(m: any) {
    if (m.goAway) logger.info("live: goAway", JSON.stringify(m.goAway));
    if (m.toolCall?.functionCalls) {
      for (const fc of m.toolCall.functionCalls) void this.onTool(fc);
      return;
    }
    if (m.toolCallCancellation) logger.info("live: tool cancelled", JSON.stringify(m.toolCallCancellation.ids));
    const sc = m.serverContent;
    if (!sc) return;
    if (sc.inputTranscription?.text) {
      if (this.replyText) this.finishTurn(); // a new question starts: archive the previous exchange
      this.userText += sc.inputTranscription.text;
      this.heardSpeech = true;
      this.lastActivity = Date.now();
      this.ui({ phase: "listening", partial: this.userText.trim() });
      // "Tu peux arrêter", "stop", "au revoir"…: say "D'accord" and close, whatever the model is doing.
      const said = this.userText.trim();
      if (DISMISS.test(said)) {
        this.dismiss(said);
        return;
      }
      // "Stop" / "merci" alone: silence now, close if nothing follows ("arrête le rappel…" must not close).
      if (this.dismissTimer != null) window.clearTimeout(this.dismissTimer);
      this.dismissTimer = null;
      if (DISMISS_ALONE.test(said)) {
        this.hush("stop word");
        this.dismissTimer = window.setTimeout(() => {
          this.dismissTimer = null;
          const now = this.userText.trim();
          if (now === said || DISMISS_ALONE.test(now) || (!now && !this.playing())) this.dismiss(said);
        }, 800);
      }
      // "Stop" inside a longer sentence while it talks: silence at once, the conversation stays open.
      if (this.playing() && STOP_WORDS.test(this.userText)) this.hush("stop word");
    }
    if (sc.interrupted) {
      this.interruptions++;
      logger.info("live: interrupted", this.interruptions);
      this.flushPlayback();
    }
    for (const p of sc.modelTurn?.parts || []) {
      if (p.inlineData?.data) {
        this.lastModelAt = this.lastActivity = Date.now();
        if (!this.hushed && this.dismissTimer == null) this.play(p.inlineData.data);
      }
    }
    if (sc.outputTranscription?.text) {
      const chunk: string = sc.outputTranscription.text;
      this.replyText += /[.!?…]$/.test(this.replyText) && /^\p{L}/u.test(chunk) ? " " + chunk : chunk;
      this.lastActivity = Date.now();
      this.ui({ phase: "speaking", transcript: this.userText.trim(), partial: "", reply: this.replyText.trim() });
    }
    if (sc.turnComplete) {
      this.hushed = false;
      this.lastModelAt = Date.now();
      if (this.after) this.afterTurnDone = true;
      this.finishTurn();
      this.lastActivity = Date.now();
    }
  }

  private finishTurn() {
    const u = this.userText.trim();
    const r = this.replyText.trim();
    if (u) this.lines.push(`Lui/elle : ${u}`);
    if (r) this.lines.push(`Voix : ${r}`);
    if (u || r) this.hooks.pushHistory({ role: "user", text: u }, { role: "assistant", text: r });
    this.userText = "";
    this.replyText = "";
  }

  /** He wants it to stop: cut the voice, close the conversation screen, say "D'accord" with the local voice. */
  private dismiss(said: string) {
    if (this.stopped) return;
    logger.info("live: dismissed", said.slice(0, 80));
    this.hushed = true;
    this.flushPlayback();
    this.after = null;
    this.finishTurn();
    const fr = langOf(getState().settings.language) === "fr";
    this.hooks.closeAssistant();
    window.setTimeout(() => void safeNative(() => PortalNative.speak({ text: fr ? "D'accord." : "Okay.", language: fr ? "fr" : "en" }), { engine: "none" }), 150);
  }

  /** Stop talking now (stop word or a tap on the screen); the conversation stays open. */
  hush(why: string) {
    if (!this.playing() && !this.hushed) return;
    logger.info("live: hush", why);
    this.hushed = true;
    this.flushPlayback();
    this.lastModelAt = this.lastActivity = Date.now();
    this.ui({ phase: "listening", partial: "" });
  }

  private async onTool(fc: { id: string; name: string; args?: Record<string, unknown> }) {
    logger.info("live: tool", fc.name, JSON.stringify(fc.args || {}).slice(0, 200));
    this.lastModelAt = this.lastActivity = Date.now();
    if (fc.name === "end_conversation") {
      this.send({ toolResponse: { functionResponses: [{ id: fc.id, name: fc.name, response: { result: "ok" } }] } });
      this.arm(() => this.hooks.closeAssistant());
      return;
    }
    if (fc.name !== "ask_claude") {
      this.send({ toolResponse: { functionResponses: [{ id: fc.id, name: fc.name, response: { error: "unknown tool" } }] } });
      return;
    }
    const request = String(fc.args?.request || this.userText || "").trim();
    this.toolBusy = true;
    this.ui({ phase: "thinking", transcript: (this.userText || request).trim(), partial: "" });
    let result: string;
    try {
      const form = new FormData();
      form.append("text", request);
      form.append("recent", [...this.lines, this.userText ? `Lui/elle : ${this.userText.trim()}` : ""].filter(Boolean).join("\n"));
      form.append("context", JSON.stringify(this.hooks.buildContext()));
      form.append("wantAudio", "false");
      const res: AssistantResponse = await hub.assistant(form);
      if (this.stopped) return;
      const actions = res.actions || [];
      const card = actions.find((a) => a.type === "show_card") as { card: Card } | undefined;
      if (card) this.ui({ card: card.card });
      const callAction = actions.find((a) => a.type === "start_call" || a.type === "answer_call" || a.type === "end_call");
      for (const a of actions) if (a !== callAction) this.hooks.runAction(a);
      if (callAction) {
        // Say it, then leave the conversation for the call screen.
        this.arm(() => {
          this.stop("call");
          setState({ assistant: null });
          this.hooks.runAction(callAction);
        });
      }
      result = res.reply || "C'est fait.";
    } catch (e) {
      logger.warn("live: ask_claude failed", String(e));
      result = "ERROR: the assistant could not be reached. Say sorry briefly and suggest trying again in a moment. Do not pretend it was done.";
    }
    this.toolBusy = false;
    this.lastActivity = Date.now();
    this.send({ toolResponse: { functionResponses: [{ id: fc.id, name: fc.name, response: { result } }] } });
  }

  private arm(f: () => void) {
    this.after = f;
    this.afterAt = Date.now();
    this.afterTurnDone = false;
  }

  private tick() {
    if (this.stopped) return;
    const now = Date.now();
    // Run it once the model has finished its last turn and the audio has been played (or after 8 s of nothing).
    if (this.after && !this.playing() && (this.afterTurnDone || now - Math.max(this.afterAt, this.lastActivity) > 8000)) {
      const f = this.after;
      this.after = null;
      window.setTimeout(f, 400);
      return;
    }
    if (this.toolBusy || this.playing()) return;
    // Only background speech (TV, radio, people talking among themselves) and the model has said nothing for 25 s:
    // it is not talking to us → close.
    if (this.heardSpeech && now - this.lastModelAt > CHATTER_MS) {
      logger.info("live: idle close (background speech only)", Math.round((now - this.started) / 1000) + " s");
      this.hooks.closeAssistant();
      return;
    }
    if (this.userText) return;
    const idle = now - this.lastActivity;
    if ((!this.heardSpeech && idle > NO_SPEECH_MS) || (this.heardSpeech && idle > IDLE_MS) || now - this.started > MAX_MS) {
      logger.info("live: idle close", Math.round((now - this.started) / 1000) + " s", "interruptions", this.interruptions, "mic frames", this.micFrames, "peak", this.micPeak);
      this.hooks.closeAssistant();
    }
    // Back to "listening" (keeping the reply and card on screen) once the answer has been said.
    const a = getState().assistant;
    if (a && a.phase === "speaking" && !this.playing()) this.ui({ phase: "listening", partial: "" });
  }

  say(text: string) {
    this.heardSpeech = true;
    this.lastActivity = Date.now();
    this.userText = text;
    this.send({ realtimeInput: { text } });
  }

  stop(reason: string) {
    if (this.stopped) return;
    this.stopped = true;
    if (active === this) active = null;
    if (this.ticker != null) clearInterval(this.ticker);
    this.flushPlayback();
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.inCtx?.close().catch(() => undefined);
    void this.outCtx?.close().catch(() => undefined);
    logger.info("live: stop", reason, Math.round((Date.now() - this.started) / 1000) + " s");
    void safeNative(() => PortalNative.resumeVoice(), undefined);
  }
}
