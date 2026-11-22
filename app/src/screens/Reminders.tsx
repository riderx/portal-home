import { useState } from "react";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { useT } from "../lib/i18n";
import { acknowledgeReminder, daysLabel, nextReminderId } from "../lib/reminders";
import { go, useStore } from "../lib/store";
import { minutesOf } from "../lib/time";
import type { Reminder } from "../types";

const PAGE = 4;

export function RemindersList() {
  const T = useT();
  const reminders = useStore((s) => s.reminders);
  const tz = useStore((s) => s.settings.timezone);
  const now = useStore((s) => s.now);
  const [page, setPage] = useState(0);
  const sorted = reminders.slice().sort((a, b) => minutesOf(a.time) - minutesOf(b.time));
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
  const visible = sorted.slice(page * PAGE, page * PAGE + PAGE);
  const nextId = nextReminderId(reminders, now, tz);
  return (
    <div className="screen reminders">
      <header className="bar bar-top">
        <Button icon="back" label={T.back} onPress={() => go("home")} />
        <h1 className="screen-title">{T.yourReminders}</h1>
        {pages > 1 ? <Button icon="next" label={T.next} onPress={() => setPage((p) => (p + 1) % pages)} /> : <span className="bar-spacer" />}
      </header>
      {visible.length === 0 ? (
        <p className="empty-text">{T.noReminders}</p>
      ) : (
        <ul className={`reminder-list n${visible.length}`}>
          {visible.map((r) => (
            <li key={r.id} className={`reminder-card ${r.id === nextId ? "is-next" : ""}`}>
              <span className="reminder-time">{r.time}</span>
              <span className="reminder-main">
                <span className="reminder-text">{r.text}</span>
                <span className="reminder-days">
                  {r.id === nextId && <span className="pill pill-next">{T.nextLabel}</span>}
                  {daysLabel(r.days)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ReminderAlert({ r }: { r: Reminder }) {
  const T = useT();
  return (
    <div className="screen reminder-alert" role="alertdialog">
      <div className="reminder-alert-card">
        <p className="reminder-alert-kicker">
          <Icon name="bell" /> {T.reminder} · {r.time}
        </p>
        <p className="reminder-alert-text">{r.text}</p>
      </div>
      <Button tone="accent" icon="check" label={T.ok} onPress={acknowledgeReminder} className="btn-ok" />
    </div>
  );
}
