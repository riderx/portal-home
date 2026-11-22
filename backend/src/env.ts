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

export function settings(env: Env) {
  const language = env.LANGUAGE || "en";
  return {
    grandpaName: env.GRANDPA_NAME || "Grandpa",
    language,
    city: env.CITY || "",
    lat: Number(env.LAT || 0),
    lon: Number(env.LON || 0),
    timezone: env.TIMEZONE || "UTC",
    wakeWord: env.WAKE_WORD || (language === "fr" ? "bonjour portail" : "hey portal"),
  };
}
