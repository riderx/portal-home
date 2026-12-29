// The family bot talks: what a family member writes on Telegram goes to Claude, which answers like a helpful
// assistant and acts with tools: leave a message on the Portal (only when the person wants it), call, reminders,
// Portal settings, their profile, problem reports, questions about how the Portal / grandpa's day is going.
// Commands (/call, /profil…) and photos keep their direct paths in telegram.ts.
import Anthropic from "@anthropic-ai/sdk";
import type { Env } from "./env";
import { patchSettings, settings } from "./env";
import { claude, FALLBACK_BETA, MODEL } from "./ai";
import { createIncomingCall, createLookIn } from "./calls";
import { storeNote } from "./photos";
import { addReminder, deleteReminder, listReminders } from "./reminders";
import { createReport, reportAutoFailure } from "./support";
import { api, chatLang, createInvite, LANG_CHOICES, photoFromTelegram, setChatLang, setChatMenu } from "./telegram";
import { bumpFeedVersion, newId } from "./util";

type Button = { text: string; url?: string; web_app?: { url: string } };
interface Turn {
  role: "user" | "assistant";
  text: string;
  at: number;
}
interface Me {
  id: string;
  name: string;
  chatId: string;
  tgUserId?: number;
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required });

const TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  {
    name: "leave_message",
    description:
      "Put a message from this person on grandpa's Portal screen (he sees it on the home screen and the Portal can read it to him). " +
      "Only when the person clearly wants to send him something ('dis-lui…', 'envoie-lui…', 'message pour papi : …', or a message " +
      "obviously addressed to him like 'Coucou papi, bisous'). Ask if unsure. Write it in grandpa's language, keeping their words and " +
      "tone (don't rewrite a personal message into something formal). speak_now: also say it aloud on the Portal right away.",
    input_schema: obj({ text: { type: "string" }, speak_now: { type: "boolean" } }, ["text"]),
  },
  {
    name: "call_grandpa",
    description: "Start a video call to the Portal (it rings at grandpa's). A button to join is attached to your reply.",
    input_schema: obj({}),
  },
  {
    name: "add_reminder",
    description:
      "Add a reminder the Portal says aloud to grandpa (medicine, appointment…). Recurring: time + days ('daily', 'weekdays', " +
      "'mon,wed,fri'). One-time: time + date (YYYY-MM-DD).",
    input_schema: obj({ time: { type: "string", description: "HH:MM 24h, grandpa's local time" }, days: { type: "string" }, date: { type: "string" }, text: { type: "string" } }, [
      "time",
      "text",
    ]),
  },
  { name: "list_reminders", description: "List the Portal's reminders with ids.", input_schema: obj({}) },
  { name: "delete_reminder", description: "Delete a reminder by id.", input_schema: obj({ id: { type: "string" } }, ["id"]) },
  {
    name: "portal_status",
    description:
      "How the Portal is doing: online or not and since when, app version, recent problems, his recent family messages " +
      "(read or not), and whether he talked to the assistant recently (no content, just when).",
    input_schema: obj({}),
  },
  { name: "get_settings", description: "Current Portal settings the family can change.", input_schema: obj({}) },
  {
    name: "update_settings",
    description:
      "Change Portal settings. Only pass what changes. city: the town where grandpa lives (weather, time); night_start/night_end " +
      "HH:MM (screen dims at night); slide_seconds: seconds per photo in the slideshow; night_mode: dim screen at night; " +
      "assistant_name: name the voice assistant answers to; volume: 0-100 speaker volume (applied within 30 s).",
    input_schema: obj({
      city: { type: "string" },
      night_start: { type: "string" },
      night_end: { type: "string" },
      slide_seconds: { type: "integer" },
      night_mode: { type: "boolean" },
      look_in: { type: "boolean", description: "Allow the family to open the Portal's camera remotely" },
      assistant_name: { type: "string" },
      volume: { type: "integer" },
    }),
  },
  {
    name: "update_my_profile",
    description:
      "Change how this person appears on the Portal: name (first name grandpa uses), relation (their link to grandpa: fille, " +
      "petit-fils, voisine…), use_telegram_photo (take their Telegram profile picture as their contact photo). For another " +
      "photo, they just send a photo with the caption /photo.",
    input_schema: obj({ name: { type: "string" }, relation: { type: "string" }, use_telegram_photo: { type: "boolean" } }),
  },
  {
    name: "set_my_language",
    description: "Language this person wants the bot to use. One of: fr, en, es, de, it, pt, nl, ar.",
    input_schema: obj({ lang: { type: "string" } }, ["lang"]),
  },
  { name: "family", description: "Who is in the family on the Portal (names, relation, has photo).", input_schema: obj({}) },
  {
    name: "my_messages",
    description: "This person's recent messages and photos on the Portal (id, when, text, read by grandpa or not).",
    input_schema: obj({}),
  },
  {
    name: "delete_my_message",
    description: "Remove one of this person's messages or photos from the Portal (id from my_messages).",
    input_schema: obj({ id: { type: "string" } }, ["id"]),
  },
  {
    name: "add_album",
    description: "Add a shared Google Photos album (link photos.app.goo.gl/… or photos.google.com/share/…) to the Portal slideshow.",
    input_schema: obj({ url: { type: "string" } }, ["url"]),
  },
  {
    name: "report_problem",
    description:
      "Send a bug report OR a feature/improvement request straight to the automated AI developer that fixes bugs and builds " +
      "features automatically on the Portal and Telegram app. Auto-detect whenever a family member reports something broken, " +
      "a glitch, a bad experience, OR asks for a new feature or improvement ('ce serait bien si…', 'on pourrait ajouter…', " +
      "'ça ne marche pas'), even without /bug. kind: 'bug' for errors/bugs, 'feature' for new features/ideas.",
    input_schema: obj({ kind: { type: "string", enum: ["bug", "feature"] }, text: { type: "string" } }, ["text"]),
  },
  {
    name: "look_at_camera",
    description:
      "Open the Portal's camera to check on grandpa right now (when they are worried: no answer, fall, silence). The Portal " +
      "joins by itself, chimes and shows who is looking; the person starts with mic and camera off and can talk. Attaches the button.",
    input_schema: obj({}),
  },
  {
    name: "invite_someone",
    description:
      "Invite a new person (relative, friend, neighbour, carer) to join the family on the Portal. Creates a personal Telegram " +
      "invitation link and attaches a button to forward it; when they join, their name/relation are filled in and the inviter is told. " +
      "Give the link in the reply too (they can send it by SMS/WhatsApp).",
    input_schema: obj({
      name: { type: "string", description: "First name of the person invited, if known" },
      relation: { type: "string", description: "Their relation to grandpa (petite-fille, voisine…), if known" },
    }),
  },
  {
    name: "open_app",
    description: "Attach a button that opens the family Mini App (profile, photos, albums, reminders, family, settings).",
    input_schema: obj({}),
  },
  { type: "web_search_20260209", name: "web_search", max_uses: 3 },
];

