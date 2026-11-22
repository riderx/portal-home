// Google Photos shared albums, read by the Portal itself (no hub needed).
// The share page (photos.app.goo.gl/… → photos.google.com/share/…) embeds every photo as
//   ["AF1Qip<id>",["https://lh3.googleusercontent.com/pw/<base>",<w>,<h>, …]], <takenAt ms>, …
// The page has no CORS headers, so it is fetched through Capacitor's native HTTP.
// Albums: settings.googleAlbumUrls (hub) if present, else DEFAULT_ALBUMS. Refreshed every 30 min, cached offline.
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { loadJSON, saveJSON } from "./cache";
import { logger } from "./logger";
import { getState } from "./store";
import type { FeedItem } from "../types";

export const DEFAULT_ALBUMS: string[] = [];

const K_ALBUMS = "ph.albums.v2";
const ITEM_RE =
  /\["(AF1Qip[A-Za-z0-9_-]+)",\["(https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_-]+)",(\d+),(\d+),[\s\S]{0,400}?\]\],(\d{13}),/g;
const TITLE_RE = /<title>([^<]*)<\/title>/;
const MAX_PER_ALBUM = 500;

interface AlbumCache {
  at: number;
  byAlbum: Record<string, FeedItem[]>;
}

let items: FeedItem[] = [];
let timer: number | null = null;
let onChange: ((items: FeedItem[]) => void) | null = null;

export function albumUrls(): string[] {
  const raw = (getState().settings as { googleAlbumUrls?: string[] | string }).googleAlbumUrls;
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[\s,]+/) : DEFAULT_ALBUMS;
  return list.map((u) => u.trim()).filter((u) => /^https:\/\/(photos\.app\.goo\.gl|photos\.google\.com)\//.test(u));
}

export function albumItems(): FeedItem[] {
  return items;
}

/** Parse one share page into feed items (exported for tests). */
export function parseAlbum(page: string, albumUrl: string): FeedItem[] {
  const title = (TITLE_RE.exec(page)?.[1] || "").replace(/ - Google Photos$/, "").replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();
  const out = new Map<string, FeedItem>();
  for (const m of page.matchAll(ITEM_RE)) {
    if (out.has(m[1])) continue;
    const w = Number(m[3]);
    const h = Number(m[4]);
    const takenAt = Number(m[5]);
    // Ask Google for a size that fits the 1280×800 screen (portrait photos stay sharp too).
    const size = w >= h ? "=w1600-h1000" : "=w1000-h1600";
    out.set(m[1], {
      id: "gp_" + m[1].slice(6, 40),
      kind: "photo",
      url: m[2] + size,
      caption: null,
      sender: title || null,
      source: "google_photos",
      createdAt: takenAt,
      takenAt,
    });
    if (out.size >= MAX_PER_ALBUM) break;
  }
  if (!out.size) logger.warn("album: no photos found", albumUrl);
  return [...out.values()];
}

async function fetchPage(url: string): Promise<string> {
  if (!Capacitor.isNativePlatform()) {
    const r = await fetch(url); // dev only; real Google blocks this with CORS
    return r.text();
  }
  const r = await CapacitorHttp.get({
    url,
    headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36" },
    responseType: "text",
    connectTimeout: 20000,
    readTimeout: 60000,
  });
  if (r.status >= 400) throw new Error("album HTTP " + r.status);
  return typeof r.data === "string" ? r.data : JSON.stringify(r.data);
}

export async function refreshAlbums(force = false) {
  const urls = albumUrls();
  const cached = loadJSON<AlbumCache>(K_ALBUMS);
  const fresh = cached && urls.every((u) => cached.byAlbum?.[u]) && Date.now() - cached.at < 25 * 60000;
  if (!force && fresh) return;
  const byAlbum: Record<string, FeedItem[]> = {};
  for (const url of urls) {
    try {
      byAlbum[url] = parseAlbum(await fetchPage(url), url);
      logger.info("album synced", url, byAlbum[url].length);
    } catch (e) {
      logger.warn("album fetch failed", url, String(e));
      byAlbum[url] = cached?.byAlbum?.[url] || []; // offline: keep the last good copy
    }
  }
  items = urls.flatMap((u) => byAlbum[u]);
  saveJSON(K_ALBUMS, { at: Date.now(), byAlbum });
  onChange?.(items);
}

export function startAlbums(changed: (items: FeedItem[]) => void) {
  onChange = changed;
  const cached = loadJSON<AlbumCache>(K_ALBUMS);
  const restored = albumUrls().flatMap((u) => cached?.byAlbum?.[u] || []);
  if (restored.length) {
    items = restored;
    changed(items);
  }
  void refreshAlbums();
  if (timer == null) timer = window.setInterval(() => void refreshAlbums(), 30 * 60000);
}
