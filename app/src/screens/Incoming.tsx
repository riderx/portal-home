import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { answerIncoming, declineIncoming } from "../lib/calls";
import { useT } from "../lib/i18n";
import type { IncomingInfo } from "../lib/store";

/** Full-screen ringing UI. Answer (green, left) and Decline (red, right) are far apart. */
export function Incoming({ inc }: { inc: IncomingInfo }) {
  const T = useT();
  return (
    <div className="screen incoming" role="alertdialog" aria-label={T.isCalling(inc.contact.name)}>
      <div className="incoming-center">
        <div className="incoming-photo">
          <span className="ring-wave" />
          <span className="ring-wave is-late" />
          <Avatar contact={inc.contact} size="var(--avatar-xl)" />
        </div>
        <h1 className="incoming-name">{inc.contact.name}</h1>
        <p className="incoming-sub">{T.isCalling(inc.contact.name)}</p>
      </div>
      <nav className="incoming-actions">
        <Button tone="green" icon="phone" label={T.answer} onPress={() => void answerIncoming()} className="btn-answer" />
        <Button tone="red" icon="phoneDown" label={T.decline} onPress={declineIncoming} className="btn-decline" />
      </nav>
    </div>
  );
}
