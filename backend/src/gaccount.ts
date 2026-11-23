// A family member connects a Google account from the dashboard (/compte → Connexions → Google):
// - Contacts (People API, read-only): names, phone numbers, birthdays, photos. Used by the assistant
//   ("quel est le numéro de Lucie ?", "c'est quand l'anniversaire de Paul ?"), birthday notes on the Portal,
//   and missing photos of the family contacts (matched by name).
// - Calendar (read-only): the next 14 days of the calendars shown in that account (appointments on the
//   Portal home screen, and known by the assistant).
// The refresh token is stored encrypted in the home's kv; data is re-synced every 30 min (cron).
import type { Env } from "./env";
import { settings } from "./env";
import { decryptSecret, encryptSecret, sha256 } from "./homes";
import { HttpError } from "./util";

const SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/contacts.readonly",
  "https://www.googleapis.com/auth/calendar.readonly",
];
const CALLBACK = "/oauth/google/callback";

interface Stored {
  rt: string; // encrypted refresh token
  email: string;
  connectedAt: number;
  lastSync?: number;
  error?: string | null;
}
export interface GContact {
  name: string;
  given: string;
  phones: string[];
  emails: string[];
  birthday: string | null; // "MM-DD" or "YYYY-MM-DD"
  photo: string | null;
}
export interface GEvent {
  title: string;
  start: string; // ISO date-time or YYYY-MM-DD (all day)
  end: string;
  allDay: boolean;
  location: string | null;
  calendar: string;
}

async function kvGet<T>(env: Env, key: string): Promise<T | null> {
  const r = await env.DB.prepare("SELECT value FROM kv WHERE key=?1").bind(key).first<{ value: string }>();
  return r ? (JSON.parse(r.value) as T) : null;
}
async function kvSet(env: Env, key: string, v: unknown) {
  await env.DB.prepare("INSERT INTO kv(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=?2").bind(key, JSON.stringify(v)).run();
}
async function kvDel(env: Env, key: string) {
  await env.DB.prepare("DELETE FROM kv WHERE key=?1").bind(key).run();
}

function configured(env: Env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) throw new HttpError(503, "Connexion Google pas encore configurée.");
}

// ---- OAuth ----

