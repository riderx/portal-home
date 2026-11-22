// Round contact photo with a warm initials fallback (also used when the photo fails to load).
import { useState } from "react";
import { hubUrl } from "../lib/api";
import type { Contact } from "../types";

const HUES = [22, 35, 200, 150, 280, 340, 10, 95];

export function initials(name: string) {
  const parts = (name || "?").trim().split(/\s+/).filter(Boolean);
  const s = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] || "?").slice(0, 1);
  return s.toUpperCase();
}

function hueFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return HUES[h % HUES.length];
}

export function Avatar({ contact, size, ring }: { contact: Contact; size: string; ring?: boolean }) {
  const [failed, setFailed] = useState(false);
  const url = contact.photoUrl ? hubUrl(contact.photoUrl) : "";
  const hue = hueFor(contact.id || contact.name);
  return (
    <div
      className={`avatar ${ring ? "avatar-ring" : ""}`}
      style={{ width: size, height: size, background: `linear-gradient(145deg, hsl(${hue}, 38%, 34%), hsl(${hue}, 42%, 22%))` }}
    >
      {url && !failed ? (
        <img src={url} alt="" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <span className="avatar-initials" style={{ fontSize: `calc(${size} * 0.38)` }}>
          {initials(contact.name)}
        </span>
      )}
    </div>
  );
}
