import { SystemMenu } from "./screens/System";
import { PrivacyBadge, PrivacyHint, QuickControls, QuickHandle, VolumeHud } from "./components/Hardware";
import { Component, type ReactNode } from "react";
import { logger } from "./lib/logger";
import { useStore } from "./lib/store";
import { Admin } from "./screens/Admin";
import { Assistant } from "./screens/Assistant";
import { CallScreen } from "./screens/Call";
import { Contacts } from "./screens/Contacts";
import { Home } from "./screens/Home";
import { Incoming } from "./screens/Incoming";
import { MessageCard, MissedCall, Night, Subtitle } from "./screens/Misc";
import { Photos } from "./screens/Photos";
import { ReminderAlert, RemindersList } from "./screens/Reminders";
import { Setup } from "./screens/Setup";

/** Overlay priority: incoming call > call > reminder > assistant > message > missed call. */
function Overlay() {
  const incoming = useStore((s) => s.incoming);
  const call = useStore((s) => s.call);
  const reminder = useStore((s) => s.reminderAlert);
  const assistant = useStore((s) => s.assistant);
  const message = useStore((s) => s.message);
  const missed = useStore((s) => s.missedCall);
  if (incoming) return <Incoming inc={incoming} />;
  if (call) return <CallScreen call={call} />;
  if (reminder) return <ReminderAlert r={reminder.reminder} />;
  if (assistant) return <Assistant a={assistant} />;
  if (message) return <MessageCard text={message.text} />;
  if (missed) return <MissedCall />;
  return null;
}

function Main() {
  const screen = useStore((s) => s.screen);
  switch (screen) {
    case "photos":
      return <Photos />;
    case "contacts":
      return <Contacts />;
    case "reminders":
      return <RemindersList />;
    case "admin":
      return <Admin />;
    case "setup":
      return <Setup />;
    case "system":
      return <SystemMenu />;
    default:
      return <Home />;
  }
}

export function App() {
  const night = useStore((s) => s.night);
  const hasOverlay = useStore((s) => !!(s.incoming || s.call || s.reminderAlert || s.assistant || s.message || s.missedCall));
  return (
    <ErrorBoundary>
      <div className="app">
        {night ? <Night /> : <Main />}
        {hasOverlay && <div className="overlay">{<Overlay />}</div>}
        <Subtitle />
        <QuickHandle />
        <QuickControls />
        <PrivacyBadge />
        <PrivacyHint />
        <VolumeHud />
      </div>
    </ErrorBoundary>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { err: String(e) };
  }
  componentDidCatch(e: unknown) {
    logger.error("render crash", e);
    // Self-heal: try again after a short pause instead of leaving a broken screen.
    window.setTimeout(() => this.setState({ err: null }), 8000);
  }
  render() {
    if (this.state.err)
      return (
        <div className="screen crash">
          <p className="crash-title">Un instant…</p>
          <p className="crash-sub">L’écran redémarre tout seul.</p>
        </div>
      );
    return this.props.children;
  }
}
