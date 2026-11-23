// Open-Meteo (no API key). Refreshed every 30 min, cached for offline use.
import { hub } from "./api";
import { loadJSON, saveJSON } from "./cache";
import { t } from "./i18n";
import { logger } from "./logger";
import { getState, setState, type WeatherInfo } from "./store";

export type WeatherKind = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "showers" | "storm";

export function kindOf(code: number): WeatherKind {
  if (code === 0) return "clear";
  if (code <= 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if ((code >= 61 && code <= 67) || code === 80 || code === 81 || code === 82) return code >= 80 ? "showers" : "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloudy";
}

export function weatherLabel(w: WeatherInfo): string {
  const k = kindOf(w.code);
  const d = t().weather;
  if (k === "clear" && !w.isDay) return d.clearNight;
  return d[k];
}

/** Plain string for the assistant context, e.g. "Lyon : 12 °C, Nuageux (min 6 °C, max 15 °C)". */
export function weatherString(): string {
  const s = getState();
  const w = s.weather;
  if (!w) return "";
  const where = s.settings.city ? `${s.settings.city}: ` : "";
  return `${where}${Math.round(w.temp)} °C, ${weatherLabel(w)} (min ${Math.round(w.min)} °C, max ${Math.round(w.max)} °C)`;
}

/**
 * Open-Meteo forecast (query string without the "?"). Direct first; through the hub when the Portal's network
 * can't reach it (Open-Meteo is IPv4-only and some Wi-Fi networks only give the Portal IPv6).
 */
let viaHub = false;
export async function openMeteo(query: string): Promise<any> {
  if (!viaHub) {
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`, { signal: AbortSignal.timeout(6000) });
      if (r.ok) return await r.json();
    } catch {
      viaHub = true; // remember: don't wait 6 s every time on this network
      window.setTimeout(() => (viaHub = false), 30 * 60000);
    }
  }
  return hub.weather(query);
}

let timer: number | null = null;
let lastKey = "";

export async function refreshWeather(force = false) {
  const { lat, lon } = getState().settings;
  if (!lat && !lon) return;
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cur = getState().weather;
  if (!force && cur && key === lastKey && Date.now() - cur.fetchedAt < 25 * 60000) return;
  lastKey = key;
  const query =
    `latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto`;
  try {
    // Direct first; through the hub when the Portal's network can't reach Open-Meteo (IPv4-only host, and some
    // Wi-Fi networks only give the Portal IPv6).
    const j = await openMeteo(query);
    const w: WeatherInfo = {
      temp: j.current.temperature_2m,
      code: j.current.weather_code,
      isDay: !!j.current.is_day,
      max: j.daily.temperature_2m_max[0],
      min: j.daily.temperature_2m_min[0],
      fetchedAt: Date.now(),
    };
    setState({ weather: w });
    saveJSON("ph.weather.v1", w);
  } catch (e) {
    logger.warn("weather failed", String(e));
  }
}

export function startWeather() {
  const cached = loadJSON<WeatherInfo>("ph.weather.v1");
  if (cached && Date.now() - cached.fetchedAt < 6 * 3600000) setState({ weather: cached });
  void refreshWeather();
  if (timer == null) timer = window.setInterval(() => void refreshWeather(), 30 * 60000);
}
