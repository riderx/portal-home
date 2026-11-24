// App startup: wiring between native events, bridge, hub sync and timers.
import { wireHardware } from "./hardware";
import { hub } from "./api";
import { onFinal, onPartial, onWake, closeAssistant } from "./assistant";
import { bridge } from "./bridge";
import { handleBridgeMessage, hangUp } from "./calls";
import { captureGlobalErrors, installLogger, logger } from "./logger";
import { PortalNative, isNative, safeNative } from "./native";
import { tickNight, wakeFromNight } from "./night";
import { maybeShowNext, startReminders } from "./reminders";
import { getState, go, setState, subscribe } from "./store";
import { publishFeed, refreshFeed, refreshState, restoreFromCache, startSync } from "./sync";
import { startAlbums } from "./albums";
import { initUpdater, markInteraction } from "./updater";
import { refreshVoiceStatus } from "./voice";
import { startWeather } from "./weather";
import type { Provisioning } from "../types";

export async function boot(opts: { mock: boolean }) {
  captureGlobalErrors();
  installLogger((entries) => hub.log(entries));
  if (opts.mock) {
    const m = await import("../mock/mock");
    m.installMock();
  }
  void initUpdater(); // notifyAppReady as early as possible

  const info = await safeNative(() => PortalNative.getInfo(), { nativeVersion: 0, versionName: "web", versionCode: 0 });
  setState({ nativeVersion: info.nativeVersion });

  const prov = await safeNative(() => PortalNative.getProvisioning(), { hubUrl: null, deviceToken: null } as Provisioning);
  setState({ provisioning: prov });
  restoreFromCache();

  if (!prov.hubUrl || !prov.deviceToken) setState({ screen: "setup" });

  wireNative();
  wireHardware();
  bridge.on((m) => {
    if (m.type === "contacts_changed") void refreshState();
    else if (m.type === "new_message") {
      void refreshState();
      void refreshFeed();
    } else handleBridgeMessage(m);
  });

  if (isNative) {
    await safeNative(() => PortalNative.setKeepScreenOn({ on: true }), undefined);
    const perms = await safeNative(() => PortalNative.ensurePermissions(), null);
    if (perms && (!perms.camera || !perms.microphone)) logger.warn("permissions missing", perms);
  }

  startSync();
  startWeather();
  startAlbums(() => publishFeed());
  startReminders();

  // 1 Hz clock + night mode + deferred reminders. Cheap: only the clock re-renders on `now`.
  window.setInterval(() => {
    const now = Date.now();
    const s = getState();
    if (Math.floor(now / 5000) !== Math.floor(s.now / 5000)) setState({ now });
    tickNight(now);
  }, 1000);
  // A reminder waiting behind a call shows right after it.
  subscribe(() => {
    const s = getState();
    if (!s.call && !s.incoming && !s.reminderAlert) maybeShowNext();
  });

  // Left on another screen (contacts, reminders, settings…) and nobody touches it: back to the home screen.
  let lastTouch = Date.now();
  let lastScreen = getState().screen;
  window.setInterval(() => {
    const s = getState();
    if (s.screen !== lastScreen) {
      lastScreen = s.screen;
      lastTouch = Date.now();
    }
    if (s.screen === "home" || s.screen === "setup") return;
    if (s.call || s.incoming || s.assistant || s.reminderAlert) {
      lastTouch = Date.now();
      return;
    }
    const limit = s.screen === "admin" ? 5 * 60000 : 2 * 60000;
    if (Date.now() - lastTouch > limit) {
      logger.info("idle: back to home from", s.screen);
      go("home");
    }
  }, 5000);

  // Any touch counts as activity (updater idle detection, night wake, back-to-home timer).
  const onTouch = () => {
    lastTouch = Date.now();
    markInteraction();
    if (getState().night) wakeFromNight();
  };
  window.addEventListener("pointerdown", onTouch, { passive: true } as any);
  window.addEventListener("touchstart", onTouch, { passive: true } as any);

  setState({ booted: true });
  window.setInterval(() => void refreshVoiceStatus(), 15000);
  logger.info("boot", { native: info, ua: navigator.userAgent });
}

function wireNative() {
  void PortalNative.addListener("wake", (e: { trailingText?: string }) => {
    wakeFromNight();
    onWake(e?.trailingText || "");
  });
  void PortalNative.addListener("partialTranscript", (e) => onPartial(e));
  void PortalNative.addListener("finalTranscript", (e) => void onFinal(e));
  void PortalNative.addListener("voiceStatus", (v) => setState({ voice: v }));
  void PortalNative.addListener("systemMenu", () => go("system"));
  let lastProgress = 0;
  void PortalNative.addListener("modelProgress", (e: { state?: string }) => {
    // progress events arrive every 1 %: refresh at most every 3 s, but always on state changes
    const now = Date.now();
    if (e && e.state !== "downloading") lastProgress = 0;
    if (now - lastProgress < 3000) return;
    lastProgress = now;
    void refreshVoiceStatus();
  });
  void PortalNative.addListener("apkStatus", (e) => logger.info("apk status", e));
  void PortalNative.addListener("provisioning", (p: Provisioning) => {
    setState({ provisioning: p, screen: p.hubUrl && p.deviceToken ? "home" : "setup" });
    void refreshState();
  });
  void PortalNative.addListener("backButton", (e: { home?: boolean }) => {
    // Back on Home does nothing (we are the launcher); elsewhere it goes one step back.
    // The Home key (home=true) always returns to the home screen, except during calls.
    const s = getState();
    if (e && e.home) {
      if (s.incoming || (s.call && s.call.phase !== "ended")) return;
      if (s.call) hangUp();
      closeAssistant();
      setState({ message: null, dockVisible: false });
      if (s.screen !== "setup") go("home");
      return;
    }
    if (s.incoming) return;
    if (s.call) {
      if (s.call.phase === "ended") hangUp();
      return;
    }
    if (s.assistant) return closeAssistant();
    if (s.message) return setState({ message: null });
    if (s.screen !== "home" && s.screen !== "setup") go("home");
    else setState({ dockVisible: false });
  });
}