/** URL of Google's consent page. `state` = home id + expiry, signed. */
export async function googleStartUrl(env: Env, origin: string) {
  configured(env);
  const home = env.HOME_ID ?? "default";
  const exp = Date.now() + 15 * 60_000;
  const sig = await sha256(`${env.SIGNING_KEY}:google-state:${home}:${exp}`);
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: origin + CALLBACK,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: `${home}.${exp}.${sig}`,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Checks the state of the callback; returns the home id. */
export async function googleStateHome(env: Env, state: string | null): Promise<string> {
  const [home, exp, sig] = (state ?? "").split(".");
  if (!home || !exp || Number(exp) < Date.now() || sig !== (await sha256(`${env.SIGNING_KEY}:google-state:${home}:${exp}`)))
    throw new HttpError(400, "Lien expiré, recommencez depuis la page du compte.");
  return home;
}

/** Callback: exchange the code, keep the refresh token, first sync. `env` is the home's Env. */
export async function googleConnect(env: Env, origin: string, code: string) {
  configured(env);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: origin + CALLBACK,
      grant_type: "authorization_code",
    }),
  });
  const j = (await r.json()) as { refresh_token?: string; access_token?: string; id_token?: string; scope?: string; error_description?: string };
  if (!r.ok || !j.refresh_token || !j.access_token) throw new HttpError(400, `Google: ${j.error_description ?? "connexion refusée"}`);
  let email = "";
  try {
    email = JSON.parse(atob((j.id_token ?? "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email ?? "";
  } catch {
    /* no id token */
  }
  const prev = await kvGet<Stored>(env, "google");
  if (prev) await revoke(env, prev).catch(() => undefined);
  await kvSet(env, "google", { rt: await encryptSecret(env, j.refresh_token), email, connectedAt: Date.now() } satisfies Stored);
  await googleSync(env, origin, j.access_token);
}

async function revoke(env: Env, s: Stored) {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(await decryptSecret(env, s.rt))}`, { method: "POST" });
}

export async function googleDisconnect(env: Env) {
  const s = await kvGet<Stored>(env, "google");
  if (s) await revoke(env, s).catch(() => undefined);
  for (const k of ["google", "google_contacts", "google_events"]) await kvDel(env, k);
}

async function accessToken(env: Env, s: Stored): Promise<string> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: await decryptSecret(env, s.rt),
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      grant_type: "refresh_token",
    }),
  });
  const j = (await r.json()) as { access_token?: string; error?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new Error(j.error === "invalid_grant" ? "Accès Google retiré : reconnectez le compte." : `Google ${r.status} ${j.error ?? ""}`);
  return j.access_token;
}

// ---- sync ----

async function gget<T>(token: string, url: string): Promise<T> {
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`${new URL(url).hostname} ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return (await r.json()) as T;
}

async function fetchContacts(token: string): Promise<GContact[]> {
  type P = {
    names?: { displayName?: string; givenName?: string }[];
    phoneNumbers?: { value?: string; canonicalForm?: string }[];
    emailAddresses?: { value?: string }[];
    birthdays?: { date?: { year?: number; month?: number; day?: number } }[];
    photos?: { url?: string; default?: boolean }[];
  };
  const out: GContact[] = [];
  let page: string | undefined;
  for (let i = 0; i < 5; i++) {
    const q = new URLSearchParams({ personFields: "names,phoneNumbers,emailAddresses,birthdays,photos", pageSize: "1000", sortOrder: "FIRST_NAME_ASCENDING" });
    if (page) q.set("pageToken", page);
    const j = await gget<{ connections?: P[]; nextPageToken?: string }>(token, `https://people.googleapis.com/v1/people/me/connections?${q}`);
    for (const p of j.connections ?? []) {
      const name = p.names?.[0]?.displayName?.trim();
      if (!name) continue;
      const b = p.birthdays?.find((x) => x.date?.month && x.date?.day)?.date;
      const pad = (n: number) => String(n).padStart(2, "0");
      out.push({
        name,
        given: p.names?.[0]?.givenName?.trim() || name.split(" ")[0],
        phones: (p.phoneNumbers ?? []).map((x) => x.canonicalForm || x.value || "").filter(Boolean).slice(0, 3),
        emails: (p.emailAddresses ?? []).map((x) => x.value || "").filter(Boolean).slice(0, 2),
        birthday: b ? `${b.year ? `${b.year}-` : ""}${pad(b.month!)}-${pad(b.day!)}` : null,
        photo: p.photos?.find((x) => x.url && !x.default)?.url ?? null,
      });
    }
    page = j.nextPageToken;
    if (!page) break;
  }
  return out;
}

async function fetchEvents(token: string, tz: string): Promise<GEvent[]> {
  const list = await gget<{ items?: { id: string; summary?: string; summaryOverride?: string; selected?: boolean; accessRole?: string }[] }>(
    token,
    "https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader",
  );
  // The calendars ticked in that Google account (plus the main one), without holidays/birthday feeds.
  const cals = (list.items ?? []).filter((c) => (c.selected || c.id === "primary" || c.accessRole === "owner") && !/#(holiday|contacts)@group\.v\.calendar\.google\.com$/.test(c.id)).slice(0, 10);
  const timeMin = new Date().toISOString();
  const timeMax = new Date(Date.now() + 14 * 86_400_000).toISOString();
  const events: GEvent[] = [];
  for (const c of cals) {
    const q = new URLSearchParams({ timeMin, timeMax, singleEvents: "true", orderBy: "startTime", maxResults: "50", timeZone: tz });
    try {
      const j = await gget<{ items?: { summary?: string; status?: string; location?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string } }[] }>(
        token,
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(c.id)}/events?${q}`,
      );
      for (const e of j.items ?? []) {
        if (e.status === "cancelled" || !e.start) continue;
        events.push({
          title: (e.summary || "(sans titre)").slice(0, 80),
          start: e.start.dateTime ?? e.start.date ?? "",
          end: e.end?.dateTime ?? e.end?.date ?? "",
          allDay: !e.start.dateTime,
          location: e.location?.slice(0, 80) ?? null,
          calendar: (c.summaryOverride || c.summary || "").slice(0, 40),
        });
      }
    } catch (err) {
      console.error("calendar", c.id, err);
    }
  }
  return events.sort((a, b) => a.start.localeCompare(b.start)).slice(0, 80);
}

const fold = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

/** Family contacts without a picture get the Google photo of the same person (one unambiguous name match). */
async function fillPhotos(env: Env, people: GContact[]) {
  const { results } = await env.DB.prepare("SELECT id,name FROM contacts WHERE photo_r2_key IS NULL").all<{ id: string; name: string }>();
  for (const c of results) {
    const n = fold(c.name);
    const hits = people.filter((p) => p.photo && (fold(p.name) === n || fold(p.given) === n));
    if (hits.length !== 1) continue;
    const r = await fetch(hits[0].photo!.replace(/=s\d+(-c)?$/, "") + "=s400-c");
    if (!r.ok) continue;
    const key = `contacts/${c.id}`;
    await env.PHOTOS.put(key, await r.arrayBuffer(), { httpMetadata: { contentType: r.headers.get("content-type") ?? "image/jpeg" } });
    await env.DB.prepare("UPDATE contacts SET photo_r2_key=?1 WHERE id=?2").bind(key, c.id).run();
  }
}

/** Re-reads contacts and calendar. Errors are kept for the dashboard, never thrown to the cron. */
export async function googleSync(env: Env, _origin: string, token?: string) {
  const s = await kvGet<Stored>(env, "google");
  if (!s) return;
  try {
    const t = token ?? (await accessToken(env, s));
    const [people, events] = await Promise.all([fetchContacts(t), fetchEvents(t, settings(env).timezone)]);
    await kvSet(env, "google_contacts", people);
    await kvSet(env, "google_events", events);
    await fillPhotos(env, people).catch((e) => console.error("google photos", e));
    await kvSet(env, "google", { ...s, lastSync: Date.now(), error: null });
  } catch (e) {
    console.error("google sync", e);
    await kvSet(env, "google", { ...s, lastSync: Date.now(), error: String((e as Error).message ?? e).slice(0, 200) });
  }
}

export async function googleStatus(env: Env) {
  const s = await kvGet<Stored>(env, "google");
  if (!s) return { configured: !!env.GOOGLE_CLIENT_ID, connected: false };
  const [people, events] = await Promise.all([kvGet<GContact[]>(env, "google_contacts"), kvGet<GEvent[]>(env, "google_events")]);
  return { configured: true, connected: true, email: s.email, connectedAt: s.connectedAt, lastSync: s.lastSync ?? null, error: s.error ?? null, contacts: people?.length ?? 0, events: events?.length ?? 0 };
}

// ---- what the Portal and the assistant get ----

function localDay(iso: string, tz: string) {
  return iso.length === 10 ? iso : new Date(iso).toLocaleDateString("en-CA", { timeZone: tz });
}

/** Birthdays in the next `days` days (today first), as { name, date: "MM-DD", inDays, age|null }. */
function upcomingBirthdays(people: GContact[], tz: string, days: number) {
  const today = new Date(new Date().toLocaleDateString("en-CA", { timeZone: tz }) + "T12:00:00Z");
  const out: { name: string; inDays: number; age: number | null }[] = [];
  for (const p of people) {
    if (!p.birthday) continue;
    const md = p.birthday.slice(-5);
    for (let d = 0; d < days; d++) {
      const day = new Date(today.getTime() + d * 86_400_000);
      if (day.toISOString().slice(5, 10) === md) {
        const year = p.birthday.length === 10 ? Number(p.birthday.slice(0, 4)) : null;
        out.push({ name: p.name, inDays: d, age: year ? day.getUTCFullYear() - year : null });
      }
    }
  }
  return out.sort((a, b) => a.inDays - b.inDays);
}

/** For GET /api/device/state: appointments of the next 7 days and birthdays of the next 7 days. */
export async function googleForDevice(env: Env) {
  const tz = settings(env).timezone;
  const [events, people] = await Promise.all([kvGet<GEvent[]>(env, "google_events"), kvGet<GContact[]>(env, "google_contacts")]);
  const until = new Date(Date.now() + 7 * 86_400_000).toISOString();
  return {
    agenda: (events ?? []).filter((e) => (e.end || e.start) >= new Date().toISOString().slice(0, e.allDay ? 10 : 19) && e.start <= until).slice(0, 20),
    birthdays: upcomingBirthdays(people ?? [], tz, 7),
  };
}

/** For the assistant's context. */
export async function googleContext(env: Env): Promise<string> {
  const tz = settings(env).timezone;
  const [events, people] = await Promise.all([kvGet<GEvent[]>(env, "google_events"), kvGet<GContact[]>(env, "google_contacts")]);
  if (!events && !people) return "";
  const fmt = (e: GEvent) =>
    e.allDay
      ? `${e.start} (all day): ${e.title}`
      : `${new Date(e.start).toLocaleString("fr-FR", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}: ${e.title}`;
  const bdays = upcomingBirthdays(people ?? [], tz, 30);
  const book = (people ?? [])
    .filter((p) => p.phones.length || p.birthday)
    .slice(0, 120)
    .map((p) => `${p.name}${p.phones.length ? ` ${p.phones.join(" / ")}` : ""}${p.birthday ? ` (born ${p.birthday})` : ""}`);
  return (
    `\nAgenda (Google Calendar, next 14 days; local day ${localDay(new Date().toISOString(), tz)}):\n${(events ?? []).map(fmt).join("\n") || "nothing"}\n` +
    `Birthdays in the next 30 days: ${bdays.map((b) => `${b.name} ${b.inDays === 0 ? "today" : `in ${b.inDays} days`}${b.age ? ` (${b.age})` : ""}`).join(", ") || "none"}.\n` +
    `Address book (Google contacts; numbers can be read out, not called from here):\n${book.join("\n") || "empty"}`
  );
}

