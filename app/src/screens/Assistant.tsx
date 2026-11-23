import { CardView } from "./Card";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { closeAssistant, startListening } from "../lib/assistant";
import { liveActive, liveHush } from "../lib/live";
import { PortalNative, safeNative } from "../lib/native";
import { useT } from "../lib/i18n";
import type { AssistantInfo } from "../lib/store";

function Orb({ phase }: { phase: AssistantInfo["phase"] }) {
  return (
    <div className={`orb orb-${phase}`} aria-hidden="true">
      <span className="orb-ring r1" />
      <span className="orb-ring r2" />
      <span className="orb-ring r3" />
      <span className="orb-core">
        {phase === "thinking" ? (
          <span className="orb-dots">
            <i />
            <i />
            <i />
          </span>
        ) : phase === "speaking" ? (
          <span className="orb-bars">
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
        ) : (
          <Icon name="mic" />
        )}
      </span>
    </div>
  );
}

export function Assistant({ a }: { a: AssistantInfo }) {
  const T = useT();
  const label = a.phase === "listening" ? T.listening : a.phase === "thinking" ? T.thinking : null;
  const heard = a.phase === "listening" ? a.partial : a.transcript;
  return (
    <div
      className={`screen assistant is-${a.phase} ${a.card ? "has-card" : ""}`}
      role="dialog"
      aria-live="polite"
      onClick={() => {
        // A tap anywhere while it talks: silence (the conversation stays open).
        if (a.phase !== "speaking") return;
        if (liveActive()) liveHush();
        else void safeNative(() => PortalNative.stopSpeaking(), undefined);
      }}
    >
      {a.card && (
        <div className="assistant-card">
          <CardView card={a.card} />
        </div>
      )}
      <div className="assistant-top">
        <Orb phase={a.phase} />
        {label && <p className="assistant-label">{label}</p>}
      </div>
      <div className={`assistant-body ${a.reply ? "has-reply" : ""}`}>
        {heard && <p className={`assistant-heard ${a.phase === "listening" ? "is-live" : ""}`}>« {heard} »</p>}
        {a.reply && <p className={`assistant-reply ${a.reply.length > 140 ? "is-long" : ""}`}>{a.reply}</p>}
        {a.error && <p className="assistant-reply is-error">{a.error}</p>}
      </div>
      <nav className="assistant-actions">
        {a.phase === "error" && <Button icon="mic" label={T.tryAgain} onPress={() => void startListening()} />}
        <Button icon="close" tone="accent" label={T.close} onPress={closeAssistant} />
      </nav>
    </div>
  );
}
