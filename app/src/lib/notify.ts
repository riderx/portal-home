// New family message / photo → chime + spoken "Nouveau message de Martin" (once per item).
// Waits until nothing else is on screen (call, assistant, reminder). Read state comes from the hub (item.read).
import type { FeedItem } from "../types";
import { loadJSON, saveJSON } from "./cache";
import { langOf } from "./i18n";
import { PortalNative, safeNative } from "./native";
import { playChime } from "./sounds";
import { getState } from "./store";

const K_SEEN = "ph.announced.v1";
let seen: Record<string, number> | null = loadJSON(K_SEEN);
let pending: FeedItem[] = [];
let timer: number | null = null;

const isFamily = (i: FeedItem) => (i.source === "telegram" || i.source === "upload") && !i.read;

export function onFeed(items: FeedItem[]) {
  const family = items.filter(isFamily);
  if (seen === null) {
    // First run after install/update: don't announce what is already there.
    seen = Object.fromEntries(items.map((i) => [i.id, Date.now()]));
    saveJSON(K_SEEN, seen);
    return;
  }
  const fresh = family.filter((i) => !seen![i.id] && Date.now() - i.createdAt < 6 * 3600000);
  if (!fresh.length) return;
  for (const i of fresh) seen[i.id] = Date.now();
  for (const k of Object.keys(seen)) if (Date.now() - seen[k] > 30 * 86400000) delete seen[k];
  saveJSON(K_SEEN, seen);
  pending.push(...fresh);
  void announce();
}

function busy() {
  const s = getState();
  return !!(s.assistant || s.incoming || (s.call && s.call.phase !== "ended") || s.reminderAlert);
}

async function announce() {
  if (!pending.length) return;
  if (busy()) {
    if (timer == null) timer = window.setTimeout(() => ((timer = null), void announce()), 5000);
    return;
  }
  const items = pending;
  pending = [];
  const fr = langOf(getState().settings.language) !== "en";
  const names = [...new Set(items.map((i) => i.sender || (fr ? "la famille" : "the family")))];
  const who = names.length > 1 ? names.slice(0, -1).join(", ") + (fr ? " et " : " and ") + names[names.length - 1] : names[0];
  let text: string;
  if (items.length === 1) {
    const i = items[0];
    text = i.kind === "photo" ? (fr ? `${who} vous a envoyé une photo.` : `${who} sent you a photo.`) : fr ? `Nouveau message de ${who}.` : `New message from ${who}.`;
  } else {
    text = fr ? `${items.length} nouveaux messages, de ${who}.` : `${items.length} new messages, from ${who}.`;
  }
  text += fr ? " Dites « Bonjour portail, lis-moi mes messages »." : " Say “Hey Portal, read my messages”.";
  await safeNative(() => PortalNative.wakeScreen({ seconds: 120 }), undefined);
  await playChime();
  await safeNative(() => PortalNative.speak({ text, language: fr ? "fr" : "en" }), { engine: "none" });
}
