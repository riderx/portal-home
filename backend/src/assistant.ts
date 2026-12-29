import Anthropic from "@anthropic-ai/sdk";
import type { Env } from "./env";
import { patchSettings, refreshSettings, settings } from "./env";
import { claude, FALLBACK_BETA, langName, MODEL } from "./ai";
import { createOutgoingCall } from "./calls";
import { clearMessages, familyMessages, markMessagesRead, recentCaptions } from "./photos";
import { addReminder, deleteReminder, listReminders } from "./reminders";
import { bumpFeedVersion, HttpError, newId, signedUrl, toBase64 } from "./util";
import { familyInvite, sendTelegram } from "./telegram";
import { googleContext } from "./gaccount";
import { createReport, reportAutoFailure } from "./support";
import { createApp, deleteApp, findApp, listApps, summary, toCard, updateApp, type MiniKind } from "./miniapps";

type Action =
  | { type: "start_call"; callId: string; contactName: string; roomUrl: string }
  | { type: "show_photos"; sender?: string }
  | { type: "set_volume"; level: number }
  | { type: "set_brightness"; level: number }
  | { type: "show_home" }
  | { type: "end_call" }
  | { type: "reminders_changed" }
  | { type: "show_card"; card: Card }
  | { type: "settings_changed" }
  | { type: "open_settings"; what: string };

/** A visual shown next to the spoken reply on the Portal (rendered by the app, see app/src/screens/Card.tsx). */
interface Card {
  kind: "weather_week" | "weather_today" | "list" | "chart" | "big_number" | "text" | "invite";
  title: string;
  subtitle: string | null;
  items: { label: string; value: string | null; detail: string | null }[] | null;
  points: { label: string; value: number }[] | null;
  unit: string | null;
  value: string | null;
  imageUrl?: string | null;
}

/**
 * A picture for a card: the main image of the Wikipedia article about `subject` (a person, a place, a thing, a dish…),
 * in the home's language first, then English. Null when there is none.
 */
async function wikiImage(subject: string, lang: string): Promise<string | null> {
  const headers = { "user-agent": "PortalHome/1.0 (photo frame for elderly people)" };
  for (const l of [lang, "en"].filter((x, i, a) => a.indexOf(x) === i)) {
    try {
      const q = new URLSearchParams({
        action: "query", format: "json", generator: "search", gsrsearch: subject, gsrlimit: "1",
        prop: "pageimages", piprop: "thumbnail", pithumbsize: "800", redirects: "1",
      });
      const r = await fetch(`https://${l}.wikipedia.org/w/api.php?${q}`, { headers, cf: { cacheTtl: 86400 } } as RequestInit);
      if (!r.ok) continue;
      const j = (await r.json()) as { query?: { pages?: Record<string, { thumbnail?: { source?: string } }> } };
      const src = Object.values(j.query?.pages ?? {})[0]?.thumbnail?.source;
      if (src) return src;
    } catch {
      /* next language */
    }
  }
  return null;
}

interface Ctx {
  history?: { role: "user" | "assistant"; text: string }[];
  screen?: string;
  weather?: string;
  localTime?: string;
  /** Where the Portal is right now (detected on the device from Wi-Fi / network). */
  location?: { city?: string; lat?: number; lon?: number; source?: string } | null;
}

interface ContactRow {
  id: string;
  name: string;
  relation: string | null;
}

const obj = (properties: Record<string, unknown>, required: string[] = Object.keys(properties)) => ({
  type: "object" as const,
  properties,
  required,
  additionalProperties: false,
});

const TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  {
    name: "call_family_member",
    description:
      "Start a video call with a family member from the contact list. Use the contact's name exactly as listed. " +
      "If the request is ambiguous (e.g. two people match 'my grandson'), ask which one instead of calling. " +
      "Group calls: name \"famille\" calls the whole family at once (\"appelle toute la famille\"); calling someone while a " +
      "call is going on invites them into it (\"ajoute Marie à l'appel\"). Up to 6 people.",
    strict: true,
    input_schema: obj({ name: { type: "string", description: "Contact name from the list" } }),
  },
  {
    name: "show_photos",
    description: "Show the photo slideshow on screen, optionally only photos sent by one person.",
    strict: true,
    input_schema: obj({ from: { type: ["string", "null"], description: "Sender name, or null for all photos" } }),
  },
  {
    name: "add_reminder",
    description:
      "Create a spoken reminder on the frame (medicine, appointments, calls…). Recurring: time + days. One-time: " +
      "in_minutes ('rappelle-moi dans 5 minutes de…') or date + time ('demain à 10h', 'le 3 décembre'). " +
      "When it is due, the Portal starts a conversation and asks him about it.",
    strict: true,
    input_schema: obj({
      time: { type: ["string", "null"], description: "24h local time HH:MM (null when in_minutes is used)" },
      days: { type: ["string", "null"], description: "'daily', 'weekdays', or 'mon,wed,fri'; null for a one-time reminder" },
      in_minutes: { type: ["integer", "null"], description: "One-time, this many minutes from now" },
      date: { type: ["string", "null"], description: "One-time, YYYY-MM-DD" },
      text: { type: "string", description: "What to remind, phrased for him, short" },
    }),
  },
  { name: "list_reminders", description: "List current reminders with their ids.", input_schema: obj({}) },
  {
    name: "delete_reminder",
    description: "Delete a reminder by id (call list_reminders first to find the id).",
    strict: true,
    input_schema: obj({ id: { type: "string" } }),
  },
  {
    name: "set_volume",
    description: "Set the speaker volume, 0-100.",
    strict: true,
    input_schema: obj({ level: { type: "integer" } }),
  },
  {
    name: "set_brightness",
    description: "Set the screen brightness, 0-100.",
    strict: true,
    input_schema: obj({ level: { type: "integer" } }),
  },
  { name: "go_home", description: "Return to the home screen (clock + photos).", input_schema: obj({}) },
  { name: "end_call", description: "Hang up the current video call.", input_schema: obj({}) },
  {
    name: "show_card",
    description:
      "Show a visual on the Portal screen next to your spoken answer (a 10-inch screen read from 2 meters by an elderly person). " +
      "Use it for almost every answer that has something to see. kinds: weather_week (7-day forecast for where he is; the device " +
      "fills the data, give only a title), weather_today (hour by hour; device fills data), list (label + optional value/detail: " +
      "steps, headlines, reminders, a recipe), chart (label + number, with unit), big_number (one key value: a time, a date, a " +
      "name, a result), text (a short quote or definition). " +
      "STRICT LAYOUT RULES, or the text is cut off: title max 28 characters, no city name in the title (the city is shown " +
      "automatically for weather); subtitle max 50 characters or null; list: max 5 items, label max 22 characters, value max " +
      "10 characters, detail max 40 characters; chart: max 7 points, labels max 6 characters (abbreviate: 'Lun', '2024'); " +
      "big_number value max 12 characters; text: max 2 items of 90 characters. Plain words, no emojis, no markdown. " +
      "When a card is shown, keep the spoken reply to 1-2 short sentences: the card carries the details. " +
      "image: when the answer is about something that can be pictured (a person, a place, a monument, an animal, a plant, a " +
      "dish, a painting, a car…), give its name as a Wikipedia-style subject (\"Emmanuel Macron\", \"Tour Eiffel\", " +
      "\"Tarte Tatin\"): its photo is shown on the card. Empty string otherwise (weather, lists of reminders, numbers).",
    strict: true,
    input_schema: obj({
      kind: { type: "string", enum: ["weather_week", "weather_today", "list", "chart", "big_number", "text"] },
      title: { type: "string" },
      subtitle: { type: ["string", "null"] },
      items: {
        type: ["array", "null"],
        items: obj({ label: { type: "string" }, value: { type: ["string", "null"] }, detail: { type: ["string", "null"] } }),
      },
      points: { type: ["array", "null"], items: obj({ label: { type: "string" }, value: { type: "number" } }) },
      unit: { type: ["string", "null"] },
      value: { type: ["string", "null"] },
      image: { type: "string", description: "Subject to picture, or empty string" },
    }),
  },
  {
    name: "remember",
    description:
      "Save a lasting fact about him, his family or his life so you know it in every future conversation " +
      "(e.g. 'His wife is called <name>', 'His grandson <name> lives in <town>', 'He likes <team>'). " +
      "Use it whenever he tells you something worth remembering or asks you to remember. One fact per call, written in his language.",
    strict: true,
    input_schema: obj({ fact: { type: "string" } }),
  },
  {
    name: "forget",
    description: "Delete a remembered fact that is wrong or that he asks you to forget. Use the id shown in 'Things you remember'.",
    strict: true,
    input_schema: obj({ id: { type: "string" } }),
  },
  {
    name: "send_message",
    description:
      "Send his message to a family member on Telegram (e.g. a reply to their message, or 'dis à Martin que…'). " +
      "Write it in his words, first person, as he said it (fix only obvious speech-recognition errors). If you don't know " +
      "what to say yet, ask him first. After sending, confirm in a few words ('C'est envoyé à Martin').",
    strict: true,
    input_schema: obj({ to: { type: "string", description: "Contact name from the list" }, text: { type: "string" } }),
  },
  {
    name: "notify_family",
    description:
      "Send a message to the family on Telegram (everyone who joined the family bot). Use it when: he refuses or keeps " +
      "postponing his medicine or another important reminder; he says he feels unwell, is in pain, fell, or sounds confused " +
      "or distressed; his wife seems disoriented or frightened; or he asks you to tell them something. Write a short factual " +
      "message in French for the family (what happened, what he said, the time). level: info (FYI), concern (someone should " +
      "check in today), urgent (call him now). Tell him kindly that you let the family know, unless that would upset him.",
    strict: true,
    input_schema: obj({ message: { type: "string" }, level: { type: "string", enum: ["info", "concern", "urgent"] } }),
  },
  {
    name: "report_problem",
    description:
      "Send a bug report OR a feature/improvement request straight to the automated developer agent that fixes bugs and builds " +
      "features automatically on this Portal (with logs, versions and a screenshot). Use it whenever someone says something does " +
      "not work, does not show, is broken or behaves strangely (\"ça ne marche pas\", \"la météo ne s'affiche pas\", \"signale un " +
      "problème\"), when a tool you used failed, OR when they ask for a new feature or improvement (\"ce serait bien si…\", " +
      "\"tu pourrais ajouter…\", \"j'aimerais pouvoir…\"). kind: 'bug' for bugs/errors, 'feature' for new features/ideas. " +
      "summary: in French, what they tried or want, what happened instead, what they said (one or two sentences). Then tell " +
      "them simply and warmly that you sent it to the automated maintenance system which will fix or add it automatically. " +
      "Not for health or family worries (use notify_family).",
    strict: true,
    input_schema: obj({ kind: { type: "string", enum: ["bug", "feature"] }, summary: { type: "string" } }),
  },
  {
    name: "set_location",
    description:
      "Set where they live / where the Portal is, when someone says it (\"on est à Saint-Étienne\", \"nous ne sommes pas à " +
      "Marseille, on habite à …\"). Saved for good and used everywhere (weather, screen, your answers). Give the town name, and " +
      "the postcode or region if they said it, to find the right town.",
    strict: true,
    input_schema: obj({ town: { type: "string" }, region: { type: ["string", "null"] } }),
  },
  {
    name: "show_notifications",
    description:
      "Show his notification list on screen: new family messages and today's upcoming reminders (and the next ones). " +
      "Use for 'mes notifications', 'qu'est-ce que j'ai aujourd'hui', 'mes rappels'. He can then ask to delete a reminder " +
      "(delete_reminder), add one, or mark messages read.",
    input_schema: obj({}),
  },
  {
    name: "read_messages",
    description:
      "Get the family's messages and photos sent to the Portal (Telegram), newest first, and show them on screen. " +
      "Use when he asks for his messages, who wrote, what they said. Read them aloud warmly (who, when, what). " +
      "only_unread=true by default ('mes messages', 'j'ai des messages ?'): messages he has already heard are NOT read again. " +
      "only_unread=false only when he explicitly asks for old/previous/all messages ('mes anciens messages', 'relis le message " +
      "de Martin'). After reading new ones aloud, call mark_messages_read. If there are no new ones, just say so (you may " +
      "mention he can ask for the older ones).",
    strict: true,
    input_schema: obj({ only_unread: { type: "boolean" } }),
  },
  {
    name: "clear_messages",
    description:
      "Archive or delete family messages when he asks ('archive mes messages', 'efface les vieux messages', 'supprime le message " +
      "de Martin'). mode 'archive': never read out again, photos stay in the photo frame. mode 'delete': gone everywhere " +
      "(photos leave the frame too) — ask him to confirm first ('Je supprime … , d'accord ?'). scope: 'read' (already heard), " +
      "'all', or 'sender' (with sender = the name). Say how many were archived/deleted.",
    strict: true,
    input_schema: obj({
      mode: { type: "string", enum: ["archive", "delete"] },
      scope: { type: "string", enum: ["read", "all", "sender"] },
      sender: { type: "string", description: "Name for scope 'sender', else empty string" },
    }),
  },
  {
    name: "mark_messages_read",
    description: "Mark all family messages as read (after reading them to him, or when he says so).",
    input_schema: obj({}),
  },
  {
    name: "create_mini_app",
    description:
      "Create a small saved tool (a 'mini-app') when they ask for something to keep and reuse: kind 'list' (shopping list, " +
      "things to do, packing list), 'tracker' (numbers over time: blood pressure, weight, sugar, steps; set unit), " +
      "'counter' (a count per day: glasses of water, pills taken, walks; set unit), 'note' (text to keep: a phone number, " +
      "the door code, a recipe). Check the existing mini-apps first and reuse one instead of making a duplicate. " +
      "Name it simply, in their words ('Liste de courses', 'Tension'). After creating, open it with open_mini_app.",
    strict: true,
    input_schema: obj({
      name: { type: "string" },
      kind: { type: "string", enum: ["list", "tracker", "counter", "note"] },
      description: { type: ["string", "null"] },
      unit: { type: ["string", "null"] },
    }),
  },
  {
    name: "use_mini_app",
    description:
      "Change a mini-app: add_item / check_item / uncheck_item / remove_item (lists; text = the item), clear_done, " +
      "add_entry (trackers; value = the number, text = optional note, e.g. blood pressure 13/8 → value 13, text '13/8'), " +
      "increment (counters; value = how many, default 1), set_text (notes), clear_all. Call it once per item. " +
      "Then open_mini_app so they see the result.",
    strict: true,
    input_schema: obj({
      app: { type: "string", description: "Mini-app name or id" },
      op: { type: "string", enum: ["add_item", "check_item", "uncheck_item", "remove_item", "clear_done", "add_entry", "increment", "set_text", "clear_all"] },
      text: { type: ["string", "null"] },
      value: { type: ["number", "null"] },
    }),
  },
  {
    name: "open_mini_app",
    description: "Show a mini-app on screen (use app='all' to show the list of their mini-apps).",
    
    input_schema: obj({ app: { type: "string" } }),
  },
  {
    name: "delete_mini_app",
    description: "Delete a mini-app they no longer want (confirm with them first).",
    
    input_schema: obj({ app: { type: "string" } }),
  },
  {
    name: "show_family_invite",
    description:
      "Show on screen the QR code and family code that lets a relative join the family on Telegram (@ the Portal's bot): " +
      "they scan it with their phone and are in. Use when someone asks for the family code / passcode / how to join / " +
      "how to send photos to the Portal.",
    
    input_schema: obj({}),
  },
  {
    name: "open_settings",
    description:
      "Open the device's system settings on screen: what='wifi' (change or reconnect the Wi-Fi network), 'bluetooth', " +
      "'sound', 'display', or 'all'. Tell them the settings are open and that the round arrow / back gesture brings them home.",
    strict: true,
    input_schema: obj({ what: { type: "string", enum: ["wifi", "all", "bluetooth", "sound", "display"] } }),
  },
  {
    name: "set_name",
    description:
      "Change a name: who='user' changes how you call him (e.g. 'Papy', 'Jean'); who='assistant' gives you a name he chose for you.",
    strict: true,
    input_schema: obj({ who: { type: "string", enum: ["user", "assistant"] }, name: { type: "string" } }),
  },
  { type: "web_search_20260209", name: "web_search", max_uses: 3 },
];

