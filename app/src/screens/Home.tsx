import { useEffect, useRef } from "react";
import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { openSystemSettings, startListening, startReply } from "../lib/assistant";
import { titleCase, useT, locale } from "../lib/i18n";
import { getState, go, setState, useStore } from "../lib/store";
import { formatDate, hhmm, zonedParts } from "../lib/time";
import { kindOf, weatherLabel } from "../lib/weather";
import { SlideLayers, useSlideshow } from "./Slideshow";

const DOCK_MS = 12000;
const ADMIN_HOLD_MS = 5000;

/** Morning / afternoon / evening / night: the part of the day matters as much as the hour. */
function dayPart(h: number, fr: boolean) {
  if (h >= 5 && h < 12) return fr ? "le matin" : "morning";
  if (h >= 12 && h < 18) return fr ? "l’après-midi" : "afternoon";
  if (h >= 18 && h < 22) return fr ? "le soir" : "evening";
  return fr ? "la nuit" : "night";
}

export function Clock({ onAdmin, compact }: { onAdmin?: () => void; compact?: boolean }) {
  const now = useStore((s) => s.now);
  const tz = useStore((s) => s.settings.timezone);
  useStore((s) => s.settings.language);
  const weather = useStore((s) => s.weather);
  const city = useStore((s) => s.settings.city);
  const fr = useStore((s) => String(s.settings.language || "fr").startsWith("fr"));
  const T = useT();
  const hold = useRef<number | null>(null);
  const p = zonedParts(now, tz);
  const start = () => {
    if (!onAdmin) return;
    cancel();
    hold.current = window.setTimeout(onAdmin, ADMIN_HOLD_MS);
  };
  const cancel = () => {
    if (hold.current != null) clearTimeout(hold.current);
    hold.current = null;
  };
  return (
    <div className={`clock-block ${compact ? "is-compact" : ""}`}>
      <div
        className="clock"
        onPointerDown={start}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onTouchStart={start}
        onTouchEnd={cancel}
        onContextMenu={(e) => e.preventDefault()}
      >
        {hhmm(p)}
      </div>
      <div className="clock-date">
        {formatDate(now, tz, locale())}
        <span className="clock-daypart"> · {dayPart(p.hour, fr)}</span>
      </div>
      {weather && (
        <div className="clock-weather">
          <Icon name={kindOf(weather.code) === "clear" && !weather.isDay ? "clearNight" : kindOf(weather.code)} className="weather-icon" />
          <span className="weather-temp">{Math.round(weather.temp)}°</span>
          <span className="weather-label">
            {city && <span className="weather-city">{city}</span>}
            {city ? " · " : ""}
            {weatherLabel(weather)}
            <span className="weather-minmax"> · {T.minMax(Math.round(weather.min), Math.round(weather.max))}</span>
          </span>
        </div>
      )}
      <AgendaLine />
    </div>
  );
}

/** Next appointment (today or tomorrow) and today's birthdays, from the Google account. */
function AgendaLine() {
  const agenda = useStore((s) => s.agenda);
  const birthdays = useStore((s) => s.birthdays);
  const now = useStore((s) => s.now);
  const tz = useStore((s) => s.settings.timezone);
  const fr = locale().startsWith("fr");
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: tz });
  const today = day(new Date(now));
  const tomorrow = day(new Date(now + 86_400_000));
  const next = agenda.find((e) => {
    const d = e.allDay ? e.start : day(new Date(e.start));
    if (d !== today && d !== tomorrow) return false;
    return e.allDay ? true : new Date(e.end || e.start).getTime() > now;
  });
  const bday = birthdays.filter((b) => b.inDays === 0);
  if (!next && !bday.length) return null;
  let when = "";
  if (next) {
    const d = next.allDay ? next.start : day(new Date(next.start));
    const isToday = d === today;
    const time = next.allDay ? "" : new Date(next.start).toLocaleTimeString(locale(), { timeZone: tz, hour: "2-digit", minute: "2-digit" });
    when = isToday ? (time || (fr ? "Aujourd’hui" : "Today")) : `${fr ? "Demain" : "Tomorrow"}${time ? ` ${time}` : ""}`;
  }
  return (
    <div className="clock-agenda">
      {next && (
        <span>
          <Icon name="calendar" className="agenda-icon" /> {when} · {next.title}
        </span>
      )}
      {bday.map((b) => (
        <span key={b.name}>
          🎂 {fr ? `Anniversaire de ${b.name}` : `${b.name}’s birthday`}
          {b.age ? ` (${b.age} ${fr ? "ans" : ""})` : ""}
        </span>
      ))}
    </div>
  );
}

