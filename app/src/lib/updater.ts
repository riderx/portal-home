// Capgo live updates for the web layer. Native side is configured in capacitor.config.ts.
// A home launcher never goes to the background, so a downloaded bundle is applied by us right away:
// a short "Mise à jour…" notice, then reload. Nobody has to do anything. The only wait is for a call,
// an incoming call, the assistant or a reminder on screen to finish.
import { CapacitorUpdater } from "@capgo/capacitor-updater";
import { SplashScreen } from "@capacitor/splash-screen";
import { isNative } from "./native";
import { logger } from "./logger";
import { getState, setState } from "./store";

let lastChannel = "";
/** Kept for callers; updates no longer wait for the user to be idle. */
export function markInteraction() {}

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
    const ready = (ev: any) => {
      logger.info("capgo: update ready", ev?.bundle?.version);
      setState({ pendingUpdate: ev?.bundle?.version || "pending" });
      void applyIfSafe();
    };
    await CapacitorUpdater.addListener("downloadComplete", ready);
    await CapacitorUpdater.addListener("updateAvailable", ready);
    await CapacitorUpdater.addListener("updateFailed", (ev: any) => logger.error("capgo: update failed", ev?.bundle?.version));
  } catch {
    /* ignore */
  }
  window.setInterval(applyIfSafe, 5000);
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
  return !(s.call || s.incoming || s.assistant || s.reminderAlert || s.message);
}

let applying = false;

/** Full-screen notice drawn outside React, so it shows even while the app reloads. */
function showUpdatingNotice() {
  const fr = (getState().settings.language || "fr").startsWith("fr");
  const el = document.createElement("div");
  el.setAttribute("role", "status");
  el.style.cssText =
    "position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;" +
    "background:rgba(22,18,15,0.92);color:#f3eee6;font:400 40px/1.3 system-ui,sans-serif;text-align:center;";
  el.textContent = fr ? "Mise à jour… un instant" : "Updating… one moment";
  document.body.appendChild(el);
}

async function applyIfSafe() {
  if (applying || !getState().pendingUpdate || !safeMoment()) return;
  applying = true;
  try {
    logger.info("capgo: applying update now", getState().pendingUpdate);
    showUpdatingNotice();
    await new Promise((r) => setTimeout(r, 2500));
    await CapacitorUpdater.reload();
  } catch (e) {
    applying = false;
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
