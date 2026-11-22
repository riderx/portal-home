import type { Env } from "./env";
import { settings } from "./env";
import { captionPhoto } from "./photos";
import { bumpFeedVersion, newId } from "./util";

/**
 * Sync public Google Photos *shared album* links (photos.app.goo.gl/… or photos.google.com/share/…).
 * The Library API no longer exposes shared albums to third-party apps (2025), so we read the
 * public share page, which embeds `https://lh3.googleusercontent.com/pw/<id>` image bases.
 */
// Current share-page format (2026-11): ["AF1Qip<id>",["https://lh3.googleusercontent.com/pw/<base>",<w>,<h>, …]], <takenAt>, …
const IMAGE_RE = /\["AF1Qip[A-Za-z0-9_-]+",\["(https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_-]+)",(\d+),(\d+),[\s\S]{0,400}?\]\],(\d{13}),/g;
const FALLBACK_RE = /"(https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_-]{30,})"/g;
const TITLE_RE = /<title>([^<]*)<\/title>/;
const MAX_NEW_PER_SYNC = 40;

export async function syncGoogleAlbums(env: Env, ctx: ExecutionContext) {
  const urls = settings(env).googleAlbumUrls.map((u) => u.trim()).filter(Boolean);
  let added = 0;
  for (const url of urls) {
    try {
      added += await syncAlbum(env, ctx, url, MAX_NEW_PER_SYNC - added);
    } catch (e) {
      console.error("google album sync failed", url, e);
    }
    if (added >= MAX_NEW_PER_SYNC) break;
  }
  if (added) await bumpFeedVersion(env);
  return added;
}

async function syncAlbum(env: Env, ctx: ExecutionContext, url: string, budget: number) {
  if (budget <= 0) return 0;
  const res = await fetch(url, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (PortalHome photo frame)" } });
  if (!res.ok) throw new Error(`album fetch ${res.status}`);
  const page = await res.text();
  const album = TITLE_RE.exec(page)?.[1]?.replace(/ - Google Photos$/, "").trim() || "Google Photos";

  const found = new Map<string, number | null>();
  for (const m of page.matchAll(IMAGE_RE)) found.set(m[1], Number(m[4]));
  if (found.size === 0) for (const m of page.matchAll(FALLBACK_RE)) found.set(m[1], null);

  let added = 0;
  for (const [base, takenAt] of found) {
    if (added >= budget) break;
    const id = newId("ph");
    const res = await env.DB.prepare(
      "INSERT OR IGNORE INTO photos(id,kind,source,remote_url,sender,created_at,taken_at) VALUES(?1,'photo','google_photos',?2,?3,?4,?5)",
    )
      .bind(id, base, album, takenAt ?? Date.now(), takenAt)
      .run();
    if ((res.meta.changes ?? 0) > 0) {
      added++;
      ctx.waitUntil(captionPhoto(env, id).catch((e) => console.error("caption failed", id, e)));
    }
  }
  return added;
}