export function Home() {
  const T = useT();
  const feed = useStore((s) => s.feed);
  const dock = useStore((s) => s.dockVisible);
  const online = useStore((s) => s.online);
  const wakeWord = useStore((s) => s.settings.wakeWord);
  const name = useStore((s) => s.settings.grandpaName);
  const voiceWake = useStore((s) => (s.voice ? s.voice.wake : "missing"));
  const isNativeVoice = useStore((s) => s.nativeVersion > 0);
  const overlay = useStore((s) => !!(s.call || s.incoming || s.assistant || s.reminderAlert));
  const show = useSlideshow(feed, { paused: overlay });
  const dockTimer = useRef<number | null>(null);

  const armDock = () => {
    if (dockTimer.current != null) clearTimeout(dockTimer.current);
    dockTimer.current = window.setTimeout(() => setState({ dockVisible: false }), DOCK_MS);
  };
  useEffect(() => {
    if (dock) armDock();
    return () => {
      if (dockTimer.current != null) clearTimeout(dockTimer.current);
    };
  }, [dock]);

  // A tap on the photo shows the buttons; another tap on the photo hides them again
  // (taps on the buttons themselves never reach here). They also hide by themselves after 12 s.
  const onSurface = () => {
    if (getState().dockVisible) {
      setState({ dockVisible: false });
      return;
    }
    setState({ dockVisible: true });
    armDock();
  };

  const cur = show.current;
  const caption = cur && cur.item.kind === "photo" ? cur.item.caption : null;
  const sender = cur ? cur.item.sender : null;
  const canWake = voiceWake === "ready" || !isNativeVoice;
  const contacts = useStore((s) => s.contacts);
  const senderContact = sender ? contacts.find((c) => c.name.toLowerCase() === sender.toLowerCase()) || null : null;
  // Family messages/photos (Telegram or family page) from a known contact can be answered by voice — until read or
  // answered: afterwards the photo stays in the frame, without the "Répondre" button.
  const canReply = !!(cur && senderContact && !cur.item.read && (cur.item.source === "telegram" || cur.item.source === "upload"));

  return (
    <div className="screen home" onClick={onSurface}>
      <SlideLayers layers={show.layers} front={show.front} slideSeconds={show.slideSeconds} />
      {show.empty && (
        <div className="home-empty">
          <p className="home-empty-title">{T.welcome(name)}</p>
          <p className="home-empty-sub">{T.noPhotos}</p>
        </div>
      )}
      <div className="shade-top" />
      <div className={`shade-bottom ${dock ? "is-dock" : ""}`} />
      <Clock onAdmin={() => go("admin")} />
      {!online && (
        <div
          className="status-chip is-tappable"
          role="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            void openSystemSettings("wifi"); // no internet → no voice: Wi-Fi must be one tap away
          }}
        >
          <Icon name="wifiOff" /> {T.offline}
        </div>
      )}

      {cur && !dock && (
        <div className="caption-block">
          {cur.memoryYears > 0 && <div className="pill pill-memory">{T.yearsAgo(cur.memoryYears)}</div>}
          {cur.isNew && !cur.item.read && cur.memoryYears === 0 && <div className="pill pill-new">{cur.item.kind === "note" ? T.newNote : T.newPhoto}</div>}
          {caption && <p className="caption">{caption}</p>}
          {canReply && (
            <button
              type="button"
              className="reply-btn"
              onClick={(e) => {
                e.stopPropagation();
                startReply(sender!, cur.item.text || cur.item.caption || "");
              }}
            >
              <Icon name="mic" /> Répondre à {sender}
            </button>
          )}
          {sender && cur.item.kind === "photo" && (
            <p className="caption-from">
              {senderContact && <Avatar contact={senderContact} size="calc(var(--avatar) * 0.55)" />}
              {cur.item.source === "google_photos" ? sender : T.from(sender)}
            </p>
          )}
        </div>
      )}

      {dock && (
        <div className="dock-wrap" onPointerDown={(e) => { e.stopPropagation(); armDock(); }} onClick={(e) => e.stopPropagation()}>
          <div className="dock-top">
            <p className="dock-hint">
              <Icon name="mic" /> {canWake ? T.hint(titleCase(wakeWord || "bonjour portail")) : T.hintNoVoice}
            </p>
            <button type="button" className="dock-gear" aria-label="Réglages" onClick={() => go("system")}>
              <Icon name="gear" /> Réglages
            </button>
          </div>
          <nav className="dock">
            <Button vertical tone="accent" icon="phone" label={T.call} onPress={() => go("contacts")} />
            <Button vertical tone="neutral" icon="photos" label={T.photos} onPress={() => go("photos", { photosSender: null })} />
            <Button vertical tone="neutral" icon="mic" label={T.talk} onPress={() => { setState({ dockVisible: false }); void startListening(); }} />
            <Button vertical tone="neutral" icon="bell" label={T.reminders} onPress={() => go("reminders")} />
          </nav>
        </div>
      )}
    </div>
  );
}
