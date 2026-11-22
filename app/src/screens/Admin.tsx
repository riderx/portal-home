// Hidden admin screen: hold the clock for 5 s, then PIN (settings.adminPin, default 1234).
import { openSystemSettings, showFamilyInvite } from "../lib/assistant";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../components/Button";
import { startListening } from "../lib/assistant";
import { bridge } from "../lib/bridge";
import { useT, langOf } from "../lib/i18n";
import { recentLogs } from "../lib/logger";
import { PortalNative, safeNative, type DeviceInfo } from "../lib/native";
import { startRingtone, stopRingtone } from "../lib/sounds";
import { getState, go, useStore } from "../lib/store";
import { refreshFeed, refreshState, heartbeat } from "../lib/sync";
import { reloadApp } from "../lib/updater";
import { refreshVoiceStatus, syncVoice } from "../lib/voice";

function PinPad({ onOk }: { onOk: () => void }) {
  const T = useT();
  const pin = useStore((s) => s.settings.adminPin) || "1234";
  const [v, setV] = useState("");
  const [err, setErr] = useState(false);
  const press = (d: string) => {
    const n = (v + d).slice(0, 8);
    setErr(false);
    setV(n);
    if (n.length >= pin.length) {
      if (n === pin) onOk();
      else {
        setErr(true);
        setV("");
      }
    }
  };
  return (
    <div className="screen pin">
      <header className="bar bar-top">
        <Button icon="back" label={T.back} onPress={() => go("home")} />
        <h1 className="screen-title">{T.pinTitle}</h1>
        <span className="bar-spacer" />
      </header>
      <p className={`pin-dots ${err ? "is-error" : ""}`}>{err ? T.wrongPin : v.replace(/./g, "●") || "····"}</p>
      <div className="pin-grid">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((d, i) =>
          d ? (
            <Button key={i} label={d} onPress={() => (d === "⌫" ? setV(v.slice(0, -1)) : press(d))} className="pin-key" />
          ) : (
            <span key={i} />
          ),
        )}
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="admin-row">
      <span className="admin-k">{k}</span>
      <span className="admin-v">{v}</span>
    </div>
  );
}

export function Admin() {
  const [ok, setOk] = useState(false);
  if (!ok) return <PinPad onOk={() => setOk(true)} />;
  return <AdminPanel />;
}

