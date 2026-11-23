import Anthropic from "@anthropic-ai/sdk";
import type { Env } from "./env";
import { settings } from "./env";
import { claude, FALLBACK_BETA, langName, MODEL } from "./ai";
import { bumpFeedVersion, newId, signedUrl, toBase64 } from "./util";

export interface PhotoRow {
  id: string;
  kind: "photo" | "note";
  source: string;
  r2_key: string | null;
  remote_url: string | null;
  caption: string | null;
  text: string | null;
  sender: string | null;
  created_at: number;
  taken_at: number | null;
  read_at?: number | null;
}

/** Messages from the family (Telegram / family page), newest first; unread ones flagged. */
export async function familyMessages(env: Env, onlyUnread: boolean, limit = 5) {
  const { results } = await env.DB.prepare(
    `SELECT id,kind,sender,caption,text,created_at,read_at FROM photos WHERE source IN ('telegram','upload') AND archived_at IS NULL` +
      `${onlyUnread ? " AND read_at IS NULL" : ""} ORDER BY created_at DESC LIMIT ?1`,
  )
    .bind(limit)
    .all<PhotoRow>();
  return results;
}

/** Archive (never read out again; photos stay in the frame) or delete (gone everywhere) family messages. */
export async function clearMessages(env: Env, mode: "archive" | "delete", scope: "read" | "all" | "sender", sender?: string) {
  const where =
    `source IN ('telegram','upload') AND archived_at IS NULL` +
    (scope === "read" ? " AND read_at IS NOT NULL" : "") +
    (scope === "sender" ? " AND lower(sender)=lower(?1)" : "");
  const args = scope === "sender" ? [sender ?? ""] : [];
  if (mode === "archive") {
    const r = await env.DB.prepare(`UPDATE photos SET archived_at=${Date.now()}, read_at=COALESCE(read_at, ${Date.now()}) WHERE ${where}`)
      .bind(...args)
      .run();
    if ((r.meta.changes ?? 0) > 0) await bumpFeedVersion(env);
    return r.meta.changes ?? 0;
  }
  const { results } = await env.DB.prepare(`SELECT id,r2_key FROM photos WHERE ${where}`).bind(...args).all<{ id: string; r2_key: string | null }>();
  const keys = results.map((r) => r.r2_key).filter((k): k is string => !!k);
  if (keys.length) await env.PHOTOS.delete(keys);
  if (results.length) {
    await env.DB.batch(results.map((r) => env.DB.prepare("DELETE FROM photos WHERE id=?1").bind(r.id)));
    await bumpFeedVersion(env);
  }
  return results.length;
}

export async function markMessagesRead(env: Env) {
  const r = await env.DB.prepare("UPDATE photos SET read_at=?1 WHERE source IN ('telegram','upload') AND read_at IS NULL").bind(Date.now()).run();
  if ((r.meta.changes ?? 0) > 0) await bumpFeedVersion(env);
  return r.meta.changes ?? 0;
}

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_CAPTION_BYTES = 4.5 * 1024 * 1024;

export async function storePhoto(
  env: Env,
  ctx: ExecutionContext,
  opts: { bytes: ArrayBuffer; contentType: string; source: string; sender: string | null; text?: string | null; takenAt?: number | null },
): Promise<string> {
  const contentType = IMAGE_TYPES.has(opts.contentType) ? opts.contentType : "image/jpeg";
  const id = newId("ph");
  const key = `photos/${id}`;
  await env.PHOTOS.put(key, opts.bytes, { httpMetadata: { contentType } });
  await env.DB.prepare(
    "INSERT INTO photos(id,kind,source,r2_key,text,sender,created_at,taken_at) VALUES(?1,'photo',?2,?3,?4,?5,?6,?7)",
  )
    .bind(id, opts.source, key, opts.text ?? null, opts.sender, Date.now(), opts.takenAt ?? null)
    .run();
  await bumpFeedVersion(env);
  ctx.waitUntil(captionPhoto(env, id).catch((e) => console.error("caption failed", id, e)));
  return id;
}