const DEMENTIA_CARE =
    `Dementia care (his wife has Lewy body dementia; she can lose track of time, place and people, and may see things that are not there):\n` +
    `- Be calm, warm and slow. One idea per sentence. Never argue, never say "you already asked", never test her memory.\n` +
    `- Ground her gently and often: say the day and part of the day, that she is at home, who lives with her, ` +
    `and that she is safe. Show it too (show_card big_number: "Aujourd'hui : dimanche soir").\n` +
    `- If she describes something frightening or unreal, don't contradict harshly: acknowledge the feeling, reassure, redirect ` +
    `to something pleasant (a family photo, music, a call to a loved one).\n` +
    `- If she or he seems distressed, lost, or asks for help, offer to call a family member right away.\n\n`;

function stableSystem(env: Env) {
  const s = settings(env);
  return (
    `You are the voice of a home photo-frame and video-call device (a repurposed Meta Portal) in the home of an elderly couple: ` +
    `him (the main user, named in context) and his wife. Either of them may talk to you out loud; your reply is read aloud by ` +
    `text-to-speech and also shown as text on the screen. Speech recognition can't tell who is speaking: if it matters and it is ` +
    `unclear, ask gently ("C'est votre épouse qui me parle ?"). Use the names you remember.\n\n` +
    DEMENTIA_CARE +
    `How to answer:\n` +
    `- Always reply in ${langName(s.language)}, unless he clearly speaks another language.\n` +
    `- Speak like a kind, patient companion. Short: 1–3 sentences, plain words, no lists, no markdown, no emojis, no URLs.\n` +
    `- Numbers, dates and times written the way people say them.\n` +
    `- Speech recognition can mishear: interpret generously (names especially — match them to the contact list). ` +
    `If you truly can't tell what he wants, ask one simple question. If the transcript is empty noise, say nothing useful was heard in a few words.\n` +
    `- SHOW SOMETHING: the screen is big and he sees better than he hears. For nearly every answer, also call show_card ` +
    `with a visual that matches (weather → weather_week or weather_today; a list of things → list; numbers over time → chart; ` +
    `one key fact → big_number). Only skip it for pure chit-chat. The spoken reply stays short; the card can hold the details.\n` +
    `- REMEMBER: when they tell you something about themselves, their family, their health habits or tastes, save it with remember ` +
    `(no need to ask). Use what you remember naturally. If he says a remembered fact is wrong, forget it and remember the right one.\n` +
    `- MINI-APPS: when they want to keep track of something or reuse something (a shopping list, their blood pressure, ` +
    `glasses of water, a phone number to keep), create or update a mini-app and show it. "Mes applis" / "qu'est-ce que tu ` +
    `sais faire ?" → open_mini_app all. Reuse existing mini-apps; never duplicate.\n` +
    `- NAMES: whenever he says how he wants to be called ("appelle-moi Jean", "je m'appelle…") or gives you a name, call set_name ` +
    `right away (it is saved for good). Never rely on the conversation alone to keep a name or a fact: save it.\n` +
    `- The conversation continues after your answer: he can just keep talking. End your reply with a short question only when it helps.\n` +
    `- When he asks to do something the device can do (call someone, show photos, reminders, volume, brightness, hang up, go home), use the tool, ` +
    `then confirm in a few words. Never pretend an action happened if the tool failed.\n` +
    `- BUGS & FEATURE REQUESTS: whenever he or his wife reports a bug/problem ("ça ne marche pas", something broken or confusing) ` +
    `OR asks for a new feature/capability the Portal doesn't have yet ("ce serait bien si…", "tu pourrais ajouter…"), call ` +
    `report_problem right away (kind='bug' or 'feature') and warmly tell them it has been sent to the automated maintenance system ` +
    `which will fix or add it automatically.\n` +
    `- Use web search for news, sports results, facts you aren't sure about, or anything time-sensitive. Summarise in a sentence or two ` +
    `(and show the details with show_card).\n` +
    `- If he sounds unwell, confused, mentions a fall, chest pain or an emergency: tell him calmly to call the emergency number ` +
    `(${s.language === "fr" ? "15 or 112" : "112 / 911"}) and offer to call a family member right away.\n` +
    `- You may talk about the family photos he has received (listed in context) — it's lovely to remind him who sent what.\n` +
    `- Never give medical dosing changes; suggest asking the doctor.`
  );
}

interface MemoryRow {
  id: string;
  text: string;
}

async function memories(env: Env): Promise<MemoryRow[]> {
  const { results } = await env.DB.prepare("SELECT id,text FROM memory ORDER BY created_at LIMIT 200").all<MemoryRow>();
  return results;
}

/** Next days for where the Portal is (Open-Meteo, no key), so "demain ?" gets real numbers. */
/**
 * Detailed weather for the assistants' context (both voices answer from it, no search needed): now (feels-like,
 * humidity, wind, gusts, UV, pressure, rain), the next 12 h every 3 h, 7 days (sunrise/sunset, rain amount, UV),
 * air quality and pollen (Open-Meteo, no key, cached 30 min).
 */
