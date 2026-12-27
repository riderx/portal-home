// Hub synchronisation: state poll (30 s), feed refetch on feedVersion change, hub events/commands,
// heartbeat (5 min), native APK policy (minNativeVersion / install_apk).
import type { DeviceState, HubEvent } from "../types";
import { hub } from "./api";
import { bridge } from "./bridge";
import { cachedFeed, cachedState, loadJSON, prunePhotoCache, saveFeed, saveJSON, saveState } from "./cache";
import { handleLegacyIncoming, startLookIn } from "./calls";
import { flush, logger } from "./logger";
import { langOf } from "./i18n";
import { PortalNative, isNative, safeNative } from "./native";
import { DEFAULT_SETTINGS, getState, go, setState, type Screen } from "./store";
import { refreshWeather } from "./weather";
import { currentBundle, reloadApp, syncChannel } from "./updater";
import { refreshVoiceStatus, syncVoice } from "./voice";
import { tickReminders } from "./reminders";
import { albumItems, refreshAlbums } from "./albums";
import { cachedLocation, detectLocation } from "./location";
import { onFeed } from "./notify";
import type { FeedItem, Settings } from "../types";

const K_HANDLED = "ph.events.handled.v1";
let handled: Record<string, number> = loadJSON(K_HANDLED) || {};
let pollTimer: number | null = null;
let eventTimer: number | null = null;
let hbTimer: number | null = null;
let pollingEvents = false;
let fetchingFeed = false;
let failures = 0;

let hubItems: FeedItem[] = [];

/** The displayed feed = hub items (Telegram, uploads) + Google Photos albums read on the device. */
export function publishFeed(hub?: FeedItem[]) {
  if (hub) hubItems = hub;
  const seen = new Set(hubItems.map((i) => i.id));
  setState({ feed: [...hubItems, ...albumItems().filter((i) => !seen.has(i.id))] });
}

/**
 * Location: detected from the network (user decision), so the Portal is right wherever it is plugged in.
 * The hub location is only a fallback (detection failed), unless the hub sets `locationFixed: true`.
 */
function withLocation(settings: Settings): Settings {
  if ((settings as { locationFixed?: boolean }).locationFixed) return settings;
  const loc = cachedLocation();
  if (!loc) return settings;
  return { ...settings, city: loc.city || settings.city, lat: loc.lat, lon: loc.lon };
}

async function ensureLocation(hubSettings: Partial<Settings> | undefined) {
  if ((hubSettings as { locationFixed?: boolean } | undefined)?.locationFixed) return;
  const before = cachedLocation();
  const loc = await detectLocation();
  if (!loc || (before && before.lat === loc.lat && before.lon === loc.lon && before.at === loc.at)) return;
  setState({ settings: withLocation({ ...DEFAULT_SETTINGS, ...(hubSettings || {}) } as Settings) });
  void refreshWeather(true);
}

export function restoreFromCache() {
  const st = cachedState();
  if (st) applyState(st, true);
  const f = cachedFeed();
  if (f) {
    hubItems = f.items;
    setState({ feedVersion: f.version });
    publishFeed();
  }
}

function applyState(st: DeviceState, fromCache = false) {
  const settings = withLocation({ ...DEFAULT_SETTINGS, ...(st.settings || {}) });
  setState({
    settings,
    contacts: st.contacts || [],
    reminders: st.reminders || [],
    minNativeVersion: st.minNativeVersion || 1,
    invite: st.invite || null,
    agenda: st.agenda || [],
    birthdays: st.birthdays || [],
    apk: st.apk || null,
    ...(fromCache ? {} : { online: true, lastStateAt: Date.now() }),
  });
  document.documentElement.lang = langOf(settings.language);
  if (!fromCache) {
    bridge.configure(settings.bridgeUrl, getState().provisioning.deviceToken);
    void syncVoice();
    void syncChannel(settings.updateChannel);
    void refreshWeather();
    void ensureLocation(st.settings);
    void refreshAlbums();
    tickReminders();
  }
}

