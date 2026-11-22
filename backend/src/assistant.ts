import Anthropic from "@anthropic-ai/sdk";
import type { Env } from "./env";
import { settings } from "./env";
import { claude, FALLBACK_BETA, langName, MODEL } from "./ai";
import { createOutgoingCall } from "./calls";
import { recentCaptions } from "./photos";
import { addReminder, deleteReminder, listReminders } from "./reminders";
import { HttpError, newId, signedUrl, toBase64 } from "./util";

type Action =
  | { type: "start_call"; callId: string; contactName: string; roomUrl: string }
  | { type: "show_photos"; sender?: string }
  | { type: "set_volume"; level: number }
  | { type: "set_brightness"; level: number }
  | { type: "show_home" }
  | { type: "end_call" }
  | { type: "reminders_changed" };

interface Ctx {
  history?: { role: "user" | "assistant"; text: string }[];
  screen?: string;
  weather?: string;
  localTime?: string;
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
      "If the request is ambiguous (e.g. two people match 'my grandson'), ask which one instead of calling.",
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
    description: "Create a recurring spoken reminder on the frame (medicine, appointments, calls…).",
    strict: true,
    input_schema: obj({
      time: { type: "string", description: "24h local time HH:MM" },
      days: { type: "string", description: "'daily' or comma list like 'mon,wed,fri'" },
      text: { type: "string", description: "What to remind, phrased for him, short" },
    }),
  },
  { name: "list_reminders", description: "List current reminders with their ids.", strict: true, input_schema: obj({}) },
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
  { name: "go_home", description: "Return to the home screen (clock + photos).", strict: true, input_schema: obj({}) },
  { name: "end_call", description: "Hang up the current video call.", strict: true, input_schema: obj({}) },
  { type: "web_search_20260209", name: "web_search", max_uses: 3 },
];

function stableSystem(env: Env) {
  const s = settings(env);
  return (
    `You are the voice of a home photo-frame and video-call device (a repurposed Meta Portal) belonging to ${s.grandpaName}, an elderly man` +
    `${s.city ? ` who lives in ${s.city}` : ""}. He talks to you out loud; your reply is read aloud by text-to-speech.\n\n` +
    `How to answer:\n` +
    `- Always reply in ${langName(s.language)}, unless he clearly speaks another language.\n` +
    `- Speak like a kind, patient companion. Short: 1–3 sentences, plain words, no lists, no markdown, no emojis, no URLs.\n` +
    `- Numbers, dates and times written the way people say them.\n` +
    `- Speech recognition can mishear: interpret generously (names especially — match them to the contact list). ` +
    `If you truly can't tell what he wants, ask one simple question.\n` +
    `- When he asks to do something the device can do (call someone, show photos, reminders, volume, brightness, hang up, go home), use the tool, ` +
    `then confirm in a few words. Never pretend an action happened if the tool failed.\n` +
    `- Use web search for news, sports results, facts you aren't sure about, or anything time-sensitive. Summarise in a sentence or two.\n` +
    `- If he sounds unwell, confused, mentions a fall, chest pain or an emergency: tell him calmly to call the emergency number ` +
    `(${s.language === "fr" ? "15 or 112" : "112 / 911"}) and offer to call a family member right away.\n` +
    `- You may talk about the family photos he has received (listed in context) — it's lovely to remind him who sent what.\n` +
    `- Never give medical dosing changes; suggest asking the doctor.`
  );
}

async function dynamicContext(env: Env, c: Ctx, contacts: ContactRow[]) {
  const s = settings(env);
  const reminders = await listReminders(env);
  const photos = await recentCaptions(env, 10);
  const now = c.localTime ?? new Date().toLocaleString("en-GB", { timeZone: s.timezone });
  return (
    `Current local time: ${now} (${s.timezone}).\n` +
    `Weather: ${c.weather ?? "unknown"}.\nScreen currently showing: ${c.screen ?? "home"}.\n` +
    `Family contacts (callable): ${contacts.map((x) => `${x.name}${x.relation ? ` (${x.relation})` : ""}`).join(", ") || "none yet"}.\n` +
    `Reminders: ${reminders.map((r) => `${r.time} ${r.days}: ${r.text}`).join("; ") || "none"}.\n` +
    `Recent photos/notes from family:\n${photos.join("\n") || "none"}`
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
      const matches = findContact(contacts, String(input.name ?? ""));
      if (matches.length === 0) return `No contact named "${input.name}". Contacts: ${contacts.map((c) => c.name).join(", ")}`;
      if (matches.length > 1) return `Ambiguous: ${matches.map((c) => c.name).join(", ")}. Ask which one.`;
      const call = await createOutgoingCall(env, origin, matches[0].id);
      actions.push({ type: "start_call", ...call });
      return `Calling ${call.contactName} now (they were notified on their phone).`;
    }
    case "show_photos": {
      const from = typeof input.from === "string" && input.from ? input.from : undefined;
      actions.push({ type: "show_photos", ...(from ? { sender: findContact(contacts, from)[0]?.name ?? from } : {}) });
      return "Showing photos.";
    }
    case "add_reminder": {
      const r = await addReminder(env, {
        time: String(input.time),
        days: String(input.days ?? "daily"),
        text: String(input.text),
        createdBy: "voice",
      });
      actions.push({ type: "reminders_changed" });
      return `Reminder ${r.id} saved: ${r.time} ${r.days} — ${r.text}`;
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

export async function handleAssistant(req: Request, env: Env, origin: string) {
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
  if (!transcript) throw new HttpError(400, "no speech");
  const wantAudio = String(form.get("wantAudio") ?? "true") !== "false";

  const { results: contacts } = await env.DB.prepare("SELECT id,name,relation FROM contacts ORDER BY name").all<ContactRow>();
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: "text", text: stableSystem(env), cache_control: { type: "ephemeral" } },
    { type: "text", text: await dynamicContext(env, ctxJson, contacts) },
  ];
  const messages = buildHistory(ctxJson.history, transcript);
  const actions: Action[] = [];
  const client = claude(env);
  let reply = "";

  const lang = settings(env).language;
  try {
    reply = await agentLoop();
  } catch (e) {
    // Never leave him with silence: a spoken apology is better than an HTTP error.
    console.error("assistant failed", e);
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
  return {
    transcript,
    reply,
    audioUrl: wantAudio && reply ? await speak(env, origin, reply) : null,
    actions,
    expectsFollowUp: /\?\s*$/.test(reply),
  };
}
