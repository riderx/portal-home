// Voice policy (web layer): which models, which wake mode, when to (re)configure native.
// The model registry lives here so it can change with a Capgo bundle, without a new APK.
import { langOf } from "./i18n";
import { logger } from "./logger";
import { PortalNative, safeNative, type ModelSpec, type VoiceConfig } from "./native";
import { getState, setState } from "./store";

const GH = "https://github.com/k2-fsa/sherpa-onnx/releases/download";

export const MODELS: ModelSpec[] = [
  {
    id: "kws-en-gigaspeech",
    kind: "kws",
    lang: "en",
    sizeMb: 18,
    url: `${GH}/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2`,
    files: {
      encoder: "encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx",
      decoder: "decoder-epoch-12-avg-2-chunk-16-left-64.onnx",
      joiner: "joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx",
      tokens: "tokens.txt",
      bpe: "bpe.model",
    },
  },
  {
    id: "tts-fr-siwis",
    kind: "tts",
    lang: "fr",
    sizeMb: 67,
    url: `${GH}/tts-models/vits-piper-fr_FR-siwis-medium.tar.bz2`,
    files: { model: "fr_FR-siwis-medium.onnx", tokens: "tokens.txt", dataDir: "espeak-ng-data" },
  },
  {
    id: "tts-en-amy",
    kind: "tts",
    lang: "en",
    sizeMb: 67,
    url: `${GH}/tts-models/vits-piper-en_US-amy-medium.tar.bz2`,
    files: { model: "en_US-amy-medium.onnx", tokens: "tokens.txt", dataDir: "espeak-ng-data" },
  },
  {
    id: "asr-en-20m",
    kind: "asr",
    lang: "en",
    sizeMb: 128,
    url: `${GH}/asr-models/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17.tar.bz2`,
    files: { encoder: "encoder-epoch-99-avg-1.int8.onnx", decoder: "decoder-epoch-99-avg-1.onnx", joiner: "joiner-epoch-99-avg-1.int8.onnx", tokens: "tokens.txt" },
  },
  {
    // Lighter French alternative (57 MB, ~2.5x less CPU); select with settings.voiceModels.asr = "asr-fr-kroko".
    id: "asr-fr-kroko",
    kind: "asr",
    lang: "fr",
    sizeMb: 57,
    url: `${GH}/asr-models/sherpa-onnx-streaming-zipformer-fr-kroko-2025-08-06.tar.bz2`,
    files: { encoder: "encoder.onnx", decoder: "decoder.onnx", joiner: "joiner.onnx", tokens: "tokens.txt" },
  },
  {
    id: "asr-fr-2023",
    kind: "asr",
    lang: "fr",
    sizeMb: 398,
    url: `${GH}/asr-models/sherpa-onnx-streaming-zipformer-fr-2023-04-14.tar.bz2`,
    files: {
      encoder: "encoder-epoch-29-avg-9-with-averaged-model.int8.onnx",
      decoder: "decoder-epoch-29-avg-9-with-averaged-model.onnx",
      joiner: "joiner-epoch-29-avg-9-with-averaged-model.int8.onnx",
      tokens: "tokens.txt",
    },
  },
  {
    id: "asr-parakeet-v3",
    kind: "asrOffline",
    lang: "multi",
    sizeMb: 487,
    minFreeRamMb: 1200,
    modelType: "nemo_transducer",
    url: `${GH}/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2`,
    files: { encoder: "encoder.int8.onnx", decoder: "decoder.int8.onnx", joiner: "joiner.int8.onnx", tokens: "tokens.txt" },
  },
];

export function voiceConfig(): VoiceConfig {
  const s = getState().settings;
  const lang = langOf(s.language);
  const o = s.voiceModels || {};
  const fr = lang === "fr";
  const wakeWord = (s.wakeWord || (fr ? "bonjour portail" : "hey portal")).toLowerCase().trim();
  // French: no French KWS model exists and the English one cannot hear French (tested), so we
  // run the French streaming ASR continuously and fuzzy-match the phrase (wakeMode "asr").
  const wakeMode: "kws" | "asr" = fr ? "asr" : "kws";
  const aliases = s.wakeAliases && s.wakeAliases.length ? s.wakeAliases : fr ? defaultFrenchAliases(wakeWord) : [];
  const cfg: VoiceConfig = {
    language: lang,
    wakeWord,
    wakeAliases: aliases,
    wakeMode,
    kwsModel: wakeMode === "kws" ? o.kws || "kws-en-gigaspeech" : null,
    // French default: kroko (57 MB, ~2.5x less CPU). asr-fr-2023 needs ~1.3 GB free to download+extract,
    // more than a Portal Mini has (~0.9-1.6 GB); opt in with settings.voiceModels.asr = "asr-fr-2023".
    asrModel: o.asr || (fr ? "asr-fr-kroko" : "asr-en-20m"),
    asrOfflineModel: s.highAccuracyStt ? o.asrOffline || "asr-parakeet-v3" : null,
    ttsModel: o.tts || (fr ? "tts-fr-siwis" : "tts-en-amy"),
    highAccuracyStt: !!s.highAccuracyStt,
    maxUtteranceSec: 12,
    kwsThreshold: 0.2,
    kwsScore: 1.5,
    models: MODELS,
  };
  return cfg;
}

function defaultFrenchAliases(w: string): string[] {
  if (w === "bonjour portail") return ["bonjour portail", "bonjour portal", "bonjour porte ail", "bonjour portails", "bon jour portail"];
  return [w];
}

let lastKey = "";

/** Push config to native when settings that matter change. Safe to call often. */
export async function syncVoice(force = false) {
  const cfg = voiceConfig();
  const key = JSON.stringify([cfg.language, cfg.wakeWord, cfg.wakeAliases, cfg.wakeMode, cfg.kwsModel, cfg.asrModel, cfg.asrOfflineModel, cfg.ttsModel, cfg.highAccuracyStt]);
  if (!force && key === lastKey) return;
  lastKey = key;
  try {
    await PortalNative.configureVoice(cfg);
    await PortalNative.startVoice();
    await PortalNative.downloadModels({});
  } catch (e) {
    logger.warn("voice config failed", String(e));
  }
  void refreshVoiceStatus();
}

let lastVoiceErr = "";
export async function refreshVoiceStatus() {
  const st = await safeNative(() => PortalNative.getVoiceStatus(), null);
  if (st) {
    setState({ voice: st });
    if (st.wake === "error" || st.stt === "error" || st.tts === "error") {
      const key = `${st.wake}|${st.stt}|${st.tts}|${st.lastError || ""}`;
      if (key !== lastVoiceErr) {
        lastVoiceErr = key;
        logger.error("voice engine error", key);
      }
    } else {
      lastVoiceErr = "";
    }
  }
}

export function wakeReady(): boolean {
  const v = getState().voice;
  return !!v && v.wake === "ready";
}
