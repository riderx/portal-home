// Typed wrapper around the Kotlin "PortalNative" plugin (android/app/src/main/java/app/portalhome/plugin).
// The native side is deliberately small and generic; all policy lives in the web layer.
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { Provisioning } from "../types";

export type VoiceEngineState = "off" | "starting" | "wake" | "listening" | "processing" | "speaking" | "paused" | "error";
export type ModelState = "missing" | "queued" | "downloading" | "extracting" | "ready" | "error";

export interface ModelSpec {
  id: string;
  kind: "kws" | "asr" | "asrOffline" | "tts";
  lang: string;
  url: string; // .tar.bz2 from the sherpa-onnx GitHub releases
  sizeMb: number;
  // Optional explicit file names inside the extracted folder; native auto-detects otherwise.
  files?: Partial<Record<"encoder" | "decoder" | "joiner" | "tokens" | "model" | "dataDir" | "bpe", string>>;
  modelType?: string; // e.g. "nemo_transducer" for Parakeet
  minFreeRamMb?: number;
}

export interface VoiceConfig {
  language: string;
  wakeWord: string;
  wakeAliases: string[];
  /** "kws" = sherpa KeywordSpotter (English); "asr" = continuous streaming ASR + fuzzy phrase match (French). */
  wakeMode: "kws" | "asr";
  kwsModel: string | null;
  asrModel: string | null;
  asrOfflineModel: string | null;
  ttsModel: string | null;
  highAccuracyStt: boolean;
  maxUtteranceSec: number;
  kwsThreshold: number;
  kwsScore: number;
  models: ModelSpec[];
}

export interface VoiceStatus {
  state: VoiceEngineState;
  wake: "ready" | "downloading" | "error" | "missing";
  stt: "ready" | "downloading" | "error" | "missing";
  tts: "ready" | "downloading" | "error" | "fallback" | "missing";
  wakeMode?: string;
  wakeWord?: string;
  micBusy?: boolean;
  lastError?: string | null;
  models: { id: string; kind: string; state: ModelState; progress: number; sizeMb: number; error?: string | null }[];
}

export interface DeviceInfo {
  nativeVersion: number;
  versionName: string;
  versionCode: number;
  android: string;
  sdkInt: number;
  model: string;
  manufacturer: string;
  webViewPackage: string;
  webViewVersion: string;
  totalRamMb: number;
  freeRamMb: number;
  lowRam: boolean;
  battery: number; // 0-100, -1 unknown
  charging: boolean;
  freeStorageMb: number;
  canWriteSettings: boolean;
  canInstallPackages: boolean;
  ignoringBatteryOptimizations: boolean;
  isDefaultHome: boolean;
  uptimeSec: number;
  volume: number;
  brightness: number;
}

export interface TranscriptEvent {
  text: string;
  final?: boolean;
  audioBase64?: string; // WAV 16 kHz mono PCM16 when no local ASR is ready
  engine?: string;
  reason?: "endpoint" | "timeout" | "stopped" | "silence";
  durationMs?: number;
}

export interface PortalNativePlugin {
  getInfo(): Promise<{ nativeVersion: number; versionName: string; versionCode: number }>;
  getProvisioning(): Promise<Provisioning>;
  /** Native 4+: generic toolkit (new features can ship as web bundles). */
  intent?(o: { action?: string; data?: string; package?: string; component?: string; extras?: Record<string, string> }): Promise<void>;
  setting?(o: { namespace?: "system" | "secure" | "global"; key: string; value?: string }): Promise<{ value: string | null }>;
  exec?(o: { cmd: string; timeoutSec?: number }): Promise<{ exit: number; output: string }>;
  listPackages?(): Promise<{ packages: { package: string; version: string; enabled: boolean }[] }>;
  screenshot?(o?: { quality?: number }): Promise<{ jpeg: string }>;
  /** Native 3+: open Wi-Fi / system settings. */
  openSettings?(o: { what: "wifi" | "all" | "bluetooth" | "sound" | "display" }): Promise<void>;
  /** Native 2+: Wi-Fi positioning through Google (key in device prefs). */
  wifiLocate?(): Promise<{ lat: number; lon: number; accuracy: number; aps: number }>;
  setProvisioning(p: Provisioning): Promise<void>;
  setKeepScreenOn(o: { on: boolean }): Promise<void>;
  wakeScreen(o?: { seconds?: number }): Promise<void>;
  setVolume(o: { level: number }): Promise<{ level: number }>;
  /** Native 6: current media volume / screen brightness, 0–100. */
  getLevels?(): Promise<{ volume: number; brightness: number }>;
  /** Native 6: last camera/mic privacy switch broadcast (android.intent.action.PRIVACY_CHANGE). */
  getPrivacy?(): Promise<{ available?: boolean; extras?: Record<string, unknown> }>;
  /** level 0-100, -1 = system control. persist also writes the system setting (needs WRITE_SETTINGS). */
  setBrightness(o: { level: number; persist?: boolean }): Promise<{ system: boolean }>;
  getDeviceInfo(): Promise<DeviceInfo>;
  restartApp(): Promise<void>;
  installApk(o: { url: string }): Promise<{ status: string }>;
  ensurePermissions(): Promise<{ camera: boolean; microphone: boolean; notifications: boolean }>;
  // voice
  configureVoice(c: VoiceConfig): Promise<void>;
  setWakeWord(o: { phrase: string; aliases?: string[]; language?: string }): Promise<void>;
  startVoice(): Promise<void>;
  stopVoice(): Promise<void>;
  restartVoice(): Promise<void>;
  startListening(o?: { maxSec?: number }): Promise<void>;
  stopListening(): Promise<void>;
  pauseVoice(): Promise<void>;
  resumeVoice(): Promise<void>;
  speak(o: { text: string; language?: string; speed?: number }): Promise<{ engine: string }>;
  stopSpeaking(): Promise<void>;
  getVoiceStatus(): Promise<VoiceStatus>;
  downloadModels(o?: { ids?: string[] }): Promise<void>;
  addListener(
    event:
      | "wake"
      | "partialTranscript"
      | "finalTranscript"
      | "voiceState"
      | "voiceStatus"
      | "systemMenu"
      | "modelProgress"
      | "backButton"
      | "apkStatus"
      | "provisioning"
      | "privacy"
      | "volumeKey",
    cb: (data: any) => void,
  ): Promise<PluginListenerHandle>;
}

