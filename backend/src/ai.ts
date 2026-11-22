import Anthropic from "@anthropic-ai/sdk";
import type { Env } from "./env";

export const MODEL = "claude-opus-5-5";
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export function claude(env: Env) {
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
}

export const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  fr: "French",
  es: "Spanish",
  de: "German",
  it: "Italian",
  pt: "Portuguese",
  nl: "Dutch",
};

export const langName = (code: string) => LANGUAGE_NAMES[code] ?? code;
