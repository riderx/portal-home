import type { Env } from "./env";
import { refreshSettings, settings } from "./env";
import { envForHomeId, homeIdForJoinCode } from "./homes";
import { createIncomingCall } from "./calls";
import { storeNote, storePhoto } from "./photos";
import { createReport, reportAutoFailure, toggleSupportChat } from "./support";
import { addReminder, deleteReminder, listReminders } from "./reminders";
import { HttpError, newId, safeEqual } from "./util";
import { claude, FALLBACK_BETA, langName, MODEL } from "./ai";
import { familyChat } from "./tgagent";

export const api = (env: Env, method: string, body: unknown) =>
  fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

/** The bot's @username (cached in kv), used for the join QR code. */
export async function botUsername(env: Env): Promise<string | null> {
  if (!env.TELEGRAM_BOT_TOKEN) return null;
  const row = await env.DB.prepare("SELECT value FROM kv WHERE key='botUsername'").first<{ value: string }>();
  if (row?.value) return row.value;
  const r = (await (await api(env, "getMe", {})).json()) as { ok: boolean; result?: { username?: string } };
  const name = r.result?.username ?? null;
  if (name) await env.DB.prepare("INSERT INTO kv(key,value) VALUES('botUsername',?1) ON CONFLICT(key) DO UPDATE SET value=?1").bind(name).run();
  return name;
}

export async function familyInvite(env: Env) {
  const bot = await botUsername(env);
  return bot ? { bot, code: env.FAMILY_PASSCODE, url: `https://t.me/${bot}?start=${encodeURIComponent(env.FAMILY_PASSCODE)}` } : null;
}

/** A personal invitation from a family member: "/start <code>_i<token>", optionally with the guest's name and relation. */
interface Invite {
  byId: string;
  byName: string;
  byChatId: string;
  name: string | null;
  relation: string | null;
  at: number;
  used?: boolean;
}
const INVITE_DAYS = 30;