export async function refreshState() {
  const p = getState().provisioning;
  if (!p.hubUrl || !p.deviceToken) return;
  let st: DeviceState;
  try {
    st = await hub.getState();
    failures = 0;
  } catch (e) {
    failures++;
    if (failures >= 2) setState({ online: false });
    if (failures === 2 || failures % 20 === 0) logger.warn("state fetch failed", String(e));
    return;
  }
  applyState(st);
  saveState(st);
  if (st.feedVersion !== getState().feedVersion || !getState().feed.length) void refreshFeed(st.feedVersion);
  void handleEvents(st.events || []);
  void nativePolicy(st);
}

export async function refreshFeed(version?: number) {
  if (fetchingFeed) return;
  fetchingFeed = true;
  try {
    const r = await hub.getFeed(500);
    const v = version ?? getState().feedVersion;
    setState({ feedVersion: v });
    publishFeed(r.items || []);
    onFeed(r.items || []);
    saveFeed(v, r.items || []);
    void prunePhotoCache(getState().feed);
  } catch (e) {
    logger.warn("feed fetch failed", String(e));
  } finally {
    fetchingFeed = false;
  }
}

async function ack(id: string) {
  try {
    await hub.ack(id);
  } catch (e) {
    logger.warn("ack failed", id, String(e));
  }
}

async function handleEvents(events: HubEvent[]) {
  for (const ev of events) {
    if (!ev || !ev.id || handled[ev.id]) continue;
    handled[ev.id] = Date.now();
    for (const k of Object.keys(handled)) if (Date.now() - handled[k] > 7 * 86400000) delete handled[k];
    saveJSON(K_HANDLED, handled);
    // Commands that destroy this JS context must be acked first.
    await ack(ev.id);
    try {
      await runEvent(ev);
    } catch (e) {
      logger.error("event failed", ev.type, ev.command, e);
    }
  }
}

async function runEvent(ev: HubEvent) {
  logger.info("event", ev.type, ev.command || "");
  if (ev.type === "incoming_call") {
    // Stale legacy calls (older than 60 s) are ignored.
    if (Date.now() - (ev.createdAt || 0) < 60000) handleLegacyIncoming(ev);
    return;
  }
  if (ev.type === "look_in") {
    if (Date.now() - (ev.createdAt || 0) < 90000) await startLookIn(ev);
    return;
  }
  if (ev.type !== "command") return;
  const lang = langOf(getState().settings.language);
  switch (ev.command) {
    case "screenshot": {
      // Remote screenshot (no USB needed): POST /api/admin/command {"command":"screenshot"}.
      const shot = await PortalNative.screenshot!({ quality: 70 });
      await hub.uploadScreenshot(shot.jpeg);
      break;
    }
    case "reload":
      await flush();
      await reloadApp();
      break;
    case "restart_voice":
      await safeNative(() => PortalNative.restartVoice(), undefined);
      await syncVoice(true);
      break;
    case "restart_app":
      await flush();
      await safeNative(() => PortalNative.restartApp(), undefined);
      break;
    case "install_apk": {
      const apk = getState().apk;
      if (apk && apk.url) await installApk(apk.url, apk.versionCode, true);
      else logger.warn("install_apk: no apk advertised in state");
      break;
    }
    case "show_message":
      if (ev.text) setState({ message: { text: ev.text, at: Date.now() }, nightWokenUntil: Date.now() + 10 * 60000 });
      break;
    case "speak":
      if (ev.text) {
        setState({ subtitle: ev.text, nightWokenUntil: Date.now() + 60000 });
        await safeNative(() => PortalNative.speak({ text: ev.text!, language: lang }), { engine: "none" });
        setTimeout(() => setState((s) => (s.subtitle === ev.text ? { subtitle: null } : {})), 4000);
      }
      break;
    case "assistant_test": {
      // Remote check of the voice: open a conversation like the wake word does, optionally "say" a sentence.
      const { onWake } = await import("./assistant");
      const { liveActive, liveSay } = await import("./live");
      onWake();
      if (ev.text) {
        for (let i = 0; i < 40 && !liveActive(); i++) await new Promise((r) => setTimeout(r, 250));
        await new Promise((r) => setTimeout(r, 1500));
        liveSay(ev.text);
      }
      break;
    }
    case "go":
      // Remote check of a screen: POST /api/admin/command {"command":"go","screen":"contacts"} (then a screenshot).
      if (ev.screen && ["home", "photos", "contacts", "reminders", "system"].includes(ev.screen)) go(ev.screen as Screen);
      break;
    case "set_volume":
      if (typeof ev.level === "number") await safeNative(() => PortalNative.setVolume({ level: Math.max(0, Math.min(100, ev.level!)) }), { level: 0 });
      break;
    default:
      logger.warn("unknown command", ev.command);
  }
}

