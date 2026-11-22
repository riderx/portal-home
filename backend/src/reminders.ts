import type { Env } from "./env";
import { newId } from "./util";

export interface Reminder {
  id: string;
  time: string;
  days: string;
  text: string;
}

const DAYS = new Set(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);

export function normalizeDays(days: string | undefined): string {
  if (!days || days === "daily") return "daily";
  const alias: Record<string, string> = { weekdays: "mon,tue,wed,thu,fri", weekends: "sat,sun", weekend: "sat,sun" };
  days = alias[days.toLowerCase().trim()] ?? days;
  const list = days
    .toLowerCase()
    .split(/[\s,]+/)
    .map((d) => d.slice(0, 3))
    .filter((d) => DAYS.has(d));
  return list.length ? [...new Set(list)].join(",") : "daily";
}

export async function listReminders(env: Env): Promise<Reminder[]> {
  const { results } = await env.DB.prepare("SELECT id,time,days,text FROM reminders ORDER BY time").all<Reminder>();
  return results;
}

export async function addReminder(env: Env, r: { time: string; days?: string; text: string; createdBy?: string }) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) throw new Error("time must be HH:MM (24h)");
  const reminder: Reminder = { id: newId("r"), time: r.time, days: normalizeDays(r.days), text: r.text.slice(0, 300) };
  await env.DB.prepare("INSERT INTO reminders(id,time,days,text,created_by,created_at) VALUES(?1,?2,?3,?4,?5,?6)")
    .bind(reminder.id, reminder.time, reminder.days, reminder.text, r.createdBy ?? null, Date.now())
    .run();
  return reminder;
}

export async function deleteReminder(env: Env, id: string | undefined): Promise<boolean> {
  if (!id) return false;
  const res = await env.DB.prepare("DELETE FROM reminders WHERE id=?1").bind(id).run();
  return (res.meta.changes ?? 0) > 0;
}
