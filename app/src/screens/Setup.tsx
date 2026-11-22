// First-run form when provisioning extras were not passed with `adb shell am start … --es hubUrl … --es deviceToken …`.
import { useState } from "react";
import { Button } from "../components/Button";
import { useT } from "../lib/i18n";
import { PortalNative, safeNative } from "../lib/native";
import { getState, go, setState } from "../lib/store";
import { refreshFeed, refreshState } from "../lib/sync";

export function Setup() {
  const T = useT();
  const p = getState().provisioning;
  const [hubUrl, setHub] = useState(p.hubUrl || "https://");
  const [token, setToken] = useState(p.deviceToken || "");
  const [err, setErr] = useState("");
  const save = async () => {
    const u = hubUrl.trim().replace(/\/+$/, "");
    if (!/^https?:\/\/[^\s]+\.[^\s]+/.test(u) || token.trim().length < 4) {
      setErr(T.setupInvalid);
      return;
    }
    const prov = { hubUrl: u, deviceToken: token.trim() };
    await safeNative(() => PortalNative.setProvisioning(prov), undefined);
    setState({ provisioning: prov });
    go("home");
    await refreshState();
    await refreshFeed();
  };
  return (
    <div className="screen setup">
      <h1 className="screen-title">{T.setupTitle}</h1>
      <p className="setup-help">{T.setupHelp}</p>
      <label className="field">
        <span>{T.hubUrl}</span>
        <input value={hubUrl} onChange={(e) => setHub(e.target.value)} inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
      </label>
      <label className="field">
        <span>{T.deviceToken}</span>
        <input value={token} onChange={(e) => setToken(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
      </label>
      {err && <p className="setup-err">{err}</p>}
      <nav className="bar">
        {p.hubUrl && p.deviceToken && <Button icon="back" label={T.back} onPress={() => go("home")} />}
        <Button tone="accent" icon="check" label={T.save} onPress={() => void save()} />
      </nav>
    </div>
  );
}