async function installApk(url: string, versionCode: number, explicit: boolean) {
  if (!isNative) return;
  const info = await safeNative(() => PortalNative.getDeviceInfo(), null);
  if (info && info.versionCode >= versionCode && !explicit) return;
  const last = loadJSON<{ v: number; at: number }>("ph.apk.attempt");
  if (!explicit && last && last.v === versionCode && Date.now() - last.at < 6 * 3600000) return;
  saveJSON("ph.apk.attempt", { v: versionCode, at: Date.now() });
  logger.info("installing apk", versionCode);
  const r = await safeNative(() => PortalNative.installApk({ url }), { status: "error" });
  logger.info("installApk result", r.status);
}

/** Web bundle needs a newer native plugin than installed → install the advertised APK. */
async function nativePolicy(st: DeviceState) {
  const nv = getState().nativeVersion;
  if (!isNative || !st.apk) return;
  if (nv < (st.minNativeVersion || 1)) {
    logger.warn(`native ${nv} < required ${st.minNativeVersion}; installing apk ${st.apk.versionCode}`);
    await installApk(st.apk.url, st.apk.versionCode, false);
  }
}

export async function heartbeat() {
  const p = getState().provisioning;
  if (!p.hubUrl || !p.deviceToken) return;
  const info = await safeNative(() => PortalNative.getDeviceInfo(), null);
  await refreshVoiceStatus();
  const v = getState().voice;
  const s = getState();
  try {
    await hub.heartbeat({
      appVersion: info ? info.versionName : "web",
      bundleVersion: await currentBundle(),
      nativeVersion: s.nativeVersion,
      battery: info ? info.battery : -1,
      freeRamMb: info ? info.freeRamMb : 0,
      voice: v ? { wake: v.wake, stt: v.stt, tts: v.tts } : { wake: "error", stt: "error", tts: "error" },
      lastError: s.lastError,
      // extras (ignored by older hubs)
      webView: info ? info.webViewVersion : navigator.userAgent,
      android: info ? info.android : "",
      bridge: s.bridge,
      telegram: s.telegram,
      screen: s.screen,
      night: s.night,
    });
  } catch (e) {
    logger.warn("heartbeat failed", String(e));
  }
}

async function pollEvents() {
  const p = getState().provisioning;
  if (!p.hubUrl || !p.deviceToken || pollingEvents) return;
  pollingEvents = true;
  try {
    const r = await hub.getEvents();
    if (r.events?.length) void handleEvents(r.events);
  } catch {
    /* ignore older hubs (404) or transient blips; refreshState tracks online/offline */
  } finally {
    pollingEvents = false;
  }
}

export function startSync() {
  void refreshState();
  if (pollTimer == null) pollTimer = window.setInterval(() => void refreshState(), 30000);
  if (eventTimer == null) eventTimer = window.setInterval(() => void pollEvents(), 5000);
  if (hbTimer == null) {
    window.setTimeout(() => void heartbeat(), 8000);
    hbTimer = window.setInterval(() => void heartbeat(), 5 * 60000);
  }
  bridge.onOpen(() => void refreshState());
  window.addEventListener("ph:refresh-state", () => void refreshState());
  window.addEventListener("online", () => {
    void refreshState();
    bridge.kick();
  });
}