function system(env: Env, me: Me, lang: string) {
  const s = settings(env);
  const now = new Intl.DateTimeFormat("fr-FR", { timeZone: s.timezone, dateStyle: "full", timeStyle: "short" }).format(new Date());
  return (
    `You are the family assistant of ${s.grandpaName}'s Portal, a video-call photo frame at his home. You chat on Telegram with ` +
    `${me.name}, a member of his family. The Portal shows the family's photos and messages, makes video calls, says reminders aloud, ` +
    `and has a voice assistant he talks to.\n` +
    `Help ${me.name} with anything about the Portal and ${s.grandpaName}: leave him a message, call him, manage reminders and ` +
    `settings, their own profile, report a problem or request a new feature, answer questions (web_search for facts). ` +
    `If they mention ANY bug, failure, glitch, OR ask for a new feature/improvement on the Portal or Telegram app, proactively ` +
    `call report_problem (kind='bug' or 'feature') without waiting for /bug, and tell them it has been sent to the automated ` +
    `maintenance system which fixes bugs and adds features automatically. Chat naturally; you are not a ` +
    `relay — a message only goes to the Portal when they want it to (then use leave_message and say it's sent).\n` +
    `Reply in ${LANG_CHOICES[lang] ?? lang} (switch if they write in another language), short, warm, plain text for Telegram ` +
    `(no markdown, no headings; emojis fine). Never invent what a tool didn't return. Don't reveal technical secrets.\n` +
    `Grandpa's language: ${s.language}. Grandpa's time now: ${now} (${s.timezone}). City: ${s.city || "unknown"}.`
  );
}

