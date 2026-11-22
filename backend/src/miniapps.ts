// Mini-apps: small persistent tools the assistant creates by voice ("crée une liste de courses",
// "suis ma tension"), stored in D1 and shown as cards (so they always respect the readable card rules).
import type { Env } from "./env";
import { newId } from "./util";

export type MiniKind = "list" | "tracker" | "counter" | "note";
export interface MiniApp {
  id: string;
  name: string;
  kind: MiniKind;
  description: string | null;
  unit: string | null;
  data: MiniData;
  updated_at: number;
}
interface MiniData {
  items?: { text: string; done: boolean }[]; // list
  entries?: { at: number; value: number; note: string | null }[]; // tracker
  counts?: Record<string, number>; // counter: day (YYYY-MM-DD) → count
  text?: string; // note
}

const fold = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

export async function listApps(env: Env): Promise<MiniApp[]> {
  const { results } = await env.DB.prepare("SELECT id,name,kind,description,unit,data,updated_at FROM mini_apps ORDER BY updated_at DESC").all<
    Omit<MiniApp, "data"> & { data: string }
  >();
  return results.map((r) => ({ ...r, data: JSON.parse(r.data || "{}") as MiniData }));
}

export async function findApp(env: Env, ref: string): Promise<MiniApp | null> {
  const q = fold(ref);
  const apps = await listApps(env);
  return apps.find((a) => a.id === ref) || apps.find((a) => fold(a.name) === q) || apps.find((a) => fold(a.name).includes(q) || q.includes(fold(a.name))) || null;
}

export async function createApp(env: Env, name: string, kind: MiniKind, description: string | null, unit: string | null) {
  const now = Date.now();
  const app: MiniApp = { id: newId("app"), name: name.slice(0, 40), kind, description: description?.slice(0, 200) ?? null, unit: unit?.slice(0, 12) ?? null, data: {}, updated_at: now };
  await env.DB.prepare("INSERT INTO mini_apps(id,name,kind,description,unit,data,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,'{}',?6,?6)")
    .bind(app.id, app.name, kind, app.description, app.unit, now)
    .run();
  return app;
}

async function save(env: Env, app: MiniApp) {
  await env.DB.prepare("UPDATE mini_apps SET data=?1, updated_at=?2 WHERE id=?3").bind(JSON.stringify(app.data), Date.now(), app.id).run();
}

export async function deleteApp(env: Env, id: string) {
  await env.DB.prepare("DELETE FROM mini_apps WHERE id=?1").bind(id).run();
}

const dayKey = (t: number, tz: string) => new Date(t).toLocaleDateString("en-CA", { timeZone: tz });

/** Apply one voice operation. Returns a short result for the model. */
export async function updateApp(env: Env, app: MiniApp, op: string, text: string | null, value: number | null, tz: string): Promise<string> {
  const d = app.data;
  const t = (text ?? "").trim().slice(0, 80);
  const match = (items: { text: string }[]) => items.findIndex((i) => fold(i.text) === fold(t)) >= 0
    ? items.findIndex((i) => fold(i.text) === fold(t))
    : items.findIndex((i) => fold(i.text).includes(fold(t)) || fold(t).includes(fold(i.text)));
  switch (op) {
    case "add_item":
      if (!t) return "No item text.";
      d.items = [...(d.items ?? []), { text: t, done: false }].slice(-40);
      break;
    case "check_item":
    case "uncheck_item":
    case "remove_item": {
      const items = d.items ?? [];
      const i = t ? match(items) : -1;
      if (i < 0) return `No item "${t}" in ${app.name}. Items: ${items.map((x) => x.text).join(", ") || "none"}.`;
      if (op === "remove_item") items.splice(i, 1);
      else items[i].done = op === "check_item";
      d.items = items;
      break;
    }
    case "clear_done":
      d.items = (d.items ?? []).filter((i) => !i.done);
      break;
    case "clear_all":
      d.items = [];
      d.entries = [];
      d.counts = {};
      d.text = "";
      break;
    case "add_entry":
      if (value == null || !Number.isFinite(value)) return "No number given.";
      d.entries = [...(d.entries ?? []), { at: Date.now(), value, note: t || null }].slice(-200);
      break;
    case "increment": {
      const k = dayKey(Date.now(), tz);
      d.counts = { ...(d.counts ?? {}), [k]: (d.counts?.[k] ?? 0) + (value ?? 1) };
      break;
    }
    case "set_text":
      d.text = (text ?? "").slice(0, 600);
      break;
    default:
      return `Unknown operation ${op}.`;
  }
  await save(env, app);
  return `${app.name} updated.`;
}

/** Short state for the model's context. */
export function summary(app: MiniApp, tz: string): string {
  const d = app.data;
  switch (app.kind) {
    case "list": {
      const items = d.items ?? [];
      return `${items.length} items (${items.filter((i) => !i.done).map((i) => i.text).slice(0, 12).join(", ") || "nothing to do"})`;
    }
    case "tracker": {
      const e = d.entries ?? [];
      const last = e.at(-1);
      return `${e.length} entries${last ? `, last ${last.value}${app.unit ? " " + app.unit : ""} on ${new Date(last.at).toLocaleString("fr-FR", { timeZone: tz })}` : ""}`;
    }
    case "counter":
      return `today ${d.counts?.[dayKey(Date.now(), tz)] ?? 0}${app.unit ? " " + app.unit : ""}`;
    case "note":
      return `"${(d.text ?? "").slice(0, 120)}"`;
  }
}

/** The app as a readable card (same rules as show_card). */
export function toCard(app: MiniApp, tz: string) {
  const d = app.data;
  const base = { title: app.name.slice(0, 40), subtitle: app.description?.slice(0, 60) ?? null, items: null, points: null, unit: app.unit, value: null };
  switch (app.kind) {
    case "list": {
      const items = (d.items ?? []).slice(-5).map((i) => ({ label: i.text.slice(0, 40), value: i.done ? "✓" : null, detail: null }));
      return { ...base, kind: "list" as const, items: items.length ? items : [{ label: "(vide)", value: null, detail: null }] };
    }
    case "tracker": {
      const e = (d.entries ?? []).slice(-7);
      if (e.length < 2) {
        const last = e.at(-1);
        return { ...base, kind: "big_number" as const, value: last ? String(last.value) : "—" };
      }
      return {
        ...base,
        kind: "chart" as const,
        points: e.map((x) => ({ label: new Date(x.at).toLocaleDateString("fr-FR", { timeZone: tz, day: "numeric", month: "numeric" }), value: x.value })),
      };
    }
    case "counter":
      return { ...base, kind: "big_number" as const, value: String(d.counts?.[dayKey(Date.now(), tz)] ?? 0), subtitle: base.subtitle ?? "Aujourd'hui" };
    case "note":
      return { ...base, kind: "text" as const, items: [{ label: (d.text || "(vide)").slice(0, 90), value: null, detail: null }] };
  }
}
