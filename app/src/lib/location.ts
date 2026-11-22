// Where is the Portal? When the hub has no location (settings.lat/lon = 0), detect it from the network
// (IP geolocation, city-level) and use it for the weather and the assistant. Cached 12 h, re-detected
// after that so a move is picked up. An explicit hub location always wins.
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { loadJSON, saveJSON } from "./cache";
import { logger } from "./logger";

export interface DetectedLocation {
  city: string;
  lat: number;
  lon: number;
  timezone: string | null;
  at: number;
}

const K_LOC = "ph.location.v1";
let inflight: Promise<DetectedLocation | null> | null = null;

export function cachedLocation(): DetectedLocation | null {
  return loadJSON<DetectedLocation>(K_LOC);
}

async function getJson(url: string): Promise<any> {
  if (Capacitor.isNativePlatform()) {
    const r = await CapacitorHttp.get({ url, connectTimeout: 15000, readTimeout: 15000 });
    if (r.status >= 400) throw new Error(`${url} HTTP ${r.status}`);
    return typeof r.data === "string" ? JSON.parse(r.data) : r.data;
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} HTTP ${r.status}`);
  return r.json();
}

/** Two free, keyless providers; the second is a fallback. */
async function lookup(): Promise<DetectedLocation> {
  try {
    const j = await getJson("https://ipwho.is/?fields=success,city,latitude,longitude,timezone");
    if (j.success && j.latitude) return { city: j.city || "", lat: j.latitude, lon: j.longitude, timezone: j.timezone?.id || null, at: Date.now() };
    throw new Error("ipwho.is: no result");
  } catch (e) {
    logger.warn("ipwho.is failed", String(e));
    const j = await getJson("https://get.geojs.io/v1/ip/geo.json");
    return { city: j.city || "", lat: Number(j.latitude), lon: Number(j.longitude), timezone: j.timezone || null, at: Date.now() };
  }
}

export function detectLocation(force = false): Promise<DetectedLocation | null> {
  const c = cachedLocation();
  if (!force && c && Date.now() - c.at < 12 * 3600000) return Promise.resolve(c);
  if (inflight) return inflight;
  inflight = lookup()
    .then((loc) => {
      saveJSON(K_LOC, loc);
      logger.info("location detected", loc.city, loc.lat.toFixed(2), loc.lon.toFixed(2));
      return loc;
    })
    .catch((e) => {
      logger.warn("location detection failed", String(e));
      return c;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
