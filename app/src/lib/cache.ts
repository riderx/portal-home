import { Capacitor, CapacitorHttp } from "@capacitor/core";
// Offline cache: state + feed JSON in localStorage, photo bytes in the Cache API (keyed by feed
// item id, because signed URLs change). Everything is feature-detected and failure-tolerant.
import type { DeviceState, FeedItem } from "../types";

const K_STATE = "ph.state.v1";
const K_FEED = "ph.feed.v1";
const PHOTO_CACHE = "ph-photos-v1";
const MAX_PHOTOS = 200;

export function loadJSON<T>(key: string): T | null {
  try {
    const s = localStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

export function saveJSON(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* quota or disabled */
  }
}

export const cachedState = () => loadJSON<DeviceState>(K_STATE);
export const saveState = (s: DeviceState) => saveJSON(K_STATE, { ...s, events: [] });
export const cachedFeed = () => loadJSON<{ version: number; items: FeedItem[] }>(K_FEED);
export const saveFeed = (version: number, items: FeedItem[]) => saveJSON(K_FEED, { version, items });

const hasCaches = () => typeof window !== "undefined" && "caches" in window && window.isSecureContext !== false;
const keyFor = (id: string) => `https://photo-cache.local/${encodeURIComponent(id)}`;
const objectUrls = new Map<string, string>();

/**
 * Google Photos (lh3.googleusercontent.com) answers 429 to the WebView's own requests on the Portal, while the
 * same request through native HTTP gets 200. So those images/videos are fetched natively and handed to the
 * WebView as blobs (and cached, which also makes album photos work offline).
 */
const viaNative = (url: string) => Capacitor.isNativePlatform() && /^https:\/\/lh\d\.googleusercontent\.com\//.test(url);

async function nativeFetch(url: string, type: string): Promise<Response> {
  const r = await CapacitorHttp.get({ url, responseType: "blob", connectTimeout: 20000, readTimeout: 60000 });
  if (r.status >= 400) throw new Error("HTTP " + r.status);
  const b64 = typeof r.data === "string" ? r.data : "";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const ct = (r.headers && (r.headers["Content-Type"] || r.headers["content-type"])) || type;
  return new Response(new Blob([bytes], { type: ct }), { status: 200, headers: { "Content-Type": ct } });
}

/** Video for the slideshow: Google videos go through native HTTP + cache (360p, at most ~25 MB). */
export async function videoSrc(item: FeedItem, url: string): Promise<string> {
  if (!viaNative(url)) return url;
  const key = keyFor(item.id + ":video");
  const known = objectUrls.get(key);
  if (known) return known;
  let res: Response | undefined;
  if (hasCaches()) res = (await (await caches.open(PHOTO_CACHE)).match(key)) || undefined;
  if (!res) {
    res = await nativeFetch(url.replace(/=m22$/, "=m18"), "video/mp4");
    if (hasCaches()) {
      try {
        await (await caches.open(PHOTO_CACHE)).put(key, res.clone());
      } catch {
        /* quota */
      }
    }
  }
  const obj = URL.createObjectURL(await res.blob());
  remember(key, obj);
  return obj;
}

function remember(key: string, url: string) {
  objectUrls.set(key, url);
  if (objectUrls.size > 40) {
    const first = objectUrls.keys().next().value as string;
    URL.revokeObjectURL(objectUrls.get(first)!);
    objectUrls.delete(first);
  }
}

/** Returns a URL to display: a blob: URL from the cache if present, otherwise the network URL (and caches it). */
export async function photoSrc(item: FeedItem, networkUrl: string): Promise<string> {
  const known = objectUrls.get(item.id);
  if (known) return known;
  if (/^(data|blob):/.test(networkUrl)) return networkUrl;
  if (!hasCaches()) return networkUrl;
  try {
    const c = await caches.open(PHOTO_CACHE);
    let res = await c.match(keyFor(item.id));
    if (!res && networkUrl) {
      const net = viaNative(networkUrl) ? await nativeFetch(networkUrl, "image/jpeg") : await fetch(networkUrl, { mode: "cors", credentials: "omit" });
      if (net.ok) {
        await c.put(keyFor(item.id), net.clone());
        res = net;
      }
    }
    if (!res) return networkUrl;
    const url = URL.createObjectURL(await res.blob());
    remember(item.id, url); // keeps memory bounded (oldest object URLs revoked)
    return url;
  } catch {
    if (viaNative(networkUrl)) {
      try {
        const url = URL.createObjectURL(await (await nativeFetch(networkUrl, "image/jpeg")).blob());
        remember(item.id, url);
        return url;
      } catch {
        /* fall through */
      }
    }
    return networkUrl; // CORS or quota: just use the network
  }
}

/** Drop cached photos that are no longer in the feed (keeps the newest MAX_PHOTOS). */
export async function prunePhotoCache(items: FeedItem[]) {
  if (!hasCaches()) return;
  try {
    const keep = new Set(items.filter((i) => i.kind === "photo").slice(0, MAX_PHOTOS).map((i) => keyFor(i.id)));
    const c = await caches.open(PHOTO_CACHE);
    for (const req of await c.keys()) if (!keep.has(req.url)) await c.delete(req);
  } catch {
    /* ignore */
  }
}
