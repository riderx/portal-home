export interface Env {
  AI: Ai;
  DB: D1Database;
  PHOTOS: R2Bucket;
  CALL_ROOM: DurableObjectNamespace;

  // vars
  GRANDPA_NAME: string;
  LANGUAGE: string;
  CITY: string;
  LAT: string;
  LON: string;
  TIMEZONE: string;
  WAKE_WORD: string;
  GOOGLE_ALBUM_URLS: string;
  BRIDGE_URL?: string;
  PUBLIC_URL?: string;

  // secrets
  ANTHROPIC_API_KEY: string;
  DEVICE_TOKEN: string;
  FAMILY_PASSCODE: string;
  SIGNING_KEY: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TURN_KEY_ID?: string;
  TURN_API_TOKEN?: string;
  ADMIN_TOKEN?: string;
  BRIDGE_TOKEN?: string;
}

/** Admin overrides stored in D1 (kv 'settings'), cached per isolate for 15 s. */
let overrides: Record<string, unknown> = {};
let overridesAt = 0;

export async function refreshSettings(env: Env, force = false) {
  if (!force && Date.now() - overridesAt < 15_000) return;
  try {
    const row = await env.DB.prepare("SELECT value FROM kv WHERE key='settings'").first<{ value: string }>();
    overrides = row ? JSON.parse(row.value) : {};
    overridesAt = Date.now();
  } catch (e) {
    console.error("settings load failed", e);
  }
}

export const SETTING_KEYS = [
  "grandpaName", "language", "city", "lat", "lon", "timezone", "wakeWord", "bridgeUrl", "nightStart", "nightEnd",
  "slideSeconds", "allowCloudSpeech", "highAccuracyStt", "voice", "updateChannel", "adminPin",
  "assistantName", "googleAlbumUrls", "nightMode", "locationFixed",
] as const;

/** Merge a partial settings object into the D1 overrides (unknown keys dropped; null removes a key). */
export async function patchSettings(env: Env, patch: Record<string, unknown>) {
  await refreshSettings(env, true);
  const next: Record<string, unknown> = { ...overrides };
  for (const [k, v] of Object.entries(patch)) {
    if (!(SETTING_KEYS as readonly string[]).includes(k)) continue;
    if (v === null) delete next[k];
    else next[k] = v;
  }
  await env.DB.prepare("INSERT INTO kv(key,value) VALUES('settings',?1) ON CONFLICT(key) DO UPDATE SET value=?1")
    .bind(JSON.stringify(next))
    .run();
  overrides = next;
  overridesAt = Date.now();
  return settings(env);
}

export function settings(env: Env) {
  const base = {
    grandpaName: env.GRANDPA_NAME || "Grandpa",
    language: env.LANGUAGE || "en",
    city: env.CITY || "",
    lat: Number(env.LAT || 0),
    lon: Number(env.LON || 0),
    timezone: env.TIMEZONE || "UTC",
    wakeWord: env.WAKE_WORD || "",
    bridgeUrl: (env.BRIDGE_URL || null) as string | null,
    nightStart: "22:00",
    nightEnd: "07:00",
    slideSeconds: 12,
    allowCloudSpeech: true,
    highAccuracyStt: false,
    voice: "local" as "local" | "cloud",
    updateChannel: "production",
    adminPin: "1234",
    assistantName: "",
    googleAlbumUrls: (env.GOOGLE_ALBUM_URLS || "").split(/[\s,]+/).filter(Boolean) as string[],
    nightMode: false,
    // false: the Portal detects its own location (Wi-Fi / network) and the app sends it with each request.
    locationFixed: false,
  };
  const merged = { ...base, ...(overrides as Partial<typeof base>) };
  if (!merged.wakeWord) merged.wakeWord = merged.language === "fr" ? "bonjour portail" : "hey portal";
  return merged;
}
