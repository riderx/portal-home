import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { startCall } from "../lib/calls";
import { useT } from "../lib/i18n";
import { wakeFromNight } from "../lib/night";
import { setState, useStore } from "../lib/store";
import { hhmm, zonedParts } from "../lib/time";

export function Night() {
  const now = useStore((s) => s.now);
  const tz = useStore((s) => s.settings.timezone);
  return (
    <div className="screen night" onClick={() => wakeFromNight()} onPointerDown={() => wakeFromNight()}>
      <div className="night-clock">{hhmm(zonedParts(now, tz))}</div>
    </div>
  );
}

export function MessageCard({ text }: { text: string }) {
  const T = useT();
  return (
    <div className="screen modal" role="alertdialog">
      <div className="paper-card">
        <p className="paper-kicker">
          <Icon name="note" /> {T.message}
        </p>
        <p className="paper-text">{text}</p>
      </div>
      <Button tone="accent" icon="check" label={T.ok} onPress={() => setState({ message: null })} className="btn-ok" />
    </div>
  );
}

export function MissedCall() {
  const T = useT();
  const m = useStore((s) => s.missedCall);
  const tz = useStore((s) => s.settings.timezone);
  if (!m) return null;
  return (
    <div className="screen modal" role="alertdialog">
      <div className="missed-card">
        <Avatar contact={m.contact} size="var(--avatar)" />
        <p className="missed-text">{T.missedCall(m.contact.name)}</p>
        <p className="missed-time">{hhmm(zonedParts(m.at, tz))}</p>
      </div>
      <nav className="modal-actions">
        <Button icon="check" label={T.ok} onPress={() => setState({ missedCall: null })} />
        <Button
          tone="accent"
          icon="phone"
          label={T.callAgain}
          onPress={() => {
            setState({ missedCall: null });
            void startCall(m.contact, { video: true });
          }}
        />
      </nav>
    </div>
  );
}

export function Subtitle() {
  const s = useStore((x) => x.subtitle);
  if (!s) return null;
  return <div className="subtitle">{s}</div>;
}
