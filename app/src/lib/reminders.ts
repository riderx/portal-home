// Reminder scheduling (matches days + settings.timezone), full-screen alert, spoken repeat every 5 min.
import type { Reminder } from "../types";
import { langOf, t } from "./i18n";
import { loadJSON, saveJSON } from "./cache";
import { PortalNative, safeNative } from "./native";
import { playChime } from "./sounds";
import { startCheckIn } from "./assistant";
import { getState, setState } from "./store";
import { dateKey, minutesOf, zonedParts, type ZonedParts } from "./time";

const K_FIRED = "ph.reminders.fired.v1";
const REPEAT_MS = 5 * 60000;
const MAX_SPOKEN = 4; // first time + 3 repeats, then the card just stays
const CATCH_UP_MIN = 10; // boot a few minutes late? still show it

let fired: Record<string, number> = loadJSON(K_FIRED) || {};
let repeatTimer: number | null = null;
let spokenCount = 0;
let queue: Reminder[] = [];

/** days: daily | weekdays | weekends | "mon,wed" | "once:YYYY-MM-DD" (one-time; needs the date). */
export function matchesDay(days: string, wd: ZonedParts["weekday"], date?: string): boolean {
  const d = (days || "daily").toLowerCase().trim();
  if (d.startsWith("once:")) return !!date && d.slice(5) === date;
  if (d === "daily" || d === "") return true;
  if (d === "weekdays") return !["sat", "sun"].includes(wd);
  if (d === "weekends") return ["sat", "sun"].includes(wd);
  return d
    .split(/[\s,]+/)
    .map((x) => x.slice(0, 3))
    .includes(wd);
}

export function daysLabel(days: string): string {
  const d = (days || "daily").toLowerCase();
  const L = t();
  if (d.startsWith("once:")) {
    const dt = new Date(d.slice(5) + "T12:00:00");
    const today = new Date();
    return dt.toDateString() === today.toDateString() ? "Aujourd'hui" : dt.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  }
  if (d === "daily") return L.everyDay;
  if (d === "mon,tue,wed,thu,fri" || d === "weekdays") return L.weekdays;
  if (d === "sat,sun" || d === "weekends") return L.weekends;
  return d
    .split(",")
    .map((x) => L.days[x.slice(0, 3)] || x)
    .join(", ");
}

/** Next upcoming reminder (today or later in the week), for the list screen. */
export function nextReminderId(list: Reminder[], now: number, tz: string): string | null {
  const p = zonedParts(now, tz);
  const nowMin = p.hour * 60 + p.minute;
  const order = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
  const todayIdx = order.indexOf(p.weekday);
  let best: { id: string; delta: number } | null = null;
  for (const r of list) {
    const m = minutesOf(r.time);
    if (m < 0) continue;
    for (let k = 0; k < 8; k++) {
      const wd = order[(todayIdx + k) % 7];
      if (!matchesDay(r.days, wd)) continue;
      const delta = k * 1440 + m - nowMin;
      if (delta < 0) continue;
      if (!best || delta < best.delta) best = { id: r.id, delta };
      break;
    }
  }
  return best ? best.id : null;
}

function firedKey(r: Reminder, p: ZonedParts) {
  return `${r.id}@${dateKey(p)}@${r.time}`;
}

export function tickReminders(now = Date.now()) {
  const s = getState();
  const p = zonedParts(now, s.settings.timezone);
  const nowMin = p.hour * 60 + p.minute;
  for (const r of s.reminders) {
    const m = minutesOf(r.time);
    const ymd = `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
    if (m < 0 || !matchesDay(r.days, p.weekday, ymd)) continue;
    if (nowMin < m || nowMin - m > CATCH_UP_MIN) continue;
    const k = firedKey(r, p);
    if (fired[k]) continue;
    fired[k] = now;
    queue.push(r);
  }
  // prune old keys (keep 3 days)
  for (const k of Object.keys(fired)) if (now - fired[k] > 3 * 86400000) delete fired[k];
  saveJSON(K_FIRED, fired);
  maybeShowNext();
}

/** Show queued reminders when nothing more important is on screen. */
export function maybeShowNext() {
  const s = getState();
  if (s.reminderAlert || s.assistant || !queue.length) return; // one conversation at a time
  if (s.incoming || (s.call && s.call.phase !== "ended")) return; // wait until the call ends
  const r = queue.shift()!;
  showReminder(r);
}

/**
 * A reminder is due: the Portal asks him itself ("avez-vous pris votre comprimé ?") and listens to the answer.
 * No answer → ask again 10 min later (3 tries; the hub knows the attempt number and alerts the family when
 * it matters). Without network → the plain reminder screen with spoken repeats.
 */
const CHECKIN_RETRY_MS = 10 * 60000;
const CHECKIN_TRIES = 3;

export function showReminder(r: Reminder, attempt = 0) {
  if (!getState().online) return showReminderScreen(r);
  void safeNative(() => PortalNative.wakeScreen({ seconds: 120 }), undefined);
  setState({ nightWokenUntil: Date.now() + 10 * 60000 });
  void (async () => {
    await playChime();
    const ok = await startCheckIn({ type: "reminder", text: r.text, time: r.time, repeat: attempt }, (answered) => {
      if (!answered && attempt + 1 < CHECKIN_TRIES) {
        if (repeatTimer != null) clearTimeout(repeatTimer);
        repeatTimer = window.setTimeout(() => showReminder(r, attempt + 1), CHECKIN_RETRY_MS);
      }
      setTimeout(maybeShowNext, 800);
    });
    if (!ok) showReminderScreen(r);
  })();
}

function showReminderScreen(r: Reminder) {
  setState({ reminderAlert: { reminder: r, firedAt: Date.now() }, assistant: null, nightWokenUntil: Date.now() + 10 * 60000, dockVisible: false });
  spokenCount = 0;
  void safeNative(() => PortalNative.wakeScreen({ seconds: 60 }), undefined);
  void announce(r);
}

async function announce(r: Reminder) {
  const s = getState();
  if (!s.reminderAlert || s.reminderAlert.reminder.id !== r.id) return;
  if (s.call && s.call.phase !== "ended") {
    scheduleRepeat(r);
    return;
  }
  spokenCount++;
  await playChime();
  const cur = getState().reminderAlert;
  if (!cur || cur.reminder.id !== r.id) return;
  await safeNative(() => PortalNative.speak({ text: t().reminderSpoken(r.text), language: langOf(s.settings.language) }), { engine: "none" });
  if (spokenCount < MAX_SPOKEN) scheduleRepeat(r);
}

function scheduleRepeat(r: Reminder) {
  if (repeatTimer != null) clearTimeout(repeatTimer);
  repeatTimer = window.setTimeout(() => void announce(r), REPEAT_MS);
}

export function acknowledgeReminder() {
  if (repeatTimer != null) clearTimeout(repeatTimer);
  repeatTimer = null;
  void safeNative(() => PortalNative.stopSpeaking(), undefined);
  setState({ reminderAlert: null });
  setTimeout(maybeShowNext, 800);
}

let timer: number | null = null;
export function startReminders() {
  if (timer != null) return;
  tickReminders();
  timer = window.setInterval(() => tickReminders(), 15000);
}
