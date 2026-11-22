import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.portalhome",
  appName: "Portal Home",
  webDir: "dist",
  android: {
    // Portal runs Android 9 with an unknown system WebView: never let Capacitor refuse to start.
    minWebViewVersion: 55,
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: true, // chrome://inspect over adb for remote debugging; harmless on a private device
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: false, // required by the Capgo instant-apply mode; the updater (or our JS) hides it
      backgroundColor: "#16120f",
      showSpinner: false,
    },
    CapacitorUpdater: {
      // Capgo cloud (default updateUrl/statsUrl/channelUrl point to api.capgo.app).
      // "atInstall" == autoUpdate on + directUpdate "atInstall" (the non-deprecated spelling):
      // apply instantly right after a fresh native install, otherwise download in the
      // background and apply on the next safe moment (our JS calls reload() when idle,
      // because a home launcher practically never goes to the background).
      autoUpdate: "atInstall",
      autoSplashscreen: true,
      autoSplashscreenTimeout: 10000,
      appReadyTimeout: 15000,
      responseTimeout: 30,
      periodCheckDelay: 600, // the minimum Capgo allows; bundles apply as soon as they are downloaded
      autoDeleteFailed: true,
      autoDeletePrevious: true,
      resetWhenUpdate: true,
      defaultChannel: "production",
      allowSetDefaultChannel: true,
      persistDefaultChannelOnReinstall: true,
    },
  },
};

export default config;