export async function storeNote(env: Env, sender: string | null, text: string, source: string) {
  const id = newId("nt");
  await env.DB.prepare("INSERT INTO photos(id,kind,source,text,sender,created_at) VALUES(?1,'note',?2,?3,?4,?5)")
    .bind(id, source, text.slice(0, 1000), sender, Date.now())
    .run();
  await bumpFeedVersion(env);
  return id;
}

/** Ask Claude for a short, warm caption an elderly person can read from across the room. */
export async function captionPhoto(env: Env, id: string) {
  const row = await env.DB.prepare("SELECT * FROM photos WHERE id=?1").bind(id).first<PhotoRow>();
  if (!row || row.kind !== "photo") return;

  let image: Anthropic.Beta.BetaImageBlockParam;
  if (row.r2_key) {
    const obj = await env.PHOTOS.get(row.r2_key);
    if (!obj || obj.size > MAX_CAPTION_BYTES) return;
    const type = obj.httpMetadata?.contentType ?? "image/jpeg";
    image = {
      type: "image",
      source: {
        type: "base64",
        media_type: (IMAGE_TYPES.has(type) ? type : "image/jpeg") as "image/jpeg",
        data: toBase64(await obj.arrayBuffer()),
      },
    };
  } else if (row.remote_url) {
    image = { type: "image", source: { type: "url", url: `${row.remote_url}=w1600-h1600` } };
  } else return;

  const s = settings(env);
  const response = await claude(env).beta.messages.create({
    model: MODEL,
    max_tokens: 1024,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    output_config: { effort: "low" },
    system:
      `You write captions for a digital photo frame belonging to ${s.grandpaName}, an elderly man. ` +
      `Write in ${langName(s.language)}. One short, warm sentence (max 14 words) describing what is happening in the photo. ` +
      `Use the sender's name and their message if given, never invent names of people you can't know. No emojis, no hashtags. ` +
      `Reply with the caption only.`,
    messages: [
      {
        role: "user",
        content: [
          image,
          {
            type: "text",
            text: `Sent by: ${row.sender ?? "family"}${row.text ? `\nTheir message: ${row.text}` : ""}`,
          },
        ],
      },
    ],
  });
  if (response.stop_reason === "refusal") return;
  const caption = response.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join(" ")
    .trim()
    .replace(/^["«]|["»]$/g, "");
  if (!caption) return;
  await env.DB.prepare("UPDATE photos SET caption=?1 WHERE id=?2").bind(caption.slice(0, 300), id).run();
  await bumpFeedVersion(env);
}

export async function feedItems(env: Env, origin: string, limit = 500) {
  const { results } = await env.DB.prepare("SELECT * FROM photos ORDER BY created_at DESC LIMIT ?1")
    .bind(Math.min(Math.max(limit, 1), 2000))
    .all<PhotoRow>();
  return Promise.all(results.map((r) => toItem(env, origin, r)));
}

async function toItem(env: Env, origin: string, r: PhotoRow) {
  let url: string | null = null;
  if (r.kind === "photo") {
    url = r.r2_key ? await signedUrl(env, origin, `/p/${r.id}`) : r.remote_url ? `${r.remote_url}=w1920-h1080` : null;
  }
  return {
    id: r.id,
    kind: r.kind,
    url,
    caption: r.caption,
    text: r.text,
    sender: r.sender,
    source: r.source,
    createdAt: r.created_at,
    takenAt: r.taken_at,
    read: !!r.read_at,
  };
}

export async function recentCaptions(env: Env, n = 12): Promise<string[]> {
  const { results } = await env.DB.prepare(
    "SELECT sender, caption, text, created_at FROM photos WHERE caption IS NOT NULL OR text IS NOT NULL ORDER BY created_at DESC LIMIT ?1",
  )
    .bind(n)
    .all<{ sender: string | null; caption: string | null; text: string | null; created_at: number }>();
  return results.map(
    (r) => `${new Date(r.created_at).toISOString().slice(0, 10)} from ${r.sender ?? "family"}: ${r.caption ?? ""} ${r.text ? `("${r.text}")` : ""}`.trim(),
  );
}
