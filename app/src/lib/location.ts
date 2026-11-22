// Where is the Portal? 1) Wi-Fi positioning (nearby access points → Google, ~20-100 m, native, key in
// device prefs), 2) IP geolocation (city-level, often wrong: it gives the ISP's routing city).
// The city name comes from OpenStreetMap reverse geocoding. Cached 12 h, re-detected after that.
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { loadJSON, saveJSON } from "./cache";
import { logger } from "./logger";
import { PortalNative } from "./native";

export interface DetectedLocation {
  city: string;
  lat: number;
  lon: number;
  timezone: string | null;
  at: number;
  source?: "wifi" | "ip";
  accuracy?: number;
}

const K_LOC = "ph.location.v2";
let inflight: Promise<DetectedLocation | null> | null = null;

export function cachedLocation(): DetectedLocation | null {
  return loadJSON<DetectedLocation>(K_LOC);
}

async function getJson(url: string, headers?: Record<string, string>): Promise<any> {
  if (Capacitor.isNativePlatform()) {
    const r = await CapacitorHttp.get({ url, headers, connectTimeout: 15000, readTimeout: 15000 });
    if (r.status >= 400) throw new Error(`${url} HTTP ${r.status}`);
    return typeof r.data === "string" ? JSON.parse(r.data) : r.data;
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} HTTP ${r.status}`);
  return r.json();
}

async function cityName(lat: number, lon: number): Promise<string> {
  try {
    const j = await getJson(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=12&accept-language=fr&lat=${lat}&lon=${lon}`, {
      "User-Agent": "PortalHome/1.0 (private family photo frame)",
    });
    const a = j.address || {};
    return a.city || a.town || a.village || a.municipality || a.suburb || a.county || "";
  } catch (e) {
    logger.warn("reverse geocode failed", String(e));
    return "";
  }
}

async function lookup(): Promise<DetectedLocation> {
  if (PortalNative.wifiLocate) {
    try {
      const w = await PortalNative.wifiLocate();
      const city = await cityName(w.lat, w.lon);
      logger.info("wifi location", city, Math.round(w.accuracy) + " m", w.aps + " APs");
      return { city, lat: w.lat, lon: w.lon, timezone: null, at: Date.now(), source: "wifi", accuracy: w.accuracy };
    } catch (e) {
      logger.warn("wifi location failed", String(e));
    }
  }
  return ipLookup();
}

/** Two free, keyless IP providers; the second is a fallback. */
async function ipLookup(): Promise<DetectedLocation> {
  try {
    const j = await getJson("https://ipwho.is/?fields=success,city,latitude,longitude,timezone");
    if (j.success && j.latitude) return { city: j.city || "", lat: j.latitude, lon: j.longitude, timezone: j.timezone?.id || null, at: Date.now(), source: "ip" };
    throw new Error("ipwho.is: no result");
  } catch (e) {
    logger.warn("ipwho.is failed", String(e));
    const j = await getJson("https://get.geojs.io/v1/ip/geo.json");
    return { city: j.city || "", lat: Number(j.latitude), lon: Number(j.longitude), timezone: j.timezone || null, at: Date.now(), source: "ip" };
  }
}

export function detectLocation(force = false): Promise<DetectedLocation | null> {
  const c = cachedLocation();
  // Wi-Fi fixes are kept 12 h; IP guesses only 30 min, so Wi-Fi takes over as soon as it works.
  const ttl = c?.source === "wifi" ? 12 * 3600000 : 30 * 60000;
  if (!force && c && Date.now() - c.at < ttl) return Promise.resolve(c);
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