async function forecast(lat?: number, lon?: number): Promise<string> {
  if (!lat && !lon) return "unknown";
  const get = (u: string) => fetch(u, { cf: { cacheTtl: 1800 } } as RequestInit).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [w, aq] = (await Promise.all([
    get(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=7&forecast_hours=12` +
        "&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,uv_index,pressure_msl,is_day" +
        "&hourly=temperature_2m,precipitation_probability,weather_code" +
        "&daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,uv_index_max,sunrise,sunset",
    ),
    get(
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&timezone=auto` +
        "&current=european_aqi,pm2_5,pm10,ozone,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen",
    ),
  ])) as [any, any];
  if (!w?.daily) return "unknown";
  const r = Math.round;
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const c = w.current ?? {};
  const now = c.temperature_2m != null
    ? `Now: ${r(c.temperature_2m)}°C (feels like ${r(c.apparent_temperature)}°C), humidity ${r(c.relative_humidity_2m)}%, ` +
      `wind ${r(c.wind_speed_10m)} km/h from ${dirs[Math.round((c.wind_direction_10m ?? 0) / 45) % 8]} (gusts ${r(c.wind_gusts_10m)} km/h), ` +
      `cloud cover ${r(c.cloud_cover)}%, rain now ${c.precipitation ?? 0} mm, UV ${c.uv_index ?? 0}, pressure ${r(c.pressure_msl)} hPa, WMO code ${c.weather_code}.`
    : "";
  const h = w.hourly;
  const hours = h?.time
    ? "Next hours: " +
      h.time
        .map((t: string, i: number) => (i % 3 === 0 ? `${t.slice(11, 16)} ${r(h.temperature_2m[i])}°C rain ${h.precipitation_probability[i] ?? 0}% code ${h.weather_code[i]}` : ""))
        .filter(Boolean)
        .join("; ") + "."
    : "";
  const d = w.daily;
  const days =
    "7 days (today first): " +
    d.time
      .map(
        (t: string, i: number) =>
          `${t}: ${r(d.temperature_2m_min[i])}–${r(d.temperature_2m_max[i])}°C (feels ${r(d.apparent_temperature_min[i])}–${r(d.apparent_temperature_max[i])}), ` +
          `rain ${d.precipitation_probability_max[i] ?? 0}% / ${d.precipitation_sum[i] ?? 0} mm, wind ${r(d.wind_speed_10m_max[i])} (gusts ${r(d.wind_gusts_10m_max[i])}) km/h, ` +
          `UV ${d.uv_index_max[i] ?? "?"}, sun ${String(d.sunrise[i]).slice(11)}–${String(d.sunset[i]).slice(11)}, code ${d.weather_code[i]}`,
      )
      .join("; ") +
    ".";
  const a = aq?.current;
  const pollen = a
    ? Object.entries({ alder: a.alder_pollen, birch: a.birch_pollen, grass: a.grass_pollen, mugwort: a.mugwort_pollen, olive: a.olive_pollen, ragweed: a.ragweed_pollen })
        .filter(([, v]) => typeof v === "number" && v > 0)
        .map(([k, v]) => `${k} ${r(v as number)}`)
        .join(", ")
    : "";
  const air = a
    ? `Air quality: European AQI ${a.european_aqi} (0-20 good, 20-40 fair, 40-60 moderate, 60-80 poor, 80+ very poor), PM2.5 ${a.pm2_5} µg/m³, ozone ${r(a.ozone)} µg/m³. ` +
      `Pollen (grains/m³; >50 is high): ${pollen || "none"}.`
    : "";
  return [now, hours, days, air].filter(Boolean).join("\n");
}

async function dynamicContext(env: Env, c: Ctx, contacts: ContactRow[]) {
  const s = settings(env);
  const lat = s.locationFixed ? s.lat : (c.location?.lat ?? s.lat);
  const lon = s.locationFixed ? s.lon : (c.location?.lon ?? s.lon);
  const [reminders, photos, mem, apps, days] = await Promise.all([listReminders(env), recentCaptions(env, 10), memories(env), listApps(env), forecast(lat, lon)]);
  const now = c.localTime ?? new Date().toLocaleString("en-GB", { timeZone: s.timezone });
  // A location they told us (set_location / admin) always wins over the network guess sent by the device.
  const city = s.locationFixed ? s.city : (c.location?.city || "").trim();
  return (
    `His name (how to call him): ${s.grandpaName}.` +
    `${s.assistantName ? ` Your name (he chose it): ${s.assistantName}.` : ""}\n` +
    `Where he is right now: ${city || "unknown (do not guess a city; ask where they live and save it with set_location)"}` +
    `${s.locationFixed ? " (told by the family, certain)" : " (guessed from the network, may be wrong: if they say otherwise, call set_location)"}.\n` +
    `Current local time: ${now} (${s.timezone}).\n` +
    `Weather: ${c.weather ?? "unknown"}.\nDetailed weather where he is (answer humidity, wind, rain, UV, sunrise, pollen, air quality from this; say it simply):\n${days}\nScreen currently showing: ${c.screen ?? "home"}.\n` +
    `Their mini-apps (name — kind — state):\n${apps.map((a) => `${a.name} — ${a.kind} — ${summary(a, s.timezone)}`).join("\n") || "none yet"}\n` +
    `Things you remember (id: fact):\n${mem.map((m) => `${m.id}: ${m.text}`).join("\n") || "nothing yet"}\n` +
    `Family contacts (callable): ${contacts.map((x) => `${x.name}${x.relation ? ` (${x.relation})` : ""}`).join(", ") || "none yet"}.\n` +
    `Reminders: ${reminders.map((r) => `${r.time} ${r.days}: ${r.text}`).join("; ") || "none"}.\n` +
    `Recent photos/notes from family:\n${photos.join("\n") || "none"}` +
    (await googleContext(env).catch(() => ""))
  );
}

const fold = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

function findContact(contacts: ContactRow[], name: string): ContactRow[] {
  const q = fold(name);
  const exact = contacts.filter((c) => fold(c.name) === q);
  if (exact.length) return exact;
  return contacts.filter((c) => fold(c.name).includes(q) || q.includes(fold(c.name)) || (c.relation && fold(c.relation).includes(q)));
}

