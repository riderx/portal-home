// Hardware controls the Meta Portal had, rebuilt for Portal Home:
// - volume keys → our volume bar on screen (native moves every sound stream together),
// - camera/mic privacy switch (top of the frame) → status on screen, and a warning with an arrow to the
//   switch when a call or the voice needs what is switched off,
// - Quick Controls: swipe up from the bottom edge (volume, brightness, Wi-Fi, settings, home).
import { logger } from "./logger";
import { PortalNative, safeNative } from "./native";
import { getState, setState, type HwState } from "./store";

const patch = (p: Partial<HwState>) => setState((s) => ({ hw: { ...s.hw, ...p } }));

/**
 * The firmware's PRIVACY_CHANGE extras are not documented: read the common shapes, keep the raw extras in
 * the logs so the mapping can be checked on the real device.
 */
export function readPrivacy(ex: Record<string, unknown>): { cam: boolean; mic: boolean } | null {
  let cam: boolean | null = null;
  let mic: boolean | null = null;
  const truthy = (v: unknown) => v === true || v === 1 || /^(true|1|on|enabled?|yes|active)$/i.test(String(v));
  for (const [k, v] of Object.entries(ex)) {
    const key = k.toLowerCase();
    const offWord = /(mute|off|privacy|private|disabled?|block|cover|shutter)/.test(key);
    const val = offWord ? truthy(v) : !truthy(v); // "mic_muted: true" vs "mic_enabled: false"
    if (/(mic|audio)/.test(key)) mic = val;
    else if (/(cam|video|shutter)/.test(key)) cam = val;
    else if (/(privacy|state|mode|status)/.test(key)) {
      // One value for both: 0 = everything on; 1 = camera off; 2+ / "full" = camera and mic off.
      const n = Number(v);
      if (!Number.isNaN(n) && typeof v !== "boolean") {
        cam = n >= 1;
        mic = n >= 2;
      } else if (typeof v === "boolean") {
        cam = mic = v;
      } else {
        const t = String(v).toLowerCase();
        cam = /(cam|video|full|all|both|on|private)/.test(t) && !/^(off|none|public)$/.test(t);
        mic = /(mic|audio|full|all|both)/.test(t);
      }
    }
  }
  if (cam == null && mic == null) return null;
  return { cam: !!cam, mic: !!mic };
}

function applyPrivacy(e: { available?: boolean; extras?: Record<string, unknown> } | null, source: string) {
  if (!e || !e.available) return;
  const ex = e.extras || {};
  const r = readPrivacy(ex);
  logger.info("privacy switch", source, JSON.stringify(ex), r ? JSON.stringify(r) : "unknown");
  if (!r) return;
  const prev = getState().hw;
  patch({ camOff: r.cam, micOff: r.mic, privacyKnown: true });
  // Switched back on: the warning goes away. Switched off: say it on screen for a few seconds.
  if (!r.cam && !r.mic) patch({ hint: null });
  else if (source === "change" && (r.cam !== prev.camOff || r.mic !== prev.micOff))
    showHint(r.mic && r.cam ? "both" : r.mic ? "mic" : "camera", "switched");
}

let hintTimer: number | null = null;
function showHint(what: "mic" | "camera" | "both", reason: string, ms = 12000) {
  patch({ hint: { what, reason, at: Date.now() } });
  if (hintTimer != null) clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => patch({ hint: null }), ms);
}

/**
 * Something is about to use the mic and/or camera (a call, the voice). If the privacy switch has turned it
 * off, show it on screen with an arrow to the switch. Returns false when something needed is off.
 */
export function needMedia(what: "mic" | "camera" | "both", reason: string): boolean {
  const hw = getState().hw;
  const micOff = (what === "mic" || what === "both") && hw.micOff;
  const camOff = (what === "camera" || what === "both") && hw.camOff;
  if (!micOff && !camOff) return true;
  showHint(micOff && camOff ? "both" : micOff ? "mic" : "camera", reason, 20000);
  return false;
}

let volTimer: number | null = null;
export function showVolume(level: number) {
  patch({ volume: level, volumeAt: Date.now() });
  if (volTimer != null) clearTimeout(volTimer);
  volTimer = window.setTimeout(() => patch({ volume: null }), 2200);
}

export function openQuick(open = true) {
  patch({ quick: open });
}

export function wireHardware() {
  void PortalNative.addListener("volumeKey", (e: { level: number }) => showVolume(e.level));
  void PortalNative.addListener("privacy", (e) => applyPrivacy(e, "change"));
  if (PortalNative.getPrivacy) void safeNative(() => PortalNative.getPrivacy!(), null).then((e) => applyPrivacy(e, "boot"));

  // Swipe up from the bottom edge → Quick Controls (like Meta's Portal).
  let startY = -1;
  let startX = 0;
  window.addEventListener(
    "touchstart",
    (e) => {
      const t = e.touches[0];
      startY = t && t.clientY > window.innerHeight - 48 ? t.clientY : -1;
      startX = t ? t.clientX : 0;
    },
    { passive: true },
  );
  window.addEventListener(
    "touchmove",
    (e) => {
      const t = e.touches[0];
      if (startY < 0 || !t) return;
      if (startY - t.clientY > 60 && Math.abs(t.clientX - startX) < 120) {
        startY = -1;
        const s = getState();
        if (!s.call && !s.incoming) openQuick(true);
      }
    },
    { passive: true },
  );
}
