import { useState } from "react";
import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { startCall } from "../lib/calls";
import { useT } from "../lib/i18n";
import { go, useStore } from "../lib/store";
import type { Contact } from "../types";

const PAGE = 6;

export function sortContacts(list: Contact[]): Contact[] {
  return list.slice().sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name));
}

function ContactTile({ c, onPress }: { c: Contact; onPress: () => void }) {
  const [pressed, setPressed] = useState(false);
  return (
    <button
      type="button"
      className={`contact ${pressed ? "is-pressed" : ""}`}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onClick={onPress}
    >
      <Avatar contact={c} size="var(--avatar)" />
      <span className={`contact-name ${c.name.length > 15 ? "is-xlong" : c.name.length > 10 ? "is-long" : ""}`}>{c.name}</span>
      {c.relation && <span className="contact-rel">{c.relation}</span>}
    </button>
  );
}

export function Contacts() {
  const T = useT();
  const contacts = useStore((s) => s.contacts);
  const bridgeState = useStore((s) => s.bridge);
  const [page, setPage] = useState(0);
  const sorted = sortContacts(contacts);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
  const visible = sorted.slice(page * PAGE, page * PAGE + PAGE);
  const needsBridge = visible.some((c) => c.channel === "telegram");
  const n = visible.length;
  return (
    <div className="screen contacts">
      <header className="bar bar-top contacts-bar">
        <Button icon="back" label={T.back} onPress={() => go("home")} />
        <h1 className="screen-title">{T.whoToCall}</h1>
        {sorted.length > 1 && (
          // Group call: everyone in the family gets the link on Telegram and joins the same call.
          <Button
            icon="people"
            tone="accent"
            label={T.callEveryone}
            onPress={() => void startCall({ id: "all", name: T.wholeFamily, channel: "web" }, { video: true })}
          />
        )}
      </header>
      {needsBridge && bridgeState !== "open" && bridgeState !== "off" && (
        <p className="banner" role="status">
          <Icon name="wifiOff" /> {T.callsUnavailable}
        </p>
      )}
      {n === 0 ? (
        <p className="empty-text">{T.noContacts}</p>
      ) : (
        <div className="contacts-body">
          <div className={`contact-grid n${n}`}>
            {visible.map((c) => (
              <ContactTile key={c.id} c={c} onPress={() => void startCall(c, { video: true })} />
            ))}
          </div>
          {pages > 1 && (
            <Button
              icon="next"
              vertical
              className="contacts-more"
              label={T.morePeopleShort}
              sub={`${page + 1} / ${pages}`}
              onPress={() => setPage((p) => (p + 1) % pages)}
            />
          )}
        </div>
      )}
    </div>
  );
}