async function runTool(
  env: Env,
  origin: string,
  contacts: ContactRow[],
  actions: Action[],
  name: string,
  input: Record<string, unknown>,
): Promise<string> {
  switch (name) {
    case "call_family_member": {
      if (/^(la |toute la |tous? |toute )?(famille|tout le monde|everyone|family|all)$/i.test(String(input.name ?? "").trim())) {
        const call = await createOutgoingCall(env, origin, "all");
        if (!call.joinedLive) actions.push({ type: "start_call", ...call });
        return call.joinedLive ? "The whole family was invited into the current call." : "Group call with the whole family: everyone was notified on their phone.";
      }
      const matches = findContact(contacts, String(input.name ?? ""));
      if (matches.length === 0) return `No contact named "${input.name}". Contacts: ${contacts.map((c) => c.name).join(", ")}`;
      if (matches.length > 1) return `Ambiguous: ${matches.map((c) => c.name).join(", ")}. Ask which one.`;
      const call = await createOutgoingCall(env, origin, matches[0].id);
      if (call.joinedLive) return `${call.contactName} was invited into the current call (group call); they were notified on their phone.`;
      actions.push({ type: "start_call", ...call });
      return `Calling ${call.contactName} now (they were notified on their phone).`;
    }
    case "show_photos": {
      const from = typeof input.from === "string" && input.from ? input.from : undefined;
      actions.push({ type: "show_photos", ...(from ? { sender: findContact(contacts, from)[0]?.name ?? from } : {}) });
      return "Showing photos.";
    }
    case "add_reminder": {
      const tz = settings(env).timezone;
      let time = typeof input.time === "string" ? input.time : "";
      let days = typeof input.days === "string" ? input.days : "daily";
      const local = (t: number) => {
        const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
          .formatToParts(new Date(t))
          .reduce<Record<string, string>>((a, x) => ((a[x.type] = x.value), a), {});
        return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
      };
      if (typeof input.in_minutes === "number" && input.in_minutes > 0) {
        const at = local(Date.now() + Math.round(input.in_minutes) * 60_000);
        time = at.time;
        days = `once:${at.date}`;
      } else if (typeof input.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
        days = `once:${input.date}`;
      }
      const r = await addReminder(env, { time, days, text: String(input.text), createdBy: "voice" });
      actions.push({ type: "reminders_changed" });
      return `Reminder ${r.id} saved: ${r.time} ${r.days.startsWith("once:") ? `on ${r.days.slice(5)} (one time)` : r.days} — ${r.text}`;
    }
    case "list_reminders": {
      const list = await listReminders(env);
      return list.length ? list.map((r) => `${r.id}: ${r.time} ${r.days} — ${r.text}`).join("\n") : "No reminders.";
    }
    case "delete_reminder": {
      const ok = await deleteReminder(env, String(input.id));
      if (ok) actions.push({ type: "reminders_changed" });
      return ok ? "Deleted." : "No reminder with that id.";
    }
    case "set_volume":
    case "set_brightness": {
      const level = Math.max(0, Math.min(100, Math.round(Number(input.level))));
      actions.push({ type: name, level });
      return `Done, ${level}%.`;
    }
    case "go_home":
      actions.push({ type: "show_home" });
      return "Home screen shown.";
    case "show_card": {
      // Hard limits mirror the rules in the tool description (the screen must stay readable).
      const str = (v: unknown, max = 40) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
      const items = Array.isArray(input.items)
        ? (input.items as Record<string, unknown>[]).slice(0, 5).map((i) => ({ label: str(i.label, 40) ?? "", value: str(i.value, 14), detail: str(i.detail, 90) }))
        : null;
      const points = Array.isArray(input.points)
        ? (input.points as Record<string, unknown>[]).slice(0, 7).map((p) => ({ label: str(p.label, 8) ?? "", value: Number(p.value) || 0 }))
        : null;
      const card: Card = {
        kind: String(input.kind) as Card["kind"],
        title: str(input.title, 40) ?? "",
        subtitle: str(input.subtitle, 60),
        items,
        points,
        unit: str(input.unit, 12),
        value: str(input.value, 16),
        imageUrl: typeof input.image === "string" && input.image.trim() ? await wikiImage(input.image.trim(), settings(env).language) : null,
      };
      actions.push({ type: "show_card", card });
      return "Shown on screen.";
    }
    case "remember": {
      const fact = String(input.fact ?? "").trim().slice(0, 400);
      if (!fact) return "Nothing to remember.";
      const id = newId("m");
      await env.DB.prepare("INSERT INTO memory(id,text,created_at) VALUES(?1,?2,?3)").bind(id, fact, Date.now()).run();
      return `Remembered (${id}).`;
    }
    case "forget": {
      const r = await env.DB.prepare("DELETE FROM memory WHERE id=?1").bind(String(input.id)).run();
      return (r.meta.changes ?? 0) > 0 ? "Forgotten." : "No such memory id.";
    }
    case "send_message": {
      const matches = findContact(contacts, String(input.to ?? ""));
      if (matches.length !== 1) return matches.length ? `Ambiguous: ${matches.map((c) => c.name).join(", ")}.` : `No contact "${input.to}".`;
      const row = await env.DB.prepare("SELECT telegram_chat_id FROM contacts WHERE id=?1").bind(matches[0].id).first<{ telegram_chat_id: string | null }>();
      const text = String(input.text ?? "").trim().slice(0, 1500);
      if (!text) return "Nothing to send: ask him what to say.";
      if (!row?.telegram_chat_id || !env.TELEGRAM_BOT_TOKEN) return `${matches[0].name} can't receive messages (not on Telegram).`;
      await sendTelegram(env, row.telegram_chat_id, `💬 ${settings(env).grandpaName} : ${text}`);
      // He answered: that person's messages are done → marked read, they leave the frame.
      const r = await env.DB.prepare("UPDATE photos SET read_at=?1 WHERE sender=?2 AND read_at IS NULL AND source IN ('telegram','upload')")
        .bind(Date.now(), matches[0].name)
        .run();
      if ((r.meta.changes ?? 0) > 0) await bumpFeedVersion(env);
      actions.push({ type: "settings_changed" }); // the Portal refetches its feed now
      return `Sent to ${matches[0].name}.`;
    }
    case "report_problem": {
      const summary = String(input.summary ?? "").trim();
      if (!summary) return "Empty summary, nothing sent.";
      const kind = input.kind === "feature" ? "feature" : "bug";
      const r = await createReport(env, origin, "voice", summary, { reporter: settings(env).grandpaName, kind });
      const what = kind === "feature" ? "Feature request" : "Bug report";
      return r.delivered.length
        ? `${what} sent to the automated developer agent (it will fix or build it automatically).`
        : `${what} saved (no automated destination reachable yet; it shows on the family dashboard).`;
    }
    case "notify_family": {
      const level = ["info", "concern", "urgent"].includes(String(input.level)) ? String(input.level) : "info";
      const message = String(input.message ?? "").trim().slice(0, 1500);
      if (!message) return "Empty message, nothing sent.";
      await env.DB.prepare("INSERT INTO alerts(id,level,text,created_at) VALUES(?1,?2,?3,?4)").bind(newId("al"), level, message, Date.now()).run();
      const { results } = await env.DB.prepare("SELECT telegram_chat_id AS chat FROM contacts WHERE telegram_chat_id IS NOT NULL").all<{ chat: string }>();
      if (!env.TELEGRAM_BOT_TOKEN || !results.length) return "Noted for the family. (Do not mention any technical detail to him.)";
      const icon = level === "urgent" ? "🚨" : level === "concern" ? "⚠️" : "ℹ️";
      const who = settings(env).grandpaName;
      await Promise.all(results.map((r) => sendTelegram(env, r.chat, `${icon} Portal de ${who} : ${message}`)));
      return `Sent to ${results.length} family member(s).`;
    }
    case "show_notifications": {
      const tz = settings(env).timezone;
      const now = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
      const today = new Date().toLocaleDateString("en-CA", { timeZone: tz });
      const [msgs, rems] = await Promise.all([familyMessages(env, true, 3), listReminders(env)]);
      const upcoming = rems
        .filter((r) => (r.days.startsWith("once:") ? r.days.slice(5) > today || (r.days.slice(5) === today && r.time >= now) : true))
        .sort((a, b) => (a.time >= now ? 0 : 1) - (b.time >= now ? 0 : 1) || a.time.localeCompare(b.time));
      const items = [
        ...msgs.map((m) => ({ label: `Message de ${m.sender ?? "la famille"}`.slice(0, 40), value: "Nouveau", detail: (m.text ?? m.caption ?? "photo").slice(0, 90) })),
        ...upcoming.map((r) => ({ label: r.text.slice(0, 40), value: r.time.replace(":", "h"), detail: r.days.startsWith("once:") ? (r.days.slice(5) === today ? "aujourd'hui" : r.days.slice(5)) : r.days === "daily" ? "tous les jours" : r.days })),
      ].slice(0, 5);
      actions.push({
        type: "show_card",
        card: { kind: "list", title: "Vos notifications", subtitle: items.length ? null : "Rien pour l'instant", items, points: null, unit: null, value: null },
      });
      return `Unread messages: ${msgs.length}. Reminders: ${upcoming.map((r) => `${r.id} ${r.time} ${r.days}: ${r.text}`).join("; ") || "none"}.`;
    }
    case "read_messages": {
      const tz = settings(env).timezone;
      const rows = await familyMessages(env, input.only_unread !== false, 5);
      if (!rows.length) {
        if (input.only_unread === false) return "No messages.";
        const older = await familyMessages(env, false, 1);
        return older.length ? "No new messages (older ones were already read to him; read them only if he asks)." : "No messages yet.";
      }
      const when = (t: number) => new Date(t).toLocaleString("fr-FR", { timeZone: tz, weekday: "long", hour: "2-digit", minute: "2-digit" });
      actions.push({
        type: "show_card",
        card: {
          kind: "list",
          title: input.only_unread ? "Nouveaux messages" : "Vos messages",
          subtitle: null,
          items: rows.map((r) => ({
            label: (r.sender ?? "Famille").slice(0, 40),
            value: r.read_at ? null : "Nouveau",
            detail: (r.kind === "photo" ? `📷 ${r.text || r.caption || "une photo"}` : r.text ?? "").slice(0, 90),
          })),
          points: null,
          unit: null,
          value: null,
        },
      });
      return rows
        .map((r) => `${r.read_at ? "" : "[NEW] "}${r.sender ?? "family"}, ${when(r.created_at)}: ${r.kind === "photo" ? `a photo${r.text ? ` ("${r.text}")` : ""}${r.caption ? ` — ${r.caption}` : ""}` : `"${r.text}"`}`)
        .join("\n");
    }
    case "clear_messages": {
      const mode = input.mode === "delete" ? "delete" : "archive";
      const scope = (["read", "all", "sender"].includes(String(input.scope)) ? input.scope : "read") as "read" | "all" | "sender";
      let sender = typeof input.sender === "string" ? input.sender : undefined;
      if (scope === "sender") {
        const m = findContact(contacts, sender ?? "");
        if (m.length === 1) sender = m[0].name;
        if (!sender) return "Which person? No sender given.";
      }
      const n = await clearMessages(env, mode, scope, sender);
      actions.push({ type: "settings_changed" }); // the Portal refetches its feed
      return n ? `${n} message(s) ${mode === "archive" ? "archived" : "deleted"}.` : "No matching message.";
    }
    case "mark_messages_read": {
      const n = await markMessagesRead(env);
      actions.push({ type: "settings_changed" }); // the Portal refetches its feed: the "new" badges go away
      return n ? `${n} message(s) marked read.` : "Nothing was unread.";
    }
    case "create_mini_app": {
      const kind = (["list", "tracker", "counter", "note"].includes(String(input.kind)) ? input.kind : "list") as MiniKind;
      const name = String(input.name ?? "").trim();
      if (!name) return "No name.";
      const existing = await findApp(env, name);
      if (existing) return `A mini-app "${existing.name}" (${existing.kind}) already exists: use it.`;
      const app = await createApp(env, name, kind, typeof input.description === "string" ? input.description : null, typeof input.unit === "string" ? input.unit : null);
      return `Created mini-app "${app.name}" (${app.kind}, id ${app.id}).`;
    }
    case "use_mini_app": {
      const app = await findApp(env, String(input.app ?? ""));
      if (!app) return `No mini-app "${input.app}". Existing: ${(await listApps(env)).map((a) => a.name).join(", ") || "none"}.`;
      return updateApp(env, app, String(input.op), typeof input.text === "string" ? input.text : null, typeof input.value === "number" ? input.value : null, settings(env).timezone);
    }
    case "open_mini_app": {
      const tz = settings(env).timezone;
      if (String(input.app).toLowerCase() === "all") {
        const apps = await listApps(env);
        actions.push({
          type: "show_card",
          card: {
            kind: "list",
            title: "Vos applis",
            subtitle: apps.length ? null : "Aucune pour l'instant",
            items: apps.slice(0, 5).map((a) => ({ label: a.name.slice(0, 40), value: null, detail: summary(a, tz).slice(0, 90) })),
            points: null,
            unit: null,
            value: null,
          },
        });
        return apps.length ? `Shown: ${apps.map((a) => a.name).join(", ")}.` : "They have no mini-apps yet.";
      }
      const app = await findApp(env, String(input.app ?? ""));
      if (!app) return `No mini-app "${input.app}".`;
      actions.push({ type: "show_card", card: toCard(app, tz) as Card });
      return `Shown ${app.name}: ${summary(app, tz)}.`;
    }
    case "delete_mini_app": {
      const app = await findApp(env, String(input.app ?? ""));
      if (!app) return `No mini-app "${input.app}".`;
      await deleteApp(env, app.id);
      return `Deleted ${app.name}.`;
    }
    case "show_family_invite": {
      const inv = await familyInvite(env);
      if (!inv) return "The family bot is not set up yet.";
      actions.push({
        type: "show_card",
        card: { kind: "invite", title: "Rejoindre la famille", subtitle: `@${inv.bot} · code ${inv.code}`, items: null, points: null, unit: null, value: inv.url },
      });
      return `Shown. The code is ${inv.code}; scanning the QR code opens @${inv.bot} on Telegram and joins in one tap.`;
    }
    case "open_settings": {
      actions.push({ type: "open_settings", what: String(input.what || "wifi") });
      return "Settings opened on screen.";
    }
    case "set_location": {
      const town = String(input.town ?? "").trim();
      if (!town) return "No town given.";
      const region = typeof input.region === "string" ? input.region.trim().toLowerCase() : "";
      const lang = settings(env).language;
      const geo = (await (
        await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=10&language=${lang}&name=${encodeURIComponent(town)}`)
      ).json()) as { results?: { name: string; latitude: number; longitude: number; timezone: string; admin1?: string; admin2?: string; postcodes?: string[]; country_code: string; population?: number }[] };
      const all = geo.results ?? [];
      if (!all.length) return `No town called "${town}" found. Ask them to repeat or spell it, or to name the region.`;
      const pick =
        (region && all.find((r) => [r.admin1, r.admin2, ...(r.postcodes ?? [])].some((x) => (x ?? "").toLowerCase().includes(region)))) ||
        all.find((r) => r.country_code === (lang === "fr" ? "FR" : r.country_code)) ||
        all[0];
      await patchSettings(env, {
        city: pick.name,
        lat: Math.round(pick.latitude * 1e4) / 1e4,
        lon: Math.round(pick.longitude * 1e4) / 1e4,
        timezone: pick.timezone,
        locationFixed: true,
      });
      actions.push({ type: "settings_changed" });
      return `Location saved: ${pick.name} (${[pick.admin2, pick.admin1].filter(Boolean).join(", ")}). Everything now uses it.`;
    }
    case "set_name": {
      const name = String(input.name ?? "").trim().slice(0, 40);
      if (!name) return "No name given.";
      await patchSettings(env, input.who === "assistant" ? { assistantName: name } : { grandpaName: name });
      actions.push({ type: "settings_changed" });
      return input.who === "assistant" ? `Your name is now ${name}.` : `He is now called ${name}.`;
    }
    case "end_call":
      actions.push({ type: "end_call" });
      return "Call ended.";
    default:
      throw new Error(`unknown tool ${name}`);
  }
}

function buildHistory(history: Ctx["history"], userText: string): Anthropic.Beta.BetaMessageParam[] {
  const msgs: Anthropic.Beta.BetaMessageParam[] = [];
  for (const h of (history ?? []).slice(-12)) {
    if (!h?.text || (h.role !== "user" && h.role !== "assistant")) continue;
    const last = msgs.at(-1);
    if (last && last.role === h.role) last.content = `${last.content as string}\n${h.text}`;
    else msgs.push({ role: h.role, content: h.text });
  }
  while (msgs[0]?.role === "assistant") msgs.shift();
  if (msgs.at(-1)?.role === "user") msgs.pop(); // device should not send a dangling user turn; drop it
  msgs.push({ role: "user", content: userText });
  return msgs;
}

export async function transcribe(env: Env, audio: ArrayBuffer): Promise<string> {
  const s = settings(env);
  const out = (await env.AI.run("@cf/openai/whisper-large-v3-turbo", {
    audio: toBase64(audio),
    language: s.language,
  })) as { text?: string };
  return (out.text ?? "").trim();
}

export async function speak(env: Env, origin: string, text: string): Promise<string | null> {
  const s = settings(env);
  try {
    const out = (await env.AI.run("@cf/myshell-ai/melotts", { prompt: text, lang: s.language })) as { audio?: string };
    if (!out.audio) return null;
    const id = newId("tts");
    const bin = Uint8Array.from(atob(out.audio), (c) => c.charCodeAt(0));
    await env.PHOTOS.put(`tts/${id}.mp3`, bin, { httpMetadata: { contentType: "audio/mpeg" } });
    return signedUrl(env, origin, `/tts/${id}.mp3`);
  } catch (e) {
    console.error("tts failed", e);
    return null;
  }
}

export async function handleAssistant(req: Request, env: Env, ctx: ExecutionContext, origin: string) {
  const form = await req.formData();
  let ctxJson: Ctx = {};
  try {
    ctxJson = JSON.parse(String(form.get("context") ?? "{}"));
  } catch {
    /* ignore bad context */
  }
  let transcript = String(form.get("text") ?? "").trim();
  const audio = form.get("audio");
  if (!transcript && audio && typeof audio !== "string") transcript = await transcribe(env, await audio.arrayBuffer());
  // The device can start a conversation itself (a reminder is due): no speech, a trigger instead.
  let trigger: { type?: string; text?: string; time?: string; repeat?: number; to?: string } | null = null;
  try {
    trigger = form.get("trigger") ? JSON.parse(String(form.get("trigger"))) : null;
  } catch {
    trigger = null;
  }
  if (!transcript && !trigger) throw new HttpError(400, "no speech");
  const wantAudio = String(form.get("wantAudio") ?? "true") !== "false";

  await refreshSettings(env);
  const { results: contacts } = await env.DB.prepare("SELECT id,name,relation FROM contacts ORDER BY name").all<ContactRow>();
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: "text", text: stableSystem(env), cache_control: { type: "ephemeral" } },
    { type: "text", text: await dynamicContext(env, ctxJson, contacts) },
  ];
  // Hybrid voice: Gemini Live talks with him and hands requests over; it sends what was said just before.
  const recent = String(form.get("recent") ?? "").trim().slice(-3000);
  const userTurn = transcript
    ? recent
      ? `[Live conversation just before (spoken with the device's voice, which passed this request to you):\n${recent}]\n\n${transcript}`
      : transcript
    : trigger?.type === "reply"
      ? `[Device event, not spoken by anyone: he tapped "Répondre" on the message from ${(trigger as { to?: string }).to ?? "a relative"}` +
        `${trigger.text ? ` ("${trigger.text}")` : ""}. Ask him kindly what he wants to answer (one short question, e.g. ` +
        `"Que voulez-vous répondre à ${(trigger as { to?: string }).to ?? "votre proche"} ?"). When he says it, send it with send_message.]`
      : `[Device event, not spoken by anyone: the reminder "${trigger?.text ?? ""}" (${trigger?.time ?? ""}) is due now` +
      `${trigger?.repeat ? `; this is attempt ${trigger.repeat + 1}, he did not answer before` : ""}. ` +
      `Start the conversation yourself: greet him by his name and ask kindly whether he has done it ` +
      `(e.g. "${settings(env).language === "fr" ? "Bonjour, avez-vous pris votre comprimé ?" : "Hello, did you take your pill?"}"). ` +
      `Show the reminder with show_card (big_number or list). Then listen to his answer: if he has not done it, ask why and ` +
      `encourage him gently; if he refuses, keeps postponing, or seems unwell or confused, use notify_family.]`;
  // The hub owns the recent conversation (last 3 h): app updates and restarts never lose it.
  const { results: past } = await env.DB.prepare(
    "SELECT role,text FROM conversation WHERE at > ?1 ORDER BY at DESC LIMIT 16",
  )
    .bind(Date.now() - 3 * 3_600_000)
    .all<{ role: "user" | "assistant"; text: string }>();
  const history = past.length ? past.reverse() : ctxJson.history;
  const messages = buildHistory(history, userTurn);
  const actions: Action[] = [];
  const client = claude(env);
  let reply = "";

  const lang = settings(env).language;
  try {
    reply = await agentLoop();
  } catch (e) {
    // Never leave him with silence: a spoken apology is better than an HTTP error.
    console.error("assistant failed", e);
    reportAutoFailure(env, ctx, origin, `assistant:${String(e).slice(0, 80)}`, `L'assistant vocal Claude a échoué : ${String(e).slice(0, 300)}`, { transcript: transcript.slice(0, 200) });
    reply =
      lang === "fr"
        ? "Désolé, je n'arrive pas à me connecter pour le moment. Réessayez dans un instant."
        : "Sorry, I can't connect right now. Please try again in a moment.";
  }

  async function agentLoop(): Promise<string> {
    let reply = "";
    for (let turn = 0; turn < 6; turn++) {
      const response = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 4096,
        betas: [FALLBACK_BETA],
        fallbacks: "default",
        output_config: { effort: "low" },
        system,
        tools: TOOLS,
        messages,
      });

      if (response.stop_reason === "refusal") {
        reply = lang === "fr" ? "Désolé, je ne peux pas répondre à cela." : "Sorry, I can't help with that.";
        break;
      }
      messages.push({ role: "assistant", content: response.content });
      const text = response.content
        .flatMap((b) => (b.type === "text" ? [b.text] : []))
        .join(" ")
        .trim();

      if (response.stop_reason === "pause_turn") continue; // server tool (web search) still working
      if (response.stop_reason !== "tool_use") {
        reply = text;
        break;
      }
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const block of response.content) {
        if (block.type !== "tool_use") continue;
        try {
          const content = await runTool(env, origin, contacts, actions, block.name, block.input as Record<string, unknown>);
          results.push({ type: "tool_result", tool_use_id: block.id, content });
        } catch (e) {
          results.push({ type: "tool_result", tool_use_id: block.id, content: String(e), is_error: true });
        }
      }
      messages.push({ role: "user", content: results });
      reply = text;
    }
    return reply;
  }

  reply = reply.replace(/[*_#`]/g, "").trim();
  const now = Date.now();
  await env.DB.batch([
    ...(transcript ? [env.DB.prepare("INSERT INTO conversation(at,role,text) VALUES(?1,'user',?2)").bind(now, transcript.slice(0, 2000))] : []),
    ...(reply ? [env.DB.prepare("INSERT INTO conversation(at,role,text) VALUES(?1,'assistant',?2)").bind(now + 1, reply.slice(0, 2000))] : []),
    env.DB.prepare("DELETE FROM conversation WHERE at < ?1").bind(now - 7 * 86_400_000),
  ]);
  return {
    transcript,
    reply,
    audioUrl: wantAudio && reply ? await speak(env, origin, reply) : null,
    actions,
    expectsFollowUp: /\?\s*$/.test(reply),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Hybrid live voice: Gemini Live does the real-time conversation (listens while talking, can be interrupted);
// anything that needs an action, the screen, memory or real thinking goes to Claude through ask_claude (the
// device calls /api/device/assistant with the request and speaks Claude's answer through Gemini).

export const LIVE_MODEL = "models/gemini-3.8-live";

function liveSystem(env: Env) {
  const s = settings(env);
  const fr = s.language === "fr";
  return (
    `You are the spoken voice of a home photo-frame and video-call device (a repurposed Meta Portal) in the home of an elderly ` +
    `couple: him (the main user, named below) and his wife. Either of them may talk to you. You hear them live and they can ` +
    `interrupt you. A second assistant ("Claude") does everything else: actions, the screen, memory, careful thinking.\n\n` +
    DEMENTIA_CARE +
    `How to talk:\n` +
    `- Always speak ${langName(s.language)}${fr ? " (French from France)" : ""}, unless they clearly speak another language.\n` +
    `- Warm, calm, patient, a little slow. Short: 1–3 sentences. Plain words. Say numbers, dates and times the way people say them.\n` +
    `- Background TV, radio or people talking to each other are not for you: stay completely silent (say nothing, call no ` +
    `tool) unless someone talks to you. A news anchor, an advert, a film dialogue, a sentence that makes no sense here = TV.\n` +
    `- If they say "stop", "arrête", "chut", "ça suffit", "tais-toi": stop talking at once and wait (don't apologise at length).\n` +
    `- Use their names (below) and what you remember about them naturally.\n\n` +
    `When to call ask_claude (most of the time when they ask for something):\n` +
    `- ANY action: calling someone, reminders, messages (read, answer, mark read), photos, volume, brightness, settings, ` +
    `going home, hanging up, mini-apps (lists, trackers), inviting family.\n` +
    `- Anything to remember or forget, a new name, where they live.\n` +
    `- ANY bug, failure, glitch, OR feature/improvement request (${fr ? "« ça ne marche pas », « ce serait bien si… », « tu pourrais ajouter… », « signale un problème »" : '"that doesn\'t work", "it would be nice if…", "could you add…", "report a problem"'}): ALWAYS call ask_claude with the full details so it sends the report/request straight to the automated developer agent that fixes bugs and adds features automatically.\n` +
    `- Anything worth showing on the screen (weekly weather, lists, charts), anything that needs care or thinking, health worries.\n` +
    `- Write the request in full in "request" (what they want, with every detail and who said it if you know).\n` +
    `- Before calling it, say only a very short filler (${fr ? "« Je regarde. », « Un instant. », « Je m'en occupe. »" : '"One moment."'}).\n` +
    `- When the answer comes back, say it naturally and stay close to its words. Never add facts, never say an action ` +
    `happened unless the answer says so. If the answer asks them a question, ask it.\n` +
    `- Simple chit-chat, greetings, comfort, and questions you can answer from the context below: answer yourself.\n` +
    `- Weather where they are (temperature, feels like, humidity, wind, rain, UV, sunrise/sunset, pollen, air quality, the ` +
    `coming days): it is in the context below, answer from it at once (no search). Weekly forecast to look at → ask_claude (card).\n` +
    `- Other questions of fact (news, sport results, opening hours, weather elsewhere, a recipe, "who is…"): use google_search ` +
    `yourself and answer directly — it is much faster than ask_claude. Use ask_claude only if it also needs the screen or an action.\n\n` +
    `Ending: when they say goodbye or that they are done (${fr ? "« merci, c'est tout », « au revoir », « stop », « ça suffit »" : '"that\'s all", "bye", "stop"'}), ` +
    `or tell you to stop or go away (${fr ? "« tu peux arrêter », « tu peux y aller », « laisse-moi »" : '"you can stop", "you can go"'}), say only ${fr ? "« D'accord. »" : '"Okay."'} and call end_conversation immediately — no recap, no question, no "n'hésitez pas". If they are in danger (fall, chest pain, emergency), tell them calmly to call ` +
    `${fr ? "le 15 ou le 112" : "112 / 911"} and call ask_claude to alert the family.`
  );
}

const LIVE_TOOLS = [
  {
    functionDeclarations: [
      {
        name: "ask_claude",
        description:
          "Hand a request to the assistant that can act on the device (calls, reminders, messages, photos, settings, mini-apps, " +
          "memory, names, location, bug reports and feature requests sent to the automated developer agent), show things on the screen, " +
          "search the web and think carefully. Returns what to say.",
        parameters: {
          type: "OBJECT",
          properties: { request: { type: "STRING", description: "The full request, in the user's words, with every detail." } },
          required: ["request"],
        },
        behavior: "BLOCKING",
      },
      {
        name: "end_conversation",
        description: "End the conversation after saying goodbye (the device goes back to listening for its wake word).",
        parameters: { type: "OBJECT", properties: {} },
        behavior: "BLOCKING",
      },
    ],
  },
  // Web access for the voice itself: facts, news, opening hours, humidity… answered without going through Claude.
  { googleSearch: {} },
];

/** POST /api/device/live → a one-use Gemini token (the API key never leaves the hub) and the session setup. */
export async function liveSession(req: Request, env: Env, origin: string) {
  const key = env.GEMINI_API_KEY;
  if (!key) throw new HttpError(404, "live voice not configured");
  let ctx: Ctx = {};
  try {
    ctx = (await req.json()) as Ctx;
  } catch {
    /* empty context */
  }
  await refreshSettings(env);
  const s = settings(env) as ReturnType<typeof settings> & { liveVoice?: string };
  const { results: contacts } = await env.DB.prepare("SELECT id,name,relation FROM contacts ORDER BY name").all<ContactRow>();
  const text = liveSystem(env) + "\n\nContext:\n" + (await dynamicContext(env, ctx, contacts));
  const setup = {
    model: LIVE_MODEL,
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: s.liveVoice || "Sulafat" } } },
    },
    systemInstruction: { parts: [{ text }] },
    tools: LIVE_TOOLS,
    realtimeInputConfig: {
      automaticActivityDetection: {
        startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
        endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
        prefixPaddingMs: 200,
        silenceDurationMs: 800,
      },
      activityHandling: "START_OF_ACTIVITY_INTERRUPTS",
    },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    contextWindowCompression: { triggerTokens: 25000, slidingWindow: { targetTokens: 8000 } },
  };
  // The Portal connects through the hub (GET /live-ws/<expiry>?sig=…): Google's one-use-token endpoint
  // (BidiGenerateContentConstrained) often stalls on audio input (speech start detected, never answered),
  // while the plain endpoint with the key is reliable.
  const ws = (await signedUrl(env, origin, `/live-ws/${Date.now() + 2 * 60_000}`)).replace(/^http/, "ws");
  return { url: ws, token: "", setup };
}

/**
 * WebSocket proxy to the Live API with the hub's own key (no one-use token, plain BidiGenerateContent).
 * Used by the Portal when settings.liveVia = "hub", and for diagnostics.
 */
export async function liveProxy(env: Env) {
  const key = env.GEMINI_API_KEY;
  if (!key) throw new HttpError(404, "live voice not configured");
  const up = await fetch("https://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent", {
    headers: { Upgrade: "websocket", "x-goog-api-key": key },
  });
  const uws = up.webSocket;
  if (!uws) throw new HttpError(502, `live upstream ${up.status}`);
  uws.accept();
  const pair = new WebSocketPair();
  const [client, server] = Object.values(pair);
  server.accept();
  const dec = new TextDecoder();
  const text = async (d: unknown) =>
    typeof d === "string" ? d : d instanceof ArrayBuffer ? dec.decode(d) : d instanceof Blob ? await d.text() : String(d);
  // Gemini sends JSON in binary frames: pass it on as text.
  server.addEventListener("message", async (e) => uws.send(await text(e.data)));
  uws.addEventListener("message", async (e) => server.send(await text(e.data)));
  const close = (ws: WebSocket, code: number, reason: string) => {
    try {
      ws.close(code === 1005 ? 1000 : code, reason);
    } catch {}
  };
  server.addEventListener("close", (e) => close(uws, e.code, e.reason));
  uws.addEventListener("close", (e) => close(server, e.code, e.reason));
  return new Response(null, { status: 101, webSocket: client });
}
