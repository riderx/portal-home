// Hardware controls the Meta Portal had, rebuilt for Portal Home:
// - volume keys → our volume bar on screen (native moves every sound stream together),
// - camera/mic privacy switch (top-left of the frame in landscape) → status on screen, and a warning with an arrow to the
//   switch when a call or the voice needs what is switched off,
// - Quick Controls: swipe up from the bottom edge (volume, brightness, Wi-Fi, settings, home).
import { logger } from "./logger";
import { PortalNative, safeNative } from "./native";
import { getState, setState, type HwState } from "./store";

const patch = (p: Partial<HwState>) => setState((s) => ({ hw: { ...s.hw, ...p } }));

/**
 * The Portal switch, as read on a Portal Mini:
 * - PRIVACY_CHANGE "…privacystate": "0" = off, "1" = privacy on (camera AND mic off, red LED), "2" = in between
 *   (transition, ignored);
 * - "shutter" (added by the native side from Meta's log): 1 = camera lens covered (middle position, and also
 *   during full privacy).
 */
let privacyMode = 0;
export function readPrivacy(ex: Record<string, unknown>): { cam: boolean; mic: boolean } | null {
  let known = false;
  for (const [k, v] of Object.entries(ex)) {
    if (/privacystate|privacy_mode/i.test(k)) {
      const n = Number(v);
      if (n === 0 || n === 1) privacyMode = n;
      known = true;
    }
  }
  const shutter = Number(ex.shutter) === 1;
  if (!known && ex.shutter == null) return null;
  return { cam: privacyMode === 1 || shutter, mic: privacyMode === 1 };
}

// Moving the slider all the way passes the middle (camera only) first: wait until it settles before saying
// anything, then compare with what it was before the move.
let settleTimer: number | null = null;
let before: { cam: boolean; mic: boolean } | null = null;
function applyPrivacy(e: { available?: boolean; extras?: Record<string, unknown> } | null, source: string) {
  if (!e || !e.available) return;
  const ex = e.extras || {};
  const r = readPrivacy(ex);
  logger.info("privacy switch", source, JSON.stringify(ex), r ? JSON.stringify(r) : "unknown");
  if (!r) return;
  const prev = getState().hw;
  patch({ camOff: r.cam, micOff: r.mic, privacyKnown: true });
  if (source !== "change") return;
  if (!before) before = { cam: prev.camOff, mic: prev.micOff };
  if (settleTimer != null) clearTimeout(settleTimer);
  settleTimer = window.setTimeout(() => {
    settleTimer = null;
    const was = before!;
    before = null;
    const now = getState().hw;
    if (now.camOff === was.cam && now.micOff === was.mic) return;
    if (!now.camOff && !now.micOff) patch({ hint: null });
    // Something switched off: warning with the arrow. Only switched back on: a short "rallumé" note.
    if ((now.camOff && !was.cam) || (now.micOff && !was.mic))
      return showHint(now.micOff && now.camOff ? "both" : now.micOff ? "mic" : "camera", "switched");
    const camOn = was.cam && !now.camOff;
    const micOn = was.mic && !now.micOff;
    showHint(camOn && micOn ? "both" : micOn ? "mic" : "camera", "on", 4000);
  }, 1300);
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