export async function createInvite(env: Env, by: { id: string; name: string; chatId: string }, name?: string | null, relation?: string | null) {
  const bot = await botUsername(env);
  if (!bot) throw new HttpError(503, "Telegram bot not configured");
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const token = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => A[b % A.length]).join("");
  const inv: Invite = { byId: by.id, byName: by.name, byChatId: by.chatId, name: name?.trim().slice(0, 40) || null, relation: relation?.trim().slice(0, 40) || null, at: Date.now() };
  await env.DB.prepare("INSERT INTO kv(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=?2").bind(`invite:${token}`, JSON.stringify(inv)).run();
  const g = settings(env).grandpaName;
  const url = `https://t.me/${bot}?start=${encodeURIComponent(env.FAMILY_PASSCODE)}_i${token}`;
  const hello = inv.name ? `Bonjour ${inv.name} ! ` : "";
  const text = `${hello}${by.name} vous invite sur le Portal de ${g} : envoyez-lui des photos et des messages, et appelez-le en vidéo. Touchez le lien pour rejoindre la famille 👇`;
  return { url, text, shareUrl: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`, name: inv.name };
}

/** "/start" payload → family code + optional personal invitation token. */
export function parseStart(payload: string): { code: string; token: string | null } {
  const m = /^(.+)_i([A-Za-z0-9]{8})$/.exec(payload.trim());
  return m ? { code: m[1], token: m[2] } : { code: payload.trim(), token: null };
}

async function takeInvite(env: Env, token: string | null): Promise<Invite | null> {
  if (!token) return null;
  const row = await env.DB.prepare("SELECT value FROM kv WHERE key=?1").bind(`invite:${token}`).first<{ value: string }>();
  if (!row) return null;
  const inv = JSON.parse(row.value) as Invite;
  if (Date.now() - inv.at > INVITE_DAYS * 86400_000) return null;
  return inv;
}

/** French command menu + description for the family bot (POST /api/admin/telegram/setup). */
/** Bot menu + description in each supported language (Telegram shows the one matching the app's language). */
function botTexts(lang: string, name: string) {
  const T: Record<string, [string[], string, string]> = {
    fr: [[`Appel vidéo avec ${name}`, "Ajouter un rappel : /remind 08:00 texte", "Voir les rappels", "Supprimer un rappel : /forget <numéro>", "Signaler un problème : /bug texte", "Recevoir les signalements techniques", "Choisir votre langue", "Mon profil : photo, nom, lien"],
      `Le Portal de ${name}. Envoyez des photos : elles s'affichent chez lui. Écrivez-moi comme à une personne : je lui transmets vos messages, j'appelle, je gère ses rappels et les réglages du Portal. Recevez ses alertes (médicament oublié, malaise…). Pour rejoindre : scannez le QR code affiché sur le Portal.`,
      `Photos, messages et alertes du Portal de ${name}`],
    en: [[`Video call with ${name}`, "Add a reminder: /remind 08:00 text", "List reminders", "Delete a reminder: /forget <number>", "Report a problem: /bug text", "Receive technical problem reports", "Choose your language", "My profile: photo, name, relation"],
      `${name}'s Portal. Send photos: they show up at his home. Chat with me like with a person: I pass on your messages, call him, manage his reminders and the Portal's settings. Get his alerts (missed medicine, feeling unwell…). To join: scan the QR code shown on the Portal.`,
      `Photos, messages and alerts from ${name}'s Portal`],
    es: [[`Videollamada con ${name}`, "Añadir un recordatorio: /remind 08:00 texto", "Ver los recordatorios", "Borrar un recordatorio: /forget <número>", "Informar de un problema: /bug texto", "Recibir los informes técnicos", "Elegir su idioma", "Mi perfil: foto, nombre, parentesco"],
      `El Portal de ${name}. Envíe fotos y mensajes: aparecen en su casa. Reciba sus alertas (medicina olvidada, malestar…). Para unirse: escanee el código QR del Portal.`,
      `Fotos, mensajes y alertas del Portal de ${name}`],
    de: [[`Videoanruf mit ${name}`, "Erinnerung hinzufügen: /remind 08:00 Text", "Erinnerungen anzeigen", "Erinnerung löschen: /forget <Nummer>", "Problem melden: /bug Text", "Technische Problemberichte erhalten", "Ihre Sprache wählen", "Mein Profil: Foto, Name, Beziehung"],
      `Das Portal von ${name}. Senden Sie Fotos und Nachrichten: Sie erscheinen bei ihm zu Hause. Erhalten Sie seine Warnungen (vergessene Medizin, Unwohlsein…). Beitreten: QR-Code auf dem Portal scannen.`,
      `Fotos, Nachrichten und Warnungen vom Portal von ${name}`],
    it: [[`Videochiamata con ${name}`, "Aggiungi un promemoria: /remind 08:00 testo", "Vedi i promemoria", "Elimina un promemoria: /forget <numero>", "Segnala un problema: /bug testo", "Ricevi le segnalazioni tecniche", "Scegli la tua lingua", "Il mio profilo: foto, nome, parentela"],
      `Il Portal di ${name}. Invia foto e messaggi: appaiono a casa sua. Ricevi i suoi avvisi (medicina dimenticata, malessere…). Per unirti: scansiona il codice QR sul Portal.`,
      `Foto, messaggi e avvisi dal Portal di ${name}`],
    pt: [[`Videochamada com ${name}`, "Adicionar um lembrete: /remind 08:00 texto", "Ver os lembretes", "Apagar um lembrete: /forget <número>", "Reportar um problema: /bug texto", "Receber os relatórios técnicos", "Escolher o seu idioma", "O meu perfil: foto, nome, parentesco"],
      `O Portal de ${name}. Envie fotos e mensagens: aparecem em casa dele. Receba os alertas (remédio esquecido, mal-estar…). Para entrar: leia o código QR mostrado no Portal.`,
      `Fotos, mensagens e alertas do Portal de ${name}`],
    nl: [[`Videogesprek met ${name}`, "Herinnering toevoegen: /remind 08:00 tekst", "Herinneringen bekijken", "Herinnering verwijderen: /forget <nummer>", "Probleem melden: /bug tekst", "Technische meldingen ontvangen", "Uw taal kiezen", "Mijn profiel: foto, naam, relatie"],
      `De Portal van ${name}. Stuur foto's en berichten: ze verschijnen bij hem thuis. Ontvang zijn meldingen (vergeten medicijn, onwel…). Meedoen: scan de QR-code op de Portal.`,
      `Foto's, berichten en meldingen van de Portal van ${name}`],
    ar: [[`مكالمة فيديو مع ${name}`, "إضافة تذكير: /remind 08:00 نص", "عرض التذكيرات", "حذف تذكير: /forget <رقم>", "الإبلاغ عن مشكلة: /bug نص", "تلقي التقارير التقنية", "اختيار لغتك", "ملفي: الصورة، الاسم، صلة القرابة"],
      `بوابة ${name}. أرسل الصور والرسائل: تظهر في منزله. تلقَّ تنبيهاته (دواء منسي، توعك…). للانضمام: امسح رمز QR الظاهر على البوابة.`,
      `صور ورسائل وتنبيهات من بوابة ${name}`],
  };
  const [d, description, short] = T[lang] ?? T.fr;
  // Short menu: everything else lives in the Mini App (the old commands still work when typed).
  const names = ["call", "remind", "reminders", "forget", "bug", "support", "langue", "profil"];
  const keep: Record<string, string> = { call: d[0], profil: d[7], bug: d[4] };
  return { commands: names.filter((n) => keep[n]).map((command) => ({ command, description: keep[command] })), description, short };
}