export const isNative = Capacitor.isNativePlatform();

// Browser fallback: lets the UI run on a desktop for development. Mock mode swaps in a richer fake.
const webFallback: PortalNativePlugin = {
  async getInfo() {
    return { nativeVersion: 0, versionName: "web", versionCode: 0 };
  },
  async getProvisioning() {
    try {
      return JSON.parse(localStorage.getItem("ph.provisioning") || "null") || { hubUrl: null, deviceToken: null };
    } catch {
      return { hubUrl: null, deviceToken: null };
    }
  },
  async setProvisioning(p) {
    try {
      localStorage.setItem("ph.provisioning", JSON.stringify(p));
    } catch {
      /* ignore */
    }
  },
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
      nativeVersion: 0, versionName: "web", versionCode: 0, android: "-", sdkInt: 0, model: navigator.platform, manufacturer: "browser",
      webViewPackage: "browser", webViewVersion: chromeVersion(), totalRamMb: 0, freeRamMb: 0, lowRam: false, battery: -1, charging: false,
      freeStorageMb: 0, canWriteSettings: false, canInstallPackages: false, ignoringBatteryOptimizations: false, isDefaultHome: false,
      uptimeSec: Math.round(performance.now() / 1000), volume: 70, brightness: -1,
    };
  },
  async restartApp() {
    location.reload();
  },
  async installApk() {
    return { status: "unsupported" };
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
    throw new Error("voice not available in browser");
  },
  async stopListening() {},
  async pauseVoice() {},
  async resumeVoice() {},
  async speak(o) {
    // Browser dev: use speechSynthesis when present.
    const synth: SpeechSynthesis | undefined = (window as any).speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") return { engine: "none" };
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(o.text);
      u.lang = o.language === "en" ? "en-US" : "fr-FR";
      u.onend = () => resolve({ engine: "web" });
      u.onerror = () => resolve({ engine: "web" });
      synth.speak(u);
    });
  },
  async stopSpeaking() {
    (window as any).speechSynthesis?.cancel();
  },
  async getVoiceStatus() {
    return { state: "off", wake: "missing", stt: "missing", tts: "fallback", models: [] };
  },
  async downloadModels() {},
  async addListener() {
    return { remove: async () => {} };
  },
};

let impl: PortalNativePlugin = isNative ? registerPlugin<PortalNativePlugin>("PortalNative") : webFallback;

export function setNativeImpl(p: PortalNativePlugin) {
  impl = p;
}

/** Always go through this proxy so mock mode can swap the implementation at boot. */
export const PortalNative: PortalNativePlugin = new Proxy({} as PortalNativePlugin, {
  get(_t, prop: string) {
    const v = (impl as any)[prop];
    return typeof v === "function" ? v.bind(impl) : v;
  },
});

/** Call a native method, never throw (logs instead). */
export async function safeNative<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    console.warn("[native]", e);
    return fallback;
  }
}

export function chromeVersion(): string {
  const m = /Chrome\/([\d.]+)/.exec(navigator.userAgent);
  return m ? m[1] : "unknown";
}