function AdminPanel() {
  const s = useStore((x) => x);
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const load = () => {
      void safeNative(() => PortalNative.getDeviceInfo(), null).then(setInfo);
      void refreshVoiceStatus();
    };
    load();
    const t = window.setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);
  const lang = langOf(s.settings.language);
  const run = async (label: string, fn: () => Promise<unknown>) => {
    setMsg(label + "…");
    try {
      await fn();
      setMsg(label + " ✓");
    } catch (e) {
      setMsg(label + " ✗ " + String(e));
    }
  };
  const tok = s.provisioning.deviceToken || "";
  return (
    <div className="screen admin">
      <header className="bar bar-top">
        <Button icon="back" label="Retour" onPress={() => go("home")} />
        <h1 className="screen-title">Admin</h1>
        <span className="admin-msg">{msg}</span>
      </header>
      <div className="admin-cols">
        <section className="admin-sec">
          <h2>Appareil</h2>
          <Row k="Hub" v={s.provisioning.hubUrl || "—"} />
          <Row k="Token" v={tok ? tok.slice(0, 4) + "…" + tok.slice(-3) : "—"} />
          <Row k="Bundle (Capgo)" v={`${s.bundleVersion}${s.pendingUpdate ? " → " + s.pendingUpdate : ""}`} />
          <Row k="APK" v={info ? `${info.versionName} (${info.versionCode})` : "—"} />
          <Row k="Native" v={`${s.nativeVersion} (requis ${s.minNativeVersion})`} />
          <Row k="WebView" v={info ? `${info.webViewPackage} ${info.webViewVersion}` : navigator.userAgent.slice(0, 60)} />
          <Row k="Android" v={info ? `${info.android} (API ${info.sdkInt}) ${info.manufacturer} ${info.model}` : "—"} />
          <Row k="RAM libre" v={info ? `${info.freeRamMb} / ${info.totalRamMb} Mo` : "—"} />
          <Row k="Stockage libre" v={info ? `${info.freeStorageMb} Mo` : "—"} />
          <Row k="Batterie" v={info && info.battery >= 0 ? `${info.battery}%${info.charging ? " (charge)" : ""}` : "—"} />
          <Row k="Launcher par défaut" v={info ? (info.isDefaultHome ? "oui" : "NON") : "—"} />
          <Row k="WRITE_SETTINGS / installs" v={info ? `${info.canWriteSettings ? "oui" : "non"} / ${info.canInstallPackages ? "oui" : "non"}` : "—"} />
          <Row k="Hub joignable" v={s.online ? `oui (${s.lastStateAt ? new Date(s.lastStateAt).toLocaleTimeString() : "—"})` : "NON"} />
          <Row k="Bridge / Telegram" v={`${s.bridge} / ${s.telegram}`} />
          <Row k="Contacts / Photos / Rappels" v={`${s.contacts.length} / ${s.feed.length} / ${s.reminders.length}`} />
        </section>
        <section className="admin-sec">
          <h2>Voix</h2>
          <Row k="État" v={s.voice ? `${s.voice.state} · wake ${s.voice.wake} · stt ${s.voice.stt} · tts ${s.voice.tts}` : "—"} />
          <Row k="Mot d'éveil" v={`${s.settings.wakeWord} (${s.voice?.wakeMode || "?"})`} />
          {s.voice?.lastError && <Row k="Erreur" v={s.voice.lastError} />}
          {(s.voice?.models || []).map((m) => (
            <Row key={m.id} k={m.id} v={`${m.state}${m.state === "downloading" ? " " + Math.round(m.progress * 100) + "%" : ""} · ${m.sizeMb} Mo${m.error ? " · " + m.error : ""}`} />
          ))}
          <h2>Journal</h2>
          <pre className="admin-log">
            {recentLogs()
              .slice(-8)
              .map((l) => `${new Date(l.at).toLocaleTimeString()} ${l.level} ${l.message.slice(0, 140)}`)
              .join("\n") || "—"}
          </pre>
        </section>
      </div>
      <nav className="admin-actions">
        <Button label="Wi-Fi" icon="wifiOff" onPress={() => void openSystemSettings("wifi")} />
        <Button label="Réglages" icon="refresh" onPress={() => void openSystemSettings("all")} />
        <Button label="Code famille" icon="phone" onPress={() => { go("home"); showFamilyInvite(); }} />
        <Button label="Test réveil" icon="mic" onPress={() => void run("Écoute", async () => { go("home"); await startListening(); })} />
        <Button label="Test sonnerie" icon="bell" onPress={() => void run("Sonnerie", async () => { startRingtone(); await new Promise((r) => setTimeout(r, 4000)); stopRingtone(); })} />
        <Button label="Test voix" icon="speaker" onPress={() => void run("Voix", () => PortalNative.speak({ text: lang === "en" ? "Hello, this is a test of my voice." : "Bonjour, ceci est un essai de ma voix.", language: lang }))} />
        <Button label="Modèles" icon="refresh" onPress={() => void run("Téléchargement", () => PortalNative.downloadModels({}))} />
        <Button label="Redém. voix" icon="refresh" onPress={() => void run("Voix", async () => { await PortalNative.restartVoice(); await syncVoice(true); })} />
        <Button label="Synchro" icon="refresh" onPress={() => void run("Synchro", async () => { await refreshState(); await refreshFeed(); bridge.kick(); await heartbeat(); })} />
        <Button label="Installation" icon="home" onPress={() => go("setup")} />
        <Button label="Recharger" tone="accent" icon="refresh" onPress={() => void reloadApp()} />
        <Button label="Redém. app" tone="red" icon="refresh" onPress={() => void run("Redémarrage", () => PortalNative.restartApp())} />
      </nav>
      <span hidden>{getState().now}</span>
    </div>
  );
}