/** The menu of one chat follows the language chosen with /langue (otherwise the app's language). */
export async function setChatMenu(env: Env, chatId: string, lang: string | null) {
  const scope = { type: "chat", chat_id: Number(chatId) };
  if (!lang || lang === "fr") await api(env, "deleteMyCommands", { scope });
  else await api(env, "setMyCommands", { scope, commands: botTexts(lang, settings(env).grandpaName).commands });
}

export async function setupBot(env: Env) {
  const name = settings(env).grandpaName;
  const calls: Promise<Response>[] = [];
  for (const lang of Object.keys(LANG_CHOICES)) {
    const t = botTexts(lang, name);
    calls.push(api(env, "setMyCommands", { commands: t.commands, language_code: lang }));
    calls.push(api(env, "setMyDescription", { description: t.description, language_code: lang }));
    calls.push(api(env, "setMyShortDescription", { short_description: t.short, language_code: lang }));
  }
  // Default (any other app language): French, the family's language.
  const fr = botTexts("fr", name);
  calls.push(api(env, "setMyCommands", { commands: fr.commands }));
  calls.push(api(env, "setMyDescription", { description: fr.description }));
  calls.push(api(env, "setMyShortDescription", { short_description: fr.short }));
  if (env.PUBLIC_URL && env.TELEGRAM_WEBHOOK_SECRET)
    calls.push(
      api(env, "setWebhook", {
        url: `${env.PUBLIC_URL}/telegram/${env.TELEGRAM_WEBHOOK_SECRET}`,
        secret_token: env.TELEGRAM_WEBHOOK_SECRET,
        allowed_updates: ["message"],
      }),
    );
  calls.push(api(env, "setChatMenuButton", { menu_button: { type: "web_app", text: "Portal", web_app: { url: appUrl(env) } } }));
  const out = await Promise.all(calls);
  // Menus saved for one chat (/langue) hide the general one: rebuild them with the current commands.
  const { results: chats } = await env.DB.prepare("SELECT telegram_chat_id AS c FROM contacts WHERE telegram_chat_id IS NOT NULL").all<{ c: string }>();
  for (const { c } of chats) await setChatMenu(env, c, await chatLang(env, c)).catch(() => undefined);
  // Members without a picture: their Telegram profile picture (private chat id = their user id).
  const { results: bare } = await env.DB.prepare("SELECT id,telegram_chat_id AS c FROM contacts WHERE telegram_chat_id IS NOT NULL AND photo_r2_key IS NULL").all<{ id: string; c: string }>();
  for (const b of bare) await photoFromTelegram(env, Number(b.c), b.id);
  return out.map((r) => r.status);
}

// ---- per-person language: every bot text is written in French; a member who chose another language
// (/langue) gets each message translated for them (links, emojis, names and numbers kept). ----

export const LANG_CHOICES: Record<string, string> = { fr: "Français", en: "English", es: "Español", de: "Deutsch", it: "Italiano", pt: "Português", nl: "Nederlands", ar: "العربية" };

