import type { Env } from "./env";
import { settings } from "./env";
import { createIncomingCall } from "./calls";
import { storeNote, storePhoto } from "./photos";
import { addReminder, deleteReminder, listReminders } from "./reminders";
import { HttpError, newId, safeEqual } from "./util";

const api = (env: Env, method: string, body: unknown) =>
  fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

export async function sendTelegram(env: Env, chatId: string, text: string) {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  const res = await api(env, "sendMessage", { chat_id: chatId, text, disable_web_page_preview: true });
  if (!res.ok) console.error("telegram sendMessage failed", res.status, await res.text());
}

async function downloadFile(env: Env, fileId: string): Promise<ArrayBuffer | null> {
  const res = await api(env, "getFile", { file_id: fileId });
  const data = (await res.json()) as { ok: boolean; result?: { file_path?: string } };
  if (!data.ok || !data.result?.file_path) return null;
  const file = await fetch(`https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${data.result.file_path}`);
  return file.ok ? file.arrayBuffer() : null;
}

interface TgMessage {
  chat: { id: number };
  from?: { first_name?: string };
  text?: string;
  caption?: string;
  photo?: { file_id: string; width: number; height: number }[];
  document?: { file_id: string; mime_type?: string };
}

interface ContactRow {
  id: string;
  name: string;
}

export async function handleTelegram(req: Request, env: Env, ctx: ExecutionContext, origin: string, pathSecret: string) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) throw new HttpError(404, "telegram not configured");
  const headerSecret = req.headers.get("x-telegram-bot-api-secret-token");
  if (!safeEqual(pathSecret, env.TELEGRAM_WEBHOOK_SECRET) || !safeEqual(headerSecret, env.TELEGRAM_WEBHOOK_SECRET))
    throw new HttpError(401, "bad secret");

  const update = (await req.json()) as { message?: TgMessage };
  const msg = update.message;
  if (!msg) return new Response("ok");
  ctx.waitUntil(processMessage(env, ctx, origin, msg).catch((e) => console.error("telegram", e)));
  return new Response("ok");
}

async function processMessage(env: Env, ctx: ExecutionContext, origin: string, msg: TgMessage) {
  const chatId = String(msg.chat.id);
  const reply = (t: string) => sendTelegram(env, chatId, t);
  const s = settings(env);
  const text = (msg.text ?? "").trim();
  const contact = await env.DB.prepare("SELECT id,name FROM contacts WHERE telegram_chat_id=?1").bind(chatId).first<ContactRow>();

  if (text.startsWith("/join")) {
    // /join <passcode> <Name> [relation…]
    const [, code, name, ...rel] = text.split(/\s+/);
    if (!safeEqual(code, env.FAMILY_PASSCODE) || !name) return reply("Usage: /join <family passcode> <YourName> [relation]");
    const relation = rel.join(" ") || null;
    if (contact) {
      await env.DB.prepare("UPDATE contacts SET name=?1, relation=?2 WHERE id=?3").bind(name, relation, contact.id).run();
    } else {
      await env.DB.prepare("INSERT INTO contacts(id,name,relation,telegram_chat_id,created_at) VALUES(?1,?2,?3,?4,?5)")
        .bind(newId("c"), name, relation, chatId, Date.now())
        .run();
    }
    return reply(
      `Welcome ${name}! You're now in ${s.grandpaName}'s contacts.\n` +
        `• Send photos → they appear on the frame\n• Send text → shown as a note\n• /call → video call ${s.grandpaName}\n` +
        `• /photo (send with a photo caption "/photo") → set your contact picture\n• /remind 08:00 Take pills · /reminders · /forget <id>`,
    );
  }

  if (!contact) return reply("Hi! Ask the family for the passcode and send: /join <passcode> <YourName>");

  const largestPhoto = msg.photo?.at(-1)?.file_id;
  const imageDoc = msg.document?.mime_type?.startsWith("image/") ? msg.document.file_id : undefined;
  const fileId = largestPhoto ?? imageDoc;

  if (fileId) {
    const bytes = await downloadFile(env, fileId);
    if (!bytes) return reply("Sorry, I couldn't download that photo.");
    if ((msg.caption ?? "").trim() === "/photo") {
      const key = `contacts/${contact.id}`;
      await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: msg.document?.mime_type ?? "image/jpeg" } });
      await env.DB.prepare("UPDATE contacts SET photo_r2_key=?1 WHERE id=?2").bind(key, contact.id).run();
      return reply("Contact picture updated ✅");
    }
    await storePhoto(env, ctx, {
      bytes,
      contentType: msg.document?.mime_type ?? "image/jpeg",
      source: "telegram",
      sender: contact.name,
      text: msg.caption ?? null,
    });
    return reply(`📸 Sent to ${s.grandpaName}'s frame.`);
  }

  if (text === "/call") {
    const { familyUrl } = await createIncomingCall(env, origin, contact.name);
    return reply(`📞 Ringing ${s.grandpaName}… Join here: ${familyUrl}`);
  }
  if (text.startsWith("/remind")) {
    const m = text.match(/^\/remind\s+(\d{1,2}):(\d{2})\s+(.+)$/);
    if (!m) return reply("Usage: /remind 08:00 Take your blood pressure pill");
    const r = await addReminder(env, { time: `${m[1].padStart(2, "0")}:${m[2]}`, days: "daily", text: m[3], createdBy: contact.name });
    return reply(`⏰ Reminder ${r.id} set for ${r.time} every day.`);
  }
  if (text === "/reminders") {
    const list = await listReminders(env);
    return reply(list.length ? list.map((r) => `${r.id} · ${r.time} (${r.days}) ${r.text}`).join("\n") : "No reminders.");
  }
  if (text.startsWith("/forget")) {
    const id = text.split(/\s+/)[1];
    return reply((await deleteReminder(env, id)) ? "Deleted." : "No reminder with that id.");
  }
  if (text.startsWith("/")) return reply("Commands: /call, /remind 08:00 text, /reminders, /forget <id>");
  if (text) {
    await storeNote(env, contact.name, text, "telegram");
    return reply(`💬 Your note is on ${s.grandpaName}'s frame.`);
  }
}
