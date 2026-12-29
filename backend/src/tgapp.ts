// Telegram Mini App for the family (opened from the bot's menu button or its "Ouvrir" buttons).
// Every request carries Telegram's signed initData (header x-tg-init-data), checked with the bot token:
// the user id is the person's private chat id, which gives their home and their contact row.
import type { Env } from "./env";
import { patchSettings, refreshSettings, settings } from "./env";
import { envForHomeId } from "./homes";
import { createIncomingCall, createLookIn } from "./calls";
import { addReminder, deleteReminder, listReminders } from "./reminders";
import { createReport, reportAutoFailure, toggleSupportChat } from "./support";
import { chatLang, createInvite, LANG_CHOICES, photoFromTelegram, setChatLang, setChatMenu } from "./telegram";
import { bumpFeedVersion, HttpError, json, signedUrl } from "./util";

const enc = new TextEncoder();
async function hmac(key: ArrayBuffer | Uint8Array, msg: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Checks Telegram WebApp initData (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app). */
async function tgUser(env: Env, initData: string | null): Promise<{ id: number; first_name?: string; language_code?: string }> {
  if (!initData || !env.TELEGRAM_BOT_TOKEN) throw new HttpError(401, "open this page from Telegram");
  const p = new URLSearchParams(initData);
  const hash = p.get("hash");
  p.delete("hash");
  const check = [...p.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = await hmac(enc.encode("WebAppData"), env.TELEGRAM_BOT_TOKEN);
  if (!hash || hex(await hmac(secret, check)) !== hash) throw new HttpError(401, "bad Telegram signature");
  if (Date.now() / 1000 - Number(p.get("auth_date") || 0) > 7 * 86400) throw new HttpError(401, "session expired, reopen the app");
  const user = JSON.parse(p.get("user") || "{}");
  if (!user.id) throw new HttpError(401, "no user");
  return user;
}

/** Admin preview/test: a valid initData for a family member (lets the admin open the Mini App as them). */
export async function previewInitData(env: Env, chatId: string) {
  if (!env.TELEGRAM_BOT_TOKEN) throw new HttpError(404, "telegram not configured");
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: "preview", user: JSON.stringify({ id: Number(chatId), first_name: "preview" }) });
  const check = [...p.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = await hmac(enc.encode("WebAppData"), env.TELEGRAM_BOT_TOKEN);
  p.set("hash", hex(await hmac(secret, check)));
  return p.toString();
}

export async function handleTgApp(req: Request, base: Env, ctx: ExecutionContext, origin: string, path: string): Promise<Response> {
  const user = await tgUser(base, req.headers.get("x-tg-init-data"));
  const chatId = String(user.id);
  const link = await base.DB.prepare("SELECT home_id FROM tg_links WHERE chat_id=?1").bind(chatId).first<{ home_id: string }>();
  const env = (link ? await envForHomeId(base, link.home_id) : base) ?? base;
  await refreshSettings(env);
  const s = settings(env) as ReturnType<typeof settings> & { supportChatIds?: string[] };
  const contact = await env.DB.prepare("SELECT id,name,relation,photo_r2_key FROM contacts WHERE telegram_chat_id=?1")
    .bind(chatId)
    .first<{ id: string; name: string; relation: string | null; photo_r2_key: string | null }>();
  if (!contact) throw new HttpError(403, "Rejoignez d'abord la famille : scannez le QR code affiché sur le Portal.");
  const m = req.method;
  const body = async () => ((await req.json().catch(() => ({}))) as Record<string, unknown>);

  if (m === "GET" && path === "/api/tg/me") {
    return json({
      grandpaName: s.grandpaName,
      name: contact.name,
      relation: contact.relation,
      photoUrl: contact.photo_r2_key ? `${await signedUrl(env, origin, `/c/${contact.id}`)}&v=${Date.now()}` : null,
      lang: (await chatLang(env, chatId)) ?? "fr",
      langs: LANG_CHOICES,
      support: (s.supportChatIds ?? []).map(String).includes(chatId),
      lookIn: s.lookIn !== false,
      reminders: await listReminders(env),
    });
  }
  if (m === "POST" && path === "/api/tg/profile") {
    const b = await body();
    if (typeof b.name === "string" && b.name.trim()) await env.DB.prepare("UPDATE contacts SET name=?1 WHERE id=?2").bind(b.name.trim().slice(0, 40), contact.id).run();
    if (typeof b.relation === "string") await env.DB.prepare("UPDATE contacts SET relation=?1 WHERE id=?2").bind(b.relation.trim().slice(0, 40) || null, contact.id).run();
    return json({ ok: true });
  }
  if (m === "POST" && path === "/api/tg/photo") {
    if ((req.headers.get("content-type") ?? "").startsWith("image/")) {
      const bytes = await req.arrayBuffer();
      if (bytes.byteLength > 8 * 1024 * 1024) throw new HttpError(413, "Photo trop grande (8 Mo max).");
      const key = `contacts/${contact.id}`;
      await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: req.headers.get("content-type")! } });
      await env.DB.prepare("UPDATE contacts SET photo_r2_key=?1 WHERE id=?2").bind(key, contact.id).run();
      return json({ ok: true });
    }
    return json({ ok: await photoFromTelegram(env, user.id, contact.id) });
  }
  if (m === "POST" && path === "/api/tg/call") {
    const c = await createIncomingCall(env, origin, contact.name);
    return json({ url: c.familyUrl });
  }
  if (m === "POST" && path === "/api/tg/look") {
    const c = await createLookIn(env, origin, contact.name);
    return json({ url: c.familyUrl, busy: c.busy });
  }
  if (m === "POST" && path === "/api/tg/invite") {
    const b = await body();
    return json(await createInvite(env, { id: contact.id, name: contact.name, chatId }, typeof b.name === "string" ? b.name : null, typeof b.relation === "string" ? b.relation : null));
  }
  if (m === "POST" && path === "/api/tg/reminders") {
    const b = await body();
    const r = await addReminder(env, { time: String(b.time ?? ""), days: String(b.days ?? "daily"), text: String(b.text ?? ""), createdBy: contact.name });
    return json({ reminder: r });
  }
  if (m === "DELETE" && path.startsWith("/api/tg/reminders/")) {
    return json({ ok: await deleteReminder(env, path.split("/").pop()) });
  }
  if (m === "POST" && path === "/api/tg/lang") {
    const lang = String((await body()).lang ?? "fr");
    if (!LANG_CHOICES[lang]) throw new HttpError(400, "unknown language");
    await setChatLang(env, chatId, lang === "fr" ? null : lang);
    await setChatMenu(env, chatId, lang);
    return json({ ok: true });
  }
  if (m === "POST" && path === "/api/tg/support") {
    const want = !!(await body()).on;
    const on = (s.supportChatIds ?? []).map(String).includes(chatId);
    if (want !== on) await toggleSupportChat(env, chatId);
    return json({ ok: true });
  }
  if (m === "POST" && path === "/api/tg/bug") {
    const b = await body();
    const text = String(b.text ?? "").trim();
    if (!text) throw new HttpError(400, "Décrivez le problème ou votre idée.");
    const kind = b.kind === "feature" ? "feature" : "bug";
    const r = await createReport(env, origin, "telegram", text, { reporter: contact.name, reporterChatId: chatId, kind });
    return json({ ok: true, kind, delivered: r.delivered });
  }
  if (m === "POST" && path === "/api/tg/client-error") {
    const b = await body();
    const where = String(b.where ?? "ui").slice(0, 40);
    const message = String(b.message ?? "").slice(0, 1000);
    const ua = String(b.ua ?? "").slice(0, 200);
    if (message) {
      reportAutoFailure(
        env,
        ctx,
        origin,
        `tgapp:${where}:${message}`,
        `Erreur Mini App Telegram (${contact.name}, ${where}) : ${message.slice(0, 400)}`,
        { reporter: contact.name, reporterChatId: chatId, where, message, ua },
      );
    }
    return json({ ok: true });
  }
  // ---- the family: everyone who joined, with photo, name and link to grandpa ----
  if (m === "GET" && path === "/api/tg/family") {
    const { results } = await env.DB.prepare("SELECT id,name,relation,photo_r2_key,telegram_chat_id,created_at FROM contacts ORDER BY name").all<{
      id: string;
      name: string;
      relation: string | null;
      photo_r2_key: string | null;
      telegram_chat_id: string | null;
      created_at: number;
    }>();
    return json({
      grandpaName: s.grandpaName,
      family: await Promise.all(
        results.map(async (c) => ({
          name: c.name,
          relation: c.relation,
          photoUrl: c.photo_r2_key ? await signedUrl(env, origin, `/c/${c.id}`) : null,
          me: c.id === contact.id,
          since: c.created_at,
        })),
      ),
    });
  }

  // ---- photos: shared albums + photos sent by the family (each person can delete their own) ----
  if (m === "GET" && path === "/api/tg/photos") {
    const albums = await Promise.all(
      (s.googleAlbumUrls ?? []).map(async (url) => {
        let title = "Album Google Photos";
        try {
          const r = await fetch(url, { redirect: "follow", cf: { cacheTtl: 86400 } } as RequestInit);
          const t = /<title>([^<]*)<\/title>/.exec(await r.text())?.[1]?.replace(/ - Google Photos$/, "").trim();
          if (t) title = t;
        } catch {
          /* keep default */
        }
        return { url, title };
      }),
    );
    const { results } = await env.DB.prepare(
      "SELECT id,sender,caption,text,created_at FROM photos WHERE kind='photo' AND source IN ('telegram','upload') AND r2_key IS NOT NULL ORDER BY created_at DESC LIMIT 60",
    ).all<{ id: string; sender: string | null; caption: string | null; text: string | null; created_at: number }>();
    const photos = await Promise.all(
      results.map(async (p) => ({
        id: p.id,
        url: await signedUrl(env, origin, `/p/${p.id}`),
        sender: p.sender,
        text: p.text || p.caption || "",
        createdAt: p.created_at,
        mine: (p.sender ?? "").toLowerCase() === contact.name.toLowerCase(),
      })),
    );
    return json({ albums, photos });
  }
  if (m === "POST" && path === "/api/tg/albums") {
    const url = String((await body()).url ?? "").trim();
    if (!/^https:\/\/(photos\.app\.goo\.gl|photos\.google\.com\/share)\//.test(url))
      throw new HttpError(400, "Collez le lien de partage d'un album Google Photos (photos.app.goo.gl/…).");
    const list = s.googleAlbumUrls ?? [];
    if (!list.includes(url)) await patchSettings(env, { googleAlbumUrls: [...list, url] });
    return json({ ok: true });
  }
  if (m === "DELETE" && path === "/api/tg/albums") {
    const url = String((await body()).url ?? "");
    await patchSettings(env, { googleAlbumUrls: (s.googleAlbumUrls ?? []).filter((u) => u !== url) });
    return json({ ok: true });
  }
  if (m === "DELETE" && path.startsWith("/api/tg/photos/")) {
    const id = path.split("/").pop()!;
    const p = await env.DB.prepare("SELECT id,sender,r2_key FROM photos WHERE id=?1").bind(id).first<{ id: string; sender: string | null; r2_key: string | null }>();
    if (!p) throw new HttpError(404, "not found");
    if ((p.sender ?? "").toLowerCase() !== contact.name.toLowerCase()) throw new HttpError(403, "Seule la personne qui l'a envoyée peut la supprimer.");
    if (p.r2_key) await env.PHOTOS.delete(p.r2_key);
    await env.DB.prepare("DELETE FROM photos WHERE id=?1").bind(id).run();
    await bumpFeedVersion(env);
    return json({ ok: true });
  }
  throw new HttpError(404, "not found");
}