export async function chatLang(env: Env, chatId: string): Promise<string | null> {
  const r = await env.DB.prepare("SELECT value FROM kv WHERE key=?1").bind(`tgLang:${chatId}`).first<{ value: string }>();
  return r ? (JSON.parse(r.value) as string) : null;
}
export async function setChatLang(env: Env, chatId: string, lang: string | null) {
  if (lang) await env.DB.prepare("INSERT INTO kv(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=?2").bind(`tgLang:${chatId}`, JSON.stringify(lang)).run();
  else await env.DB.prepare("DELETE FROM kv WHERE key=?1").bind(`tgLang:${chatId}`).run();
}

/** Translates a short text with Claude. Returns the original text if anything fails. */
export async function translate(env: Env, text: string, to: string): Promise<string> {
  if (!text.trim() || !env.ANTHROPIC_API_KEY) return text;
  try {
    const r = await claude(env).beta.messages.create({
      model: MODEL,
      max_tokens: 2000,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
      output_config: { effort: "low" },
      system:
        `Translate the user's message into ${langName(to)}. It is a message from a family Telegram bot (or from a family member) ` +
        `about an elderly man's photo-frame device. Keep emojis, URLs, commands like /call, names, numbers and line breaks exactly. ` +
        `If it is already in ${langName(to)}, return it unchanged. Reply with the translation only.`,
      messages: [{ role: "user", content: text }],
    });
    if (r.stop_reason === "refusal") return text;
    const out = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
    return out || text;
  } catch (e) {
    console.error("translate", e);
    return text;
  }
}

export async function sendTelegram(env: Env, chatId: string, text: string, button?: { text: string; url?: string; webAppUrl?: string }) {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  const lang = await chatLang(env, chatId).catch(() => null);
  if (lang && lang !== "fr") {
    text = await translate(env, text, lang);
    if (button) button = { ...button, text: await translate(env, button.text, lang) };
  }
  const inlineBtn = button
    ? button.webAppUrl && !String(chatId).startsWith("-")
      ? { text: button.text, web_app: { url: button.webAppUrl } }
      : { text: button.text, url: button.webAppUrl || button.url }
    : null;
  const res = await api(env, "sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
    ...(inlineBtn ? { reply_markup: { inline_keyboard: [[inlineBtn]] } } : {}),
  });
  if (!res.ok) console.error("telegram sendMessage failed", res.status, await res.text());
}

async function downloadFile(env: Env, fileId: string): Promise<ArrayBuffer | null> {
  const res = await api(env, "getFile", { file_id: fileId });
  const data = (await res.json()) as { ok: boolean; result?: { file_path?: string } };
  if (!data.ok || !data.result?.file_path) return null;
  const file = await fetch(`https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${data.result.file_path}`);
  return file.ok ? file.arrayBuffer() : null;
}

/** Mini App URL (opened from the menu button and "Ouvrir" buttons). */
const appUrl = (env: Env) => `${env.PUBLIC_URL || "https://openportal.store"}/tg`;
const appKeyboard = (env: Env, text: string) => ({ inline_keyboard: [[{ text, web_app: { url: appUrl(env) } }]] });

/**
 * Welcome card after joining: the photo and name grandpa will see, "C'est bien vous ?", and a button to change them
 * in the Mini App. Sent as a photo when there is one.
 */
