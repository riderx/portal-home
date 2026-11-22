// Capgo live updates for the web layer. Native side is configured in capacitor.config.ts.
// A home launcher almost never goes to the background, so downloaded bundles are applied by us
// at a safe moment (idle on Home, or at night) instead of waiting for "atBackground".
import { CapacitorUpdater } from "@capgo/capacitor-updater";
import { SplashScreen } from "@capacitor/splash-screen";
import { isNative } from "./native";
import { logger } from "./logger";
import { getState, setState } from "./store";

let lastChannel = "";
let lastInteraction = Date.now();

export function markInteraction() {
  lastInteraction = Date.now();
}

export async function initUpdater() {
  if (!isNative) return;
  try {
    await CapacitorUpdater.notifyAppReady(); // must happen early, or Capgo rolls the bundle back
  } catch (e) {
    logger.warn("notifyAppReady failed", String(e));
  }
  try {
    await SplashScreen.hide();
  } catch {
    /* already hidden */
  }
  try {
    const cur = await CapacitorUpdater.current();
    setState({ bundleVersion: cur.bundle?.version || "builtin" });
  } catch {
    /* ignore */
  }
  try {
    await CapacitorUpdater.addListener("downloadComplete", (ev: any) => {
      logger.info("capgo: downloaded", ev?.bundle?.version);
      setState({ pendingUpdate: ev?.bundle?.version || "pending" });
    });
    await CapacitorUpdater.addListener("updateFailed", (ev: any) => logger.error("capgo: update failed", ev?.bundle?.version));
  } catch {
    /* ignore */
  }
  window.setInterval(applyIfSafe, 30000);
}

/** settings.updateChannel → CapacitorUpdater.setChannel (only when it changes). */
export async function syncChannel(channel: string) {
  if (!isNative || !channel || channel === lastChannel) return;
  const stored = localStorage.getItem("ph.capgo.channel");
  lastChannel = channel;
  if (stored === channel) return;
  try {
    await CapacitorUpdater.setChannel({ channel, triggerAutoUpdate: true });
    localStorage.setItem("ph.capgo.channel", channel);
    logger.info("capgo channel set", channel);
  } catch (e) {
    lastChannel = "";
    logger.warn("setChannel failed", String(e));
  }
}

function safeMoment(): boolean {
  const s = getState();
  if (s.call || s.incoming || s.assistant || s.reminderAlert || s.message) return false;
  if (s.night) return true;
  return s.screen === "home" && !s.dockVisible && Date.now() - lastInteraction > 120000;
}

async function applyIfSafe() {
  if (!getState().pendingUpdate || !safeMoment()) return;
  try {
    logger.info("capgo: applying update now");
    await CapacitorUpdater.reload();
  } catch (e) {
    logger.warn("capgo reload failed", String(e));
  }
}

/** "reload" command: apply a pending bundle if any, else plain reload. */
export async function reloadApp() {
  if (isNative) {
    try {
      await CapacitorUpdater.reload();
      return;
    } catch {
      /* fall through */
    }
  }
  location.reload();
}

export async function currentBundle(): Promise<string> {
  if (!isNative) return "dev";
  try {
    return (await CapacitorUpdater.current()).bundle?.version || "builtin";
  } catch {
    return "unknown";
  }
}
