// Night mode (OPT-IN, settings.nightMode === true): between nightStart and nightEnd show only a dim clock.
// Off by default: the family wants the screen always on and bright, and a dim clock confused everyone
// ("I see the time and I don't know how to bring the screen back").
// Touch, wake word, incoming call or reminder wakes the normal UI temporarily (nightWokenUntil).
import { PortalNative, safeNative } from "./native";
import { getState, setState } from "./store";
import { inWindow, zonedParts } from "./time";

let lastApplied: boolean | null = null;

export function computeNight(now = Date.now()): boolean {
  const s = getState();
  if ((s.settings as { nightMode?: boolean }).nightMode !== true) return false;
  const p = zonedParts(now, s.settings.timezone);
  const inNight = inWindow(p.hour * 60 + p.minute, s.settings.nightStart, s.settings.nightEnd);
  if (!inNight) return false;
  if (now < s.nightWokenUntil) return false;
  if (s.incoming || s.call || s.reminderAlert || s.assistant || s.message) return false;
  if (s.screen === "admin" || s.screen === "setup") return false;
  return true;
}

export function tickNight(now = Date.now()) {
  const night = computeNight(now);
  if (night !== getState().night) setState({ night });
  if (night !== lastApplied) {
    lastApplied = night;
    const nb = getState().settings.nightBrightness;
    // -1 = give brightness back to the system setting.
    void safeNative(() => PortalNative.setBrightness({ level: night ? (typeof nb === "number" ? nb : 3) : -1 }), { system: false });
    if (night) setState({ dockVisible: false, screen: "home" });
  }
}

/** A touch during the night shows the normal home screen for one minute. */
export function wakeFromNight(ms = 60000) {
  setState({ nightWokenUntil: Date.now() + ms });
  tickNight();
}