export async function sendWelcome(env: Env, chatId: string, contactId: string) {
  const s = settings(env);
  const c = await env.DB.prepare("SELECT name,relation,photo_r2_key FROM contacts WHERE id=?1").bind(contactId).first<{ name: string; relation: string | null; photo_r2_key: string | null }>();
  if (!c) return;
  const lang = await chatLang(env, chatId).catch(() => null);
  let caption =
    `Bienvenue ${c.name} ! 👋 Vous faites partie de la famille de ${s.grandpaName}.\n\n` +
    `Voici comment ${s.grandpaName} vous verra sur son Portal : ${c.name}${c.relation ? ` (${c.relation})` : ""}${c.photo_r2_key ? ", avec cette photo" : " (sans photo pour l'instant)"}. ` +
    `C'est bien vous ? Vous pouvez changer votre prénom, votre photo et votre lien avec lui.\n\n` +
    `Envoyez-moi des photos : elles s'affichent chez lui. Et écrivez-moi comme à une personne : « dis à ${s.grandpaName} que je passe dimanche », « appelle-le », « rappelle-lui son comprimé à 8h », « le Portal est-il allumé ? »… L'app « Portal » (bouton en bas) regroupe aussi tout ça.`;
  let btn = "✏️ Modifier mon profil";
  if (lang && lang !== "fr") {
    caption = await translate(env, caption, lang);
    btn = await translate(env, btn, lang);
  }
  const obj = c.photo_r2_key ? await env.PHOTOS.get(c.photo_r2_key) : null;
  if (obj) {
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("caption", caption.slice(0, 1024));
    form.append("reply_markup", JSON.stringify(appKeyboard(env, btn)));
    form.append("photo", new Blob([await obj.arrayBuffer()], { type: obj.httpMetadata?.contentType ?? "image/jpeg" }), "photo.jpg");
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendPhoto`, { method: "POST", body: form });
    if (r.ok) return;
    console.error("sendPhoto welcome", r.status, await r.text());
  }
  await api(env, "sendMessage", { chat_id: chatId, text: caption, reply_markup: appKeyboard(env, btn) });
}

/** Uses the person's Telegram profile picture as their contact photo on the Portal. */
export async function photoFromTelegram(env: Env, userId: number | undefined, contactId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    const r = (await (await api(env, "getUserProfilePhotos", { user_id: userId, limit: 1 })).json()) as {
      ok: boolean;
      result?: { photos?: { file_id: string }[][] };
    };
    const sizes = r.result?.photos?.[0];
    if (!sizes?.length) return false;
    const bytes = await downloadFile(env, sizes.at(-1)!.file_id);
    if (!bytes) return false;
    const key = `contacts/${contactId}`;
    await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: "image/jpeg" } });
    await env.DB.prepare("UPDATE contacts SET photo_r2_key=?1 WHERE id=?2").bind(key, contactId).run();
    return true;
  } catch (e) {
    console.error("telegram profile photo", e);
    return false;
  }
}

interface TgMessage {
  chat: { id: number };
  from?: { id?: number; first_name?: string; language_code?: string };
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
  ctx.waitUntil(
    homeEnvForChat(env, msg)
      .then((henv) => processMessage(henv, ctx, origin, msg))
      .catch((e) => {
        console.error("telegram", e);
        reportAutoFailure(env, ctx, origin, `telegram:${String(e).slice(0, 80)}`, `Erreur bot Telegram : ${String(e).slice(0, 300)}`, { error: String(e).slice(0, 1000) });
      }),
  );
  return new Response("ok");
}

/**
 * One bot serves every family: "/start <join code>" (QR on the Portal) links a chat to a home; afterwards
 * the chat's messages go to that home. Chats never linked belong to the default home (grandpa).
 */
async function homeEnvForChat(env: Env, msg: TgMessage): Promise<Env> {
  const chatId = String(msg.chat.id);
  const text = (msg.text ?? "").trim();
  if (text.startsWith("/start ")) {
    const homeId = await homeIdForJoinCode(env, parseStart(text.slice(7)).code);
    if (homeId) {
      await env.DB.prepare("INSERT INTO tg_links(chat_id,home_id) VALUES(?1,?2) ON CONFLICT(chat_id) DO UPDATE SET home_id=?2").bind(chatId, homeId).run();
      const h = await envForHomeId(env, homeId);
      if (h) {
        await refreshSettings(h);
        return h;
      }
    }
  }
  const link = await env.DB.prepare("SELECT home_id FROM tg_links WHERE chat_id=?1").bind(chatId).first<{ home_id: string }>();
  const h = link ? await envForHomeId(env, link.home_id) : env;
  await refreshSettings(h ?? env);
  return h ?? env;
}

async function processMessage(env: Env, ctx: ExecutionContext, origin: string, msg: TgMessage) {
  const chatId = String(msg.chat.id);
  const reply = (t: string) => sendTelegram(env, chatId, t);
  const s = settings(env);
  const text = (msg.text ?? "").trim();
  const contact = await env.DB.prepare("SELECT id,name FROM contacts WHERE telegram_chat_id=?1").bind(chatId).first<ContactRow>();

  // QR code on the Portal → t.me/<bot>?start=<code> → "/start <code>": join in one tap, name from Telegram.
  if (text.startsWith("/start ")) {
    const { code, token } = parseStart(text.slice(7));
    if (!safeEqual(code, env.FAMILY_PASSCODE)) return reply("Ce code n'est pas le bon. Demandez au Portal de montrer le code famille.");
    const inv = await takeInvite(env, token);
    // A named invitation fills in the guest's name and relation once; shared further, it falls back to their Telegram name.
    const named = inv && !inv.used ? inv : null;
    const name = (named?.name || msg.from?.first_name || "Famille").trim().slice(0, 40);
    if (!contact) {
      const cid = newId("c");
      await env.DB.prepare("INSERT INTO contacts(id,name,relation,telegram_chat_id,created_at) VALUES(?1,?2,?3,?4,?5)")
        .bind(cid, name, named?.relation ?? null, chatId, Date.now())
        .run();
      if (inv) {
        if (inv.name) await env.DB.prepare("UPDATE kv SET value=?1 WHERE key=?2").bind(JSON.stringify({ ...inv, used: true }), `invite:${token}`).run();
        if (inv.byChatId !== chatId) await sendTelegram(env, inv.byChatId, `🎉 ${name} a rejoint la famille de ${s.grandpaName} grâce à votre invitation.`).catch(() => {});
      }
      await photoFromTelegram(env, msg.from?.id, cid);
      // Their Telegram is in another language we support: use it for them from the start.
      const tl = (msg.from?.language_code ?? "").slice(0, 2).toLowerCase();
      if (tl && tl !== "fr" && LANG_CHOICES[tl] && !(await chatLang(env, chatId))) {
        await setChatLang(env, chatId, tl);
        await setChatMenu(env, chatId, tl);
      }
    }
    const me = await env.DB.prepare("SELECT id FROM contacts WHERE telegram_chat_id=?1").bind(chatId).first<{ id: string }>();
    if (me) return sendWelcome(env, chatId, me.id);
    return reply(`Bienvenue ${name} !`);
  }
  if (text === "/start") return reply(contact ? `Bonjour ${contact.name} !` : "Bonjour ! Scannez le QR code affiché sur le Portal pour rejoindre la famille.");
  if (text.startsWith("/join")) {
    // /join <passcode> <Name> [relation…]
    const [, code, name, ...rel] = text.split(/\s+/);
    if (!safeEqual(code, env.FAMILY_PASSCODE) || !name) return reply("Pour rejoindre : /join <code famille> <VotrePrénom> [lien, ex. petite-fille]");
    const relation = rel.join(" ") || null;
    if (contact) {
      await env.DB.prepare("UPDATE contacts SET name=?1, relation=?2 WHERE id=?3").bind(name, relation, contact.id).run();
    } else {
      const cid = newId("c");
      await env.DB.prepare("INSERT INTO contacts(id,name,relation,telegram_chat_id,created_at) VALUES(?1,?2,?3,?4,?5)")
        .bind(cid, name, relation, chatId, Date.now())
        .run();
      await photoFromTelegram(env, msg.from?.id, cid);
    }
    const me = await env.DB.prepare("SELECT id FROM contacts WHERE telegram_chat_id=?1").bind(chatId).first<{ id: string }>();
    if (me) return sendWelcome(env, chatId, me.id);
    return reply(`Bienvenue ${name} !`);
  }

  if (!contact) return reply("Bonjour ! Scannez le QR code affiché sur le Portal (dites « Bonjour portail, montre le code famille »), ou envoyez : /join <code famille> <VotrePrénom>");

  // Members who joined before: no picture yet → their Telegram profile picture (tried once).
  const triedKey = `tgPhotoTried:${chatId}`;
  if (!(await env.DB.prepare("SELECT 1 FROM kv WHERE key=?1").bind(triedKey).first())) {
    await env.DB.prepare("INSERT INTO kv(key,value) VALUES(?1,'1') ON CONFLICT(key) DO NOTHING").bind(triedKey).run();
    const has = await env.DB.prepare("SELECT photo_r2_key FROM contacts WHERE id=?1").bind(contact.id).first<{ photo_r2_key: string | null }>();
    if (!has?.photo_r2_key) ctx.waitUntil(photoFromTelegram(env, msg.from?.id, contact.id));
  }

  const largestPhoto = msg.photo?.at(-1)?.file_id;
  const imageDoc = msg.document?.mime_type?.startsWith("image/") ? msg.document.file_id : undefined;
  const fileId = largestPhoto ?? imageDoc;

  if (fileId) {
    const bytes = await downloadFile(env, fileId);
    if (!bytes) return reply("Désolé, je n'ai pas pu récupérer cette photo.");
    const waiting = await env.DB.prepare("SELECT value FROM kv WHERE key=?1").bind(`awaitPhoto:${chatId}`).first();
    if ((msg.caption ?? "").trim() === "/photo" || waiting) {
      if (waiting) await env.DB.prepare("DELETE FROM kv WHERE key=?1").bind(`awaitPhoto:${chatId}`).run();
      const key = `contacts/${contact.id}`;
      await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: msg.document?.mime_type ?? "image/jpeg" } });
      await env.DB.prepare("UPDATE contacts SET photo_r2_key=?1 WHERE id=?2").bind(key, contact.id).run();
      return reply("Photo de contact mise à jour ✅");
    }
    await storePhoto(env, ctx, {
      bytes,
      contentType: msg.document?.mime_type ?? "image/jpeg",
      source: "telegram",
      sender: contact.name,
      text: msg.caption ?? null,
    });
    return reply(`📸 Envoyée sur le Portal de ${s.grandpaName}.`);
  }

  if (/^\/(app|profil|profile)\b/.test(text)) return sendWelcome(env, chatId, contact.id);
  if (/^\/(profil_old)\b/.test(text)) {
    const row = await env.DB.prepare("SELECT name,relation,photo_r2_key FROM contacts WHERE id=?1").bind(contact.id).first<{ name: string; relation: string | null; photo_r2_key: string | null }>();
    return reply(
      `👤 Votre profil sur le Portal de ${s.grandpaName}\n` +
        `Nom : ${row?.name}\nLien : ${row?.relation ?? "—"}\nPhoto : ${row?.photo_r2_key ? "oui ✅" : "aucune"}\n\n` +
        `Pour changer :\n• /photo puis envoyez une photo (ou /photo telegram pour reprendre votre photo Telegram)\n` +
        `• /nom Marie\n• /lien petite-fille (comment ${s.grandpaName} vous connaît : fille, petit-fils, voisine…)`,
    );
  }
  if (/^\/photo\b/.test(text)) {
    if (/telegram/i.test(text)) {
      return reply((await photoFromTelegram(env, msg.from?.id, contact.id)) ? "Photo de contact mise à jour avec votre photo Telegram ✅" : "Je ne trouve pas de photo de profil Telegram (ou elle est privée). Envoyez /photo puis une photo.");
    }
    await env.DB.prepare("INSERT INTO kv(key,value) VALUES(?1,'1') ON CONFLICT(key) DO UPDATE SET value='1'").bind(`awaitPhoto:${chatId}`).run();
    return reply(`📷 Envoyez maintenant la photo de vous que ${s.grandpaName} verra sur le Portal (un visage bien visible, de face).`);
  }
  if (/^\/nom\b/.test(text)) {
    const n = text.replace(/^\/nom(@\w+)?\s*/, "").trim().slice(0, 40);
    if (!n) return reply("Exemple : /nom Marie");
    await env.DB.prepare("UPDATE contacts SET name=?1 WHERE id=?2").bind(n, contact.id).run();
    return reply(`✅ ${s.grandpaName} vous verra maintenant sous le nom « ${n} ».`);
  }
  if (/^\/lien\b/.test(text)) {
    const r = text.replace(/^\/lien(@\w+)?\s*/, "").trim().slice(0, 40);
    await env.DB.prepare("UPDATE contacts SET relation=?1 WHERE id=?2").bind(r || null, contact.id).run();
    return reply(r ? `✅ Lien enregistré : ${r}. Il pourra dire « appelle ma ${r} » ou « appelle mon ${r} ».` : "Lien effacé.");
  }
  if (text === "/call") {
    const call = await createIncomingCall(env, origin, contact.name);
    if ("joining" in call && call.joining)
      return sendTelegram(env, chatId, `📞 Un appel est en cours (${call.joining.join(", ")}). Touchez le bouton pour le rejoindre.`, { text: "📹 Rejoindre l'appel", webAppUrl: call.familyUrl });
    return sendTelegram(env, chatId, `📞 Ça sonne chez ${s.grandpaName}… Touchez le bouton pour rejoindre l'appel vidéo.`, { text: "📹 Rejoindre l'appel", webAppUrl: call.familyUrl });
  }
  if (text.startsWith("/remind")) {
    const m = text.match(/^\/remind\s+(\d{1,2}):(\d{2})\s+(.+)$/);
    if (!m) return reply("Exemple : /remind 08:00 Prendre le comprimé pour la tension");
    const r = await addReminder(env, { time: `${m[1].padStart(2, "0")}:${m[2]}`, days: "daily", text: m[3], createdBy: contact.name });
    return reply(`⏰ Rappel ${r.id} programmé à ${r.time} tous les jours.`);
  }
  if (text === "/reminders") {
    const list = await listReminders(env);
    return reply(list.length ? list.map((r) => `${r.id} · ${r.time} (${r.days}) ${r.text}`).join("\n") : "Aucun rappel.");
  }
  if (text.startsWith("/forget")) {
    const id = text.split(/\s+/)[1];
    return reply((await deleteReminder(env, id)) ? "Supprimé." : "Aucun rappel avec ce numéro.");
  }
  if (/^\/(langue|language|lang)\b/.test(text)) {
    const arg = text.split(/\s+/)[1]?.toLowerCase();
    if (!arg || !LANG_CHOICES[arg]) {
      const cur = (await chatLang(env, chatId)) ?? "fr";
      return reply(
        `🌍 Langue des messages du bot pour vous : ${LANG_CHOICES[cur] ?? cur}.\nPour changer : ` +
          Object.entries(LANG_CHOICES).map(([k, v]) => `/langue ${k} (${v})`).join(" · "),
      );
    }
    await setChatLang(env, chatId, arg === "fr" ? null : arg);
    await setChatMenu(env, chatId, arg);
    return reply(`✅ Les messages du bot vous arriveront en ${LANG_CHOICES[arg]}. Vos messages au Portal sont traduits en français pour ${s.grandpaName}.`);
  }
  if (text.startsWith("/bug")) {
    const what = text.replace(/^\/bug(@\w+)?\s*/, "").trim();
    if (!what) return reply("Décrivez le problème après /bug, par exemple : /bug la météo ne s'affiche plus");
    const r = await createReport(env, origin, "telegram", what, { reporter: contact.name, reporterChatId: chatId, kind: "bug" });
    return reply(`🐞 Merci, le problème est transmis au système de correction automatique${r.delivered.length ? "" : " (aucun responsable technique inscrit : envoyez /support pour le devenir)"}.`);
  }
  if (/^\/(feature|idee|id[eé]e|suggestion)\b/i.test(text)) {
    const what = text.replace(/^\/(feature|idee|id[eé]e|suggestion)(@\w+)?\s*/i, "").trim();
    if (!what) return reply("Décrivez votre idée après /idee, par exemple : /idee ajouter un bouton pour la météo");
    const r = await createReport(env, origin, "telegram", what, { reporter: contact.name, reporterChatId: chatId, kind: "feature" });
    return reply(`💡 Merci, votre idée est transmise au système d'amélioration automatique${r.delivered.length ? "" : " (aucun responsable technique inscrit : envoyez /support pour le devenir)"}.`);
  }
  if (text.startsWith("/support")) {
    const on = await toggleSupportChat(env, chatId);
    return reply(
      on
        ? "🛠 Vous recevrez les signalements techniques du Portal (bugs, erreurs répétées) avec un lien vers le rapport. Envoyez /support à nouveau pour arrêter."
        : "Vous ne recevrez plus les signalements techniques.",
    );
  }
  if (text.startsWith("/")) return reply("Commandes : /profil (photo, nom, lien), /call (appeler), /bug texte (signaler un problème), /idee texte (proposer une fonctionnalité), /remind 08:00 texte (rappel), /reminders (liste), /forget <numéro> (supprimer un rappel). Envoyez une photo ou un texte pour l'afficher sur le Portal.");
  if (text) {
    // Free text → the family assistant (chat, leave a message, settings…). Without AI: shown on the Portal as before.
    if (await familyChat(env, ctx, origin, { id: contact.id, name: contact.name, chatId, tgUserId: msg.from?.id }, text)) return;
    const lang = await chatLang(env, chatId);
    const shown = lang && lang !== s.language ? await translate(env, text, s.language) : text;
    await storeNote(env, contact.name, shown, "telegram");
    return reply(`💬 Votre message s'affiche sur le Portal de ${s.grandpaName}.`);
  }
}