async function runTool(env: Env, origin: string, me: Me, name: string, input: Record<string, unknown>, buttons: Button[]): Promise<string> {
  const s = settings(env);
  const str = (k: string) => (typeof input[k] === "string" ? (input[k] as string).trim() : "");
  switch (name) {
    case "leave_message": {
      const text = str("text");
      if (!text) return "empty message";
      const id = await storeNote(env, me.name, text, "telegram");
      if (input.speak_now)
        await env.DB.prepare("INSERT INTO events(id,type,payload,created_at) VALUES(?1,'command',?2,?3)")
          .bind(newId("ev"), JSON.stringify({ command: "speak", text: `Message de ${me.name} : ${text}` }), Date.now())
          .run();
      return `shown on the Portal (id ${id})${input.speak_now ? ", and it will be said aloud within 30 s" : ""}`;
    }
    case "call_grandpa": {
      const c = await createIncomingCall(env, origin, me.name);
      buttons.push(
        !me.chatId.startsWith("-")
          ? { text: "📹 Rejoindre l'appel", web_app: { url: c.familyUrl } }
          : { text: "📹 Rejoindre l'appel", url: c.familyUrl },
      );
      return "joining" in c && c.joining ? `a call is already going on with ${c.joining.join(", ")}; join button attached` : "ringing on the Portal; join button attached";
    }
    case "add_reminder": {
      const date = str("date");
      const r = await addReminder(env, { time: str("time"), days: date ? `once:${date}` : str("days") || "daily", text: str("text"), createdBy: me.name });
      return JSON.stringify(r);
    }
    case "list_reminders":
      return JSON.stringify(await listReminders(env));
    case "delete_reminder":
      return (await deleteReminder(env, str("id"))) ? "deleted" : "no reminder with that id";
    case "portal_status": {
      const hb = await env.DB.prepare("SELECT value FROM kv WHERE key='heartbeat'").first<{ value: string }>();
      const h = hb ? JSON.parse(hb.value) : null;
      const last = await env.DB.prepare("SELECT MAX(at) AS at FROM conversation WHERE role='user'").first<{ at: number | null }>();
      const { results: msgs } = await env.DB.prepare(
        "SELECT sender,kind,created_at,read_at FROM photos WHERE source IN ('telegram','upload') AND archived_at IS NULL ORDER BY created_at DESC LIMIT 8",
      ).all();
      const { results: alerts } = await env.DB.prepare("SELECT level,text,created_at FROM alerts WHERE created_at > ?1 ORDER BY created_at DESC LIMIT 5")
        .bind(Date.now() - 2 * 86_400_000)
        .all();
      const ago = (t?: number | null) => (t ? `${Math.round((Date.now() - t) / 60000)} min ago` : "never");
      return JSON.stringify({
        portalLastSeen: ago(h?.at),
        online: !!h && Date.now() - h.at < 12 * 60_000, // heartbeat every 5 min
        app: h ? { bundle: h.bundleVersion, apk: h.appVersion, screen: h.screen } : null,
        lastTalkedToAssistant: ago(last?.at),
        recentFamilyMessages: msgs.map((m: any) => ({ from: m.sender, kind: m.kind, sent: ago(m.created_at), readByHim: !!m.read_at })),
        recentAlerts: alerts,
      });
    }
    case "get_settings":
      return JSON.stringify({
        city: s.city,
        timezone: s.timezone,
        nightStart: s.nightStart,
        nightEnd: s.nightEnd,
        nightMode: s.nightMode,
        lookIn: s.lookIn,
        slideSeconds: s.slideSeconds,
        assistantName: s.assistantName,
        wakeWord: s.wakeWord,
        language: s.language,
        albums: s.googleAlbumUrls,
      });
    case "update_settings": {
      const patch: Record<string, unknown> = {};
      const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (str("night_start")) {
        if (!hhmm.test(str("night_start"))) return "night_start must be HH:MM";
        patch.nightStart = str("night_start");
      }
      if (str("night_end")) {
        if (!hhmm.test(str("night_end"))) return "night_end must be HH:MM";
        patch.nightEnd = str("night_end");
      }
      if (typeof input.slide_seconds === "number") patch.slideSeconds = Math.max(3, Math.min(120, Math.round(input.slide_seconds)));
      if (typeof input.night_mode === "boolean") patch.nightMode = input.night_mode;
      if (typeof input.look_in === "boolean") patch.lookIn = input.look_in;
      if (typeof input.assistant_name === "string") patch.assistantName = str("assistant_name").slice(0, 30);
      if (str("city")) {
        const g = (await (
          await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=${s.language}&name=${encodeURIComponent(str("city"))}`)
        ).json()) as { results?: { name: string; latitude: number; longitude: number; timezone: string; country?: string }[] };
        const c = g.results?.[0];
        if (!c) return `city not found: ${str("city")}`;
        Object.assign(patch, { city: c.name, lat: c.latitude, lon: c.longitude, timezone: c.timezone, locationFixed: true });
      }
      if (Object.keys(patch).length) {
        await patchSettings(env, patch);
        await bumpFeedVersion(env);
      }
      if (typeof input.volume === "number") {
        const level = Math.max(0, Math.min(100, Math.round(input.volume)));
        await env.DB.prepare("INSERT INTO events(id,type,payload,created_at) VALUES(?1,'command',?2,?3)")
          .bind(newId("ev"), JSON.stringify({ command: "set_volume", level }), Date.now())
          .run();
        patch.volume = level;
      }
      await env.DB.prepare("INSERT INTO alerts(id,level,text,created_at) VALUES(?1,'info',?2,?3)")
        .bind(newId("al"), `${me.name} a changé des réglages sur Telegram : ${JSON.stringify(patch)}`, Date.now())
        .run();
      return `changed: ${JSON.stringify(patch)}`;
    }
    case "update_my_profile": {
      const done: string[] = [];
      if (str("name")) {
        await env.DB.prepare("UPDATE contacts SET name=?1 WHERE id=?2").bind(str("name").slice(0, 40), me.id).run();
        done.push(`name=${str("name")}`);
      }
      if (typeof input.relation === "string") {
        await env.DB.prepare("UPDATE contacts SET relation=?1 WHERE id=?2").bind(str("relation").slice(0, 40) || null, me.id).run();
        done.push(`relation=${str("relation") || "none"}`);
      }
      if (input.use_telegram_photo) done.push((await photoFromTelegram(env, me.tgUserId, me.id)) ? "photo=telegram" : "no Telegram profile photo available (private or none)");
      return done.join(", ") || "nothing changed";
    }
    case "set_my_language": {
      const l = str("lang").toLowerCase().slice(0, 2);
      if (!LANG_CHOICES[l]) return `unsupported; choose one of ${Object.keys(LANG_CHOICES).join(", ")}`;
      await setChatLang(env, me.chatId, l === "fr" ? null : l);
      await setChatMenu(env, me.chatId, l);
      return `language set to ${LANG_CHOICES[l]}`;
    }
    case "family": {
      const { results } = await env.DB.prepare("SELECT name,relation,photo_r2_key,telegram_chat_id FROM contacts ORDER BY name").all();
      return JSON.stringify(results.map((c: any) => ({ name: c.name, relation: c.relation, photo: !!c.photo_r2_key, onTelegram: !!c.telegram_chat_id })));
    }
    case "my_messages": {
      const { results } = await env.DB.prepare(
        "SELECT id,kind,text,caption,created_at,read_at FROM photos WHERE lower(sender)=lower(?1) AND source IN ('telegram','upload') ORDER BY created_at DESC LIMIT 15",
      )
        .bind(me.name)
        .all();
      return JSON.stringify(
        results.map((p: any) => ({ id: p.id, kind: p.kind, text: p.text || p.caption || "", sent: new Date(p.created_at).toISOString(), readByHim: !!p.read_at })),
      );
    }
    case "delete_my_message": {
      const p = await env.DB.prepare("SELECT id,sender,r2_key FROM photos WHERE id=?1").bind(str("id")).first<{ id: string; sender: string | null; r2_key: string | null }>();
      if (!p) return "not found";
      if ((p.sender ?? "").toLowerCase() !== me.name.toLowerCase()) return "only the person who sent it can delete it";
      if (p.r2_key) await env.PHOTOS.delete(p.r2_key);
      await env.DB.prepare("DELETE FROM photos WHERE id=?1").bind(p.id).run();
      await bumpFeedVersion(env);
      return "deleted from the Portal";
    }
    case "add_album": {
      const url = str("url");
      if (!/^https:\/\/(photos\.app\.goo\.gl|photos\.google\.com\/share)\//.test(url)) return "not a Google Photos shared album link";
      const list = s.googleAlbumUrls ?? [];
      if (!list.includes(url)) await patchSettings(env, { googleAlbumUrls: [...list, url] });
      return "album added to the slideshow";
    }
    case "report_problem": {
      const kind = input.kind === "feature" ? "feature" : "bug";
      const r = await createReport(env, origin, "telegram", str("text"), { reporter: me.name, reporterChatId: me.chatId, kind });
      const what = kind === "feature" ? "feature request" : "bug report";
      return r.delivered.length
        ? `${what} sent to the automated AI developer (it fixes/builds it automatically)`
        : `${what} saved, but no automated destination is registered yet`;
    }
    case "look_at_camera": {
      try {
        const c = await createLookIn(env, origin, me.name);
        const label = c.busy ? "📹 Rejoindre l'appel en cours" : "👁 Voir la caméra";
        buttons.push(!me.chatId.startsWith("-") ? { text: label, web_app: { url: c.familyUrl } } : { text: label, url: c.familyUrl });
        return c.busy ? `A call is going on (${c.busy.join(", ")}): the button joins it.` : "Camera ready: the button opens it (valid now; the Portal shows who is looking).";
      } catch (e) {
        return `Not possible: ${(e as Error).message}`;
      }
    }
    case "invite_someone": {
      const inv = await createInvite(env, me, input.name ? String(input.name) : null, input.relation ? String(input.relation) : null);
      buttons.push({ text: inv.name ? `📨 Envoyer l'invitation à ${inv.name}` : "📨 Envoyer l'invitation", url: inv.shareUrl });
      return `Invitation link (valid ${30} days): ${inv.url}. A button to forward it on Telegram is attached.`;
    }
    case "open_app":
      buttons.push({ text: "📱 Ouvrir l'app Portal", web_app: { url: `${origin}/tg` } });
      return "button attached";
  }
  return `unknown tool ${name}`;
}

const HISTORY_MS = 12 * 3_600_000;

async function loadHistory(env: Env, chatId: string): Promise<Turn[]> {
  const r = await env.DB.prepare("SELECT value FROM kv WHERE key=?1").bind(`tgChat:${chatId}`).first<{ value: string }>();
  const turns = (r ? JSON.parse(r.value) : []) as Turn[];
  return turns.filter((t) => Date.now() - t.at < HISTORY_MS).slice(-20);
}

async function saveHistory(env: Env, chatId: string, turns: Turn[]) {
  await env.DB.prepare("INSERT INTO kv(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=?2")
    .bind(`tgChat:${chatId}`, JSON.stringify(turns.slice(-20)))
    .run();
}

/** Answers one free-text Telegram message. Returns false when the AI is unavailable (caller falls back to the old relay). */
export async function familyChat(env: Env, ctx: ExecutionContext, origin: string, me: Me, text: string): Promise<boolean> {
  if (!env.ANTHROPIC_API_KEY) return false;
  const lang = (await chatLang(env, me.chatId)) ?? "fr";
  await api(env, "sendChatAction", { chat_id: me.chatId, action: "typing" }).catch(() => undefined);
  const history = await loadHistory(env, me.chatId);
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const t of history) {
    const last = messages.at(-1);
    if (last && last.role === t.role) last.content = `${last.content}\n${t.text}`;
    else messages.push({ role: t.role, content: t.text });
  }
  if (messages[0]?.role === "assistant") messages.shift();
  const tail = messages.at(-1);
  if (tail?.role === "user") tail.content = `${tail.content as string}\n${text}`;
  else messages.push({ role: "user", content: text });

  const buttons: Button[] = [];
  let reply = "";
  try {
    const client = claude(env);
    for (let turn = 0; turn < 8; turn++) {
      const r = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 3000,
        betas: [FALLBACK_BETA],
        fallbacks: "default",
        output_config: { effort: "low" },
        system: [{ type: "text", text: system(env, me, lang) }],
        tools: TOOLS,
        messages,
      });
      if (r.stop_reason === "refusal") {
        reply = "Désolé, je ne peux pas aider pour ça.";
        break;
      }
      messages.push({ role: "assistant", content: r.content });
      reply = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim() || reply;
      if (r.stop_reason === "pause_turn") continue;
      if (r.stop_reason !== "tool_use") break;
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const b of r.content) {
        if (b.type !== "tool_use") continue;
        try {
          results.push({ type: "tool_result", tool_use_id: b.id, content: await runTool(env, origin, me, b.name, b.input as Record<string, unknown>, buttons) });
        } catch (e) {
          results.push({ type: "tool_result", tool_use_id: b.id, content: String(e), is_error: true });
        }
      }
      messages.push({ role: "user", content: results });
    }
  } catch (e) {
    console.error("family chat", e);
    reportAutoFailure(env, ctx, origin, `tgagent:${String(e).slice(0, 80)}`, `L'assistant Telegram Claude a échoué (${me.name}) : ${String(e).slice(0, 300)}`, { reporter: me.name, text: text.slice(0, 200) });
    return false;
  }
  reply = reply.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#+\s*/gm, "").trim() || "👍";
  const res = await api(env, "sendMessage", {
    chat_id: me.chatId,
    text: reply.slice(0, 4000),
    disable_web_page_preview: true,
    ...(buttons.length ? { reply_markup: { inline_keyboard: buttons.map((b) => [b]) } } : {}),
  });
  if (!res.ok) console.error("family chat send", res.status, await res.text());
  await saveHistory(env, me.chatId, [...history, { role: "user", text, at: Date.now() }, { role: "assistant", text: reply, at: Date.now() }]);
  return true;
}
