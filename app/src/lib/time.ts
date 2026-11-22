// Time helpers that respect settings.timezone (falls back to the device zone on old WebViews).

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
}

const WD = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const fmtCache: Record<string, Intl.DateTimeFormat | null> = {};

function formatter(tz: string): Intl.DateTimeFormat | null {
  if (tz in fmtCache) return fmtCache[tz];
  let f: Intl.DateTimeFormat | null = null;
  try {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      weekday: "short",
    } as Intl.DateTimeFormatOptions);
    if (typeof (f as any).formatToParts !== "function") f = null;
  } catch {
    f = null;
  }
  fmtCache[tz] = f;
  return f;
}

export function zonedParts(ms: number, tz: string): ZonedParts {
  const f = tz ? formatter(tz) : null;
  if (f) {
    const o: Record<string, string> = {};
    for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
    const hour = Number(o.hour) % 24; // some engines print "24" at midnight
    return {
      year: Number(o.year),
      month: Number(o.month),
      day: Number(o.day),
      hour,
      minute: Number(o.minute),
      second: Number(o.second),
      weekday: (o.weekday || "Mon").slice(0, 3).toLowerCase() as ZonedParts["weekday"],
    };
  }
  const d = new Date(ms);
  return {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    hour: d.getHours(),
    minute: d.getMinutes(),
    second: d.getSeconds(),
    weekday: WD[d.getDay()],
  };
}

const pad = (n: number) => (n < 10 ? "0" + n : "" + n);

export function hhmm(p: { hour: number; minute: number }) {
  return pad(p.hour) + ":" + pad(p.minute);
}

export function dateKey(p: ZonedParts) {
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function minutesOf(s: string): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(s || "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

/** Offset of tz from UTC in minutes at instant ms (e.g. +60 for Paris in winter). */
export function tzOffsetMinutes(ms: number, tz: string): number {
  const p = zonedParts(ms, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
}

/** ISO 8601 local time with offset, e.g. 2026-11-22T08:15:00+01:00 */
export function localIso(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  const off = tzOffsetMinutes(ms, tz);
  const sign = off >= 0 ? "+" : "-";
  const a = Math.abs(off);
  return `${dateKey(p)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

export function inWindow(nowMin: number, startS: string, endS: string): boolean {
  const s = minutesOf(startS);
  const e = minutesOf(endS);
  if (s < 0 || e < 0 || s === e) return false;
  return s < e ? nowMin >= s && nowMin < e : nowMin >= s || nowMin < e;
}

export function formatDate(ms: number, tz: string, loc: string): string {
  try {
    const s = new Intl.DateTimeFormat(loc, { timeZone: tz || undefined, weekday: "long", day: "numeric", month: "long" }).format(new Date(ms));
    return s.charAt(0).toUpperCase() + s.slice(1);
  } catch {
    return new Date(ms).toDateString();
  }
}

export function formatDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${pad(s)}`;
}
