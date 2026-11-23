// On-screen side of the hardware controls (see lib/hardware.ts): volume bar, camera/mic switch warning with
// an arrow pointing at the physical switch, and Quick Controls (swipe up from the bottom).
import { useEffect, useRef, useState } from "react";
import { closeAssistant, openSystemSettings } from "../lib/assistant";
import { openQuick, showVolume } from "../lib/hardware";
import { PortalNative, safeNative } from "../lib/native";
import { getState, go, setState, useStore } from "../lib/store";
import { Icon } from "./Icon";

/** Where the switch is along the top edge of the frame, in % from the left (settings.privacySwitchX). */
function switchX() {
  const x = Number((getState().settings as { privacySwitchX?: number }).privacySwitchX);
  return Number.isFinite(x) && x > 0 && x < 100 ? x : 85;
}

export function VolumeHud() {
  const v = useStore((s) => s.hw.volume);
  if (v == null) return null;
  return (
    <div className="hw-volume" role="status" aria-live="polite">
      <Icon name="speaker" />
      <div className="hw-bar">
        <span style={{ width: `${v}%` }} />
      </div>
      <b>{v === 0 ? "Muet" : `${v} %`}</b>
    </div>
  );
}

export function PrivacyHint() {
  const hint = useStore((s) => s.hw.hint);
  if (!hint) return null;
  const what = hint.what === "both" ? "La caméra et le micro sont coupés" : hint.what === "mic" ? "Le micro est coupé" : "La caméra est coupée";
  const why =
    hint.reason === "call" ? "Pour l'appel, " : hint.reason === "voice" ? "Pour me parler, " : hint.reason === "switched" ? "" : "Pour l'utiliser, ";
  const x = switchX();
  return (
    <div className="hw-hint" onClick={() => setState((s) => ({ hw: { ...s.hw, hint: null } }))}>
      <div className="hw-arrow" style={{ left: `${x}%` }}>
        <Icon name="arrowUp" />
      </div>
      <div className="hw-hint-card" style={{ left: `clamp(16px, calc(${x}% - 260px), calc(100% - 536px))` }}>
        <p className="hw-hint-title">
          <Icon name={hint.what === "camera" ? "cameraOff" : "micOff"} /> {what}
        </p>
        <p className="hw-hint-sub">
          {why}
          {hint.reason === "switched" ? "Pour les rallumer, " : ""}poussez le bouton en haut du cadre vers la droite.
        </p>
      </div>
    </div>
  );
}

/** Small permanent reminder while the switch has something off. */
export function PrivacyBadge() {
  const { camOff, micOff } = useStore((s) => s.hw);
  const hint = useStore((s) => s.hw.hint);
  if ((!camOff && !micOff) || hint) return null;
  return (
    <div className="hw-badge" style={{ left: `${switchX()}%` }} aria-label="Caméra ou micro coupés">
      {micOff && <Icon name="micOff" />}
      {camOff && <Icon name="cameraOff" />}
    </div>
  );
}

function Stepper({ icon, label, value, onStep }: { icon: "speaker" | "sun"; label: string; value: number; onStep: (d: number) => void }) {
  return (
    <div className="qc-row">
      <span className="qc-label">
        <Icon name={icon} /> {label}
      </span>
      <button type="button" className="qc-step" aria-label={`${label} moins`} onClick={() => onStep(-10)}>
        <Icon name="minus" />
      </button>
      <div className="hw-bar qc-bar">
        <span style={{ width: `${value}%` }} />
      </div>
      <button type="button" className="qc-step" aria-label={`${label} plus`} onClick={() => onStep(10)}>
        <Icon name="plus" />
      </button>
    </div>
  );
}

export function QuickControls() {
  const open = useStore((s) => s.hw.quick);
  const { camOff, micOff, privacyKnown } = useStore((s) => s.hw);
  const [vol, setVol] = useState(70);
  const [bri, setBri] = useState(80);
  const timer = useRef<number | null>(null);
  const arm = () => {
    if (timer.current != null) clearTimeout(timer.current);
    timer.current = window.setTimeout(() => openQuick(false), 20000);
  };
  useEffect(() => {
    if (!open) return;
    arm();
    if (PortalNative.getLevels)
      void safeNative(() => PortalNative.getLevels!(), null).then((l) => {
        if (l) {
          setVol(l.volume);
          setBri(l.brightness);
        }
      });
    return () => {
      if (timer.current != null) clearTimeout(timer.current);
    };
  }, [open]);
  if (!open) return null;
  const close = () => openQuick(false);
  const stepVol = (d: number) => {
    arm();
    const v = Math.max(0, Math.min(100, vol + d));
    setVol(v);
    showVolume(v);
    void safeNative(() => PortalNative.setVolume({ level: v }), { level: v });
  };
  const stepBri = (d: number) => {
    arm();
    const v = Math.max(10, Math.min(100, bri + d));
    setBri(v);
    void safeNative(() => PortalNative.setBrightness({ level: v, persist: true }), { system: false });
  };
  const privacy = !privacyKnown
    ? null
    : camOff || micOff
      ? `${camOff && micOff ? "Caméra et micro coupés" : micOff ? "Micro coupé" : "Caméra coupée"} — bouton en haut du cadre`
      : "Caméra et micro allumés";
  return (
    <div className="qc-shade" onClick={close}>
      <div className="qc" onClick={(e) => e.stopPropagation()} onPointerDown={arm}>
        <div className="qc-grip" />
        <Stepper icon="speaker" label="Volume" value={vol} onStep={stepVol} />
        <Stepper icon="sun" label="Luminosité" value={bri} onStep={stepBri} />
        {privacy && (
          <p className={`qc-privacy ${camOff || micOff ? "is-off" : ""}`}>
            <Icon name={micOff ? "micOff" : camOff ? "cameraOff" : "mic"} /> {privacy}
          </p>
        )}
        <div className="qc-actions">
          <button type="button" onClick={() => { close(); closeAssistant(); go("home"); }}>
            <Icon name="home" /> Accueil
          </button>
          <button type="button" onClick={() => { close(); void openSystemSettings("wifi"); }}>
            <Icon name="wifi" /> Wi-Fi
          </button>
          <button type="button" onClick={() => { close(); go("system"); }}>
            <Icon name="gear" /> Réglages
          </button>
          <button type="button" className="qc-close" onClick={close}>
            <Icon name="close" /> Fermer
          </button>
        </div>
      </div>
    </div>
  );
}

/** A thin handle at the bottom edge: swipe it up (or tap it) for Quick Controls. */
export function QuickHandle() {
  const open = useStore((s) => s.hw.quick);
  const call = useStore((s) => !!(s.call || s.incoming));
  if (open || call) return null;
  return <button type="button" className="qc-handle" aria-label="Commandes rapides" onClick={() => openQuick(true)} />;
}
