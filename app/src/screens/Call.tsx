import { useEffect, useRef, useState } from "react";
import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { callAgain, dismissCall, getLocalStream, getRemoteStream, hangUp, onMediaChange, toggleCamera, toggleMic } from "../lib/calls";
import { useT } from "../lib/i18n";
import type { CallInfo } from "../lib/store";
import { formatDuration } from "../lib/time";

function Video({ stream, mirror, muted, className }: { stream: MediaStream | null; mirror?: boolean; muted?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if ((v as any).srcObject !== stream) (v as any).srcObject = stream;
    if (stream) {
      const p = v.play();
      if (p && typeof p.catch === "function")
        p.catch(() => {
          // Autoplay with sound refused (should not happen on the device, where the WebView
          // allows it): show the picture muted, unmute on the next touch.
          v.muted = true;
          void v.play().catch(() => {});
          const un = () => {
            if (!muted) v.muted = false;
            window.removeEventListener("pointerdown", un);
          };
          window.addEventListener("pointerdown", un);
        });
    }
  }, [stream]);
  return <video ref={ref} className={`${className || ""} ${mirror ? "is-mirror" : ""}`} autoPlay playsInline muted={muted} />;
}

function useStreams() {
  const [, force] = useState(0);
  useEffect(() => onMediaChange(() => force((x) => x + 1)), []);
  return { local: getLocalStream(), remote: getRemoteStream() };
}

function Duration({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="call-duration">{formatDuration((Date.now() - since) / 1000)}</span>;
}

function endText(T: ReturnType<typeof useT>, c: CallInfo) {
  const n = c.contact.name;
  switch (c.endReason) {
    case "no_answer":
      return T.noAnswer(n);
    case "busy":
      return T.busy(n);
    case "declined":
      return T.declined(n);
    case "failed":
      return T.failed;
    case "unavailable":
      return T.unavailable;
    default:
      return T.callEnded;
  }
}

export function CallScreen({ call }: { call: CallInfo }) {
  const T = useT();
  const { local, remote } = useStreams();
  const name = call.contact.name;

  if (call.roomUrl && call.phase === "active") {
    // Legacy "web" channel: the hub's room page does its own WebRTC.
    return (
      <div className="screen call call-web">
        <iframe className="call-iframe" src={call.roomUrl} allow="camera; microphone; autoplay" title={name} />
        {call.lookIn && <div className="look-banner">{T.lookingIn(name)}</div>}
        <nav className="call-controls is-single">
          <Button tone="red" icon="phoneDown" label={call.lookIn ? T.stopLook : T.hangUp} onPress={hangUp} className="btn-hangup" />
        </nav>
      </div>
    );
  }

  if (call.phase === "ended") {
    const problem = call.endReason !== "ended";
    return (
      <div className="screen call call-ended">
        <div className="call-center">
          <Avatar contact={call.contact} size="var(--avatar-lg)" />
          <h1 className="call-title">{endText(T, call)}</h1>
          {!problem && call.startedAt && call.endedAt && <p className="call-sub">{T.duration(Math.round((call.endedAt - call.startedAt) / 60000))}</p>}
        </div>
        <nav className="call-controls">
          <Button tone="neutral" icon="home" label={T.back} onPress={dismissCall} />
          <Button tone="accent" icon="phone" label={T.callAgain} onPress={callAgain} />
        </nav>
      </div>
    );
  }

  const active = call.phase === "active";
  const status = call.phase === "ringing" ? T.ringing : call.phase === "connecting" ? T.connecting : call.direction === "out" ? T.waiting : T.connecting;
  const showRemote = active && call.hasRemoteStream && call.remoteVideo && call.video;

  return (
    <div className={`screen call ${active ? "call-active" : "call-dialing"}`}>
      {/* Remote video stays mounted to keep audio playing even when the picture is off. */}
      <Video stream={remote} className={`call-remote ${showRemote ? "" : "is-hidden"}`} />
      {!showRemote && (
        <div className="call-center">
          <Avatar contact={call.contact} size="var(--avatar-lg)" ring={!active} />
          {active ? (
            <>
              <h1 className="call-title">{name}</h1>
              {!call.remoteVideo && <p className="call-sub">{T.remoteCamOff(name)}</p>}
            </>
          ) : (
            <>
              <h1 className="call-title">{call.direction === "out" ? T.calling(name) : name}</h1>
              <p className="call-sub">{status}</p>
            </>
          )}
        </div>
      )}
      {active && (
        <div className="call-name-tag">
          <span>{name}</span>
          {call.startedAt && <Duration since={call.startedAt} />}
        </div>
      )}
      {call.video && local && (
        <div className={`call-self ${call.camOff ? "is-off" : ""}`}>
          {call.camOff ? (
            <span className="call-self-off">
              <Icon name="cameraOff" />
            </span>
          ) : (
            <Video stream={local} mirror muted className="call-self-video" />
          )}
        </div>
      )}
      <nav className={`call-controls ${active ? "" : "is-single"}`}>
        {active && (
          <Button tone="neutral" icon={call.micMuted ? "micOff" : "mic"} label={call.micMuted ? T.micOff : T.micOn} active={call.micMuted} onPress={toggleMic} />
        )}
        <Button tone="red" icon="phoneDown" label={T.hangUp} onPress={hangUp} className="btn-hangup" />
        {active && call.video && (
          <Button tone="neutral" icon={call.camOff ? "cameraOff" : "camera"} label={call.camOff ? T.camOff : T.camOn} active={call.camOff} onPress={toggleCamera} />
        )}
      </nav>
    </div>
  );
}
