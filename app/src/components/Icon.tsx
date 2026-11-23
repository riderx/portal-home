// Inline SVG icons (no icon fonts). 24×24 grid, rounded strokes, drawn thick enough for 1-2 m viewing.
import type { CSSProperties, ReactElement } from "react";

export type IconName =
  | "phone"
  | "phoneDown"
  | "photos"
  | "mic"
  | "micOff"
  | "bell"
  | "camera"
  | "cameraOff"
  | "home"
  | "back"
  | "prev"
  | "next"
  | "check"
  | "close"
  | "people"
  | "wifiOff"
  | "speaker"
  | "sun"
  | "calendar"
  | "arrowUp"
  | "minus"
  | "plus"
  | "refresh"
  | "clear"
  | "clearNight"
  | "partly"
  | "cloudy"
  | "fog"
  | "drizzle"
  | "rain"
  | "showers"
  | "snow"
  | "storm"
  | "note"
  | "gear"
  | "wifi";

const P: Record<IconName, ReactElement> = {
  phone: <path d="M6.6 3.5h2.6l1.6 4.3-2 1.6a12 12 0 0 0 5.8 5.8l1.6-2 4.3 1.6v2.6a2 2 0 0 1-2.2 2A17 17 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z" />,
  phoneDown: <path transform="rotate(135 12 12)" d="M6.6 3.5h2.6l1.6 4.3-2 1.6a12 12 0 0 0 5.8 5.8l1.6-2 4.3 1.6v2.6a2 2 0 0 1-2.2 2A17 17 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z" />,
  photos: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <circle cx="8.5" cy="9.5" r="1.8" />
      <path d="M3.5 17.5l5-5 3.5 3.5 3-3 5.5 5.5" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
    </>
  ),
  micOff: (
    <>
      <path d="M15 10V6a3 3 0 0 0-5.8-1.1M9 9v2a3 3 0 0 0 4.6 2.5" />
      <path d="M18.5 11a6.5 6.5 0 0 1-1.2 3.8M5.5 11a6.5 6.5 0 0 0 10 5.5M12 17.5V21M8.5 21h7M3.5 3.5l17 17" />
    </>
  ),
  bell: (
    <>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" />
      <path d="M10 21h4" />
    </>
  ),
  camera: (
    <>
      <rect x="2.5" y="6.5" width="13" height="11" rx="2.5" />
      <path d="M15.5 10.5l6-3.5v10l-6-3.5z" />
    </>
  ),
  cameraOff: (
    <>
      <path d="M15.5 13v2a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 15V9A2.5 2.5 0 0 1 5 6.5h1.5M10.5 6.5H13a2.5 2.5 0 0 1 2.5 2.5v1.5l6-3.5v10" />
      <path d="M3 3l18 18" />
    </>
  ),
  home: <path d="M3.5 11L12 4l8.5 7M6 9.5V20h4.5v-5.5h3V20H18V9.5" />,
  back: <path d="M10 5l-7 7 7 7M3.5 12H21" />,
  prev: <path d="M15 4.5L7.5 12l7.5 7.5" />,
  next: <path d="M9 4.5l7.5 7.5L9 19.5" />,
  check: <path d="M4 12.5l5 5L20 6.5" />,
  close: <path d="M5.5 5.5l13 13M18.5 5.5l-13 13" />,
  people: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.2A6.5 6.5 0 0 1 21.5 20" />
    </>
  ),
  wifiOff: (
    <>
      <path d="M2 8.5a15 15 0 0 1 4.2-2.6M10 4.6A15 15 0 0 1 22 8.5M5 12a10 10 0 0 1 4-2.3M15.5 10.2A10 10 0 0 1 19 12M8.5 15.5a5 5 0 0 1 7 0" />
      <circle cx="12" cy="19" r="1" />
      <path d="M3 3l18 18" />
    </>
  ),
  speaker: (
    <>
      <path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
    </>
  ),
  refresh: <path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5" />,
  // cog outline (Lucide "settings", ISC licence)
  gear: (
    <>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  arrowUp: <path d="M12 20V4M5 11l7-7 7 7" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  minus: <path d="M5 12h14" />,
  plus: <path d="M12 5v14M5 12h14" />,
  wifi: <path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.3a9.5 9.5 0 0 1 13 0M8.6 15.6a5 5 0 0 1 6.8 0M12 19.2h.01" />,
  clear: (
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
    </>
  ),
  clearNight: <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" />,
  partly: (
    <>
      <path d="M8.5 6.2a4 4 0 0 1 6.4 2.3M4.4 7.8l1.2.7M8.5 2.8v1.4M13.7 4.1l-.9 1M3 12h1.4" />
      <path d="M7 19.5a3.5 3.5 0 0 1-.4-7 5 5 0 0 1 9.7-1.2A4.1 4.1 0 1 1 17 19.5z" />
    </>
  ),
  cloudy: <path d="M6.5 19a4 4 0 0 1-.5-8 6 6 0 0 1 11.6-1.5A4.8 4.8 0 1 1 17.5 19z" />,
  fog: <path d="M4 9.5h16M2.5 13.5h19M4 17.5h16M7 5.5h10" />,
  drizzle: (
    <>
      <path d="M6.5 15a4 4 0 0 1-.5-8 6 6 0 0 1 11.6-1.5A4.8 4.8 0 1 1 17.5 15z" />
      <path d="M8 18.5v1M12 18.5v1M16 18.5v1" />
    </>
  ),
  rain: (
    <>
      <path d="M6.5 14a4 4 0 0 1-.5-8 6 6 0 0 1 11.6-1.5A4.8 4.8 0 1 1 17.5 14z" />
      <path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3" />
    </>
  ),
  showers: (
    <>
      <path d="M6.5 14a4 4 0 0 1-.5-8 6 6 0 0 1 11.6-1.5A4.8 4.8 0 1 1 17.5 14z" />
      <path d="M8 17l-1.5 4M12 17l-1.5 4M16 17l-1.5 4" />
    </>
  ),
  snow: (
    <>
      <path d="M6.5 14a4 4 0 0 1-.5-8 6 6 0 0 1 11.6-1.5A4.8 4.8 0 1 1 17.5 14z" />
      <path d="M8 18h.01M12 20h.01M16 18h.01M10 21.5h.01M14 21.5h.01" strokeWidth="2.6" />
    </>
  ),
  storm: (
    <>
      <path d="M6.5 14a4 4 0 0 1-.5-8 6 6 0 0 1 11.6-1.5A4.8 4.8 0 1 1 17.5 14z" />
      <path d="M12.5 13l-2.5 4h3.5l-2 4.5" />
    </>
  ),
  note: (
    <>
      <path d="M5 3.5h10l4 4v13H5z" />
      <path d="M8.5 11h7M8.5 14.5h7M8.5 18h4" />
    </>
  ),
};

const FILLED: Partial<Record<IconName, boolean>> = { phone: true, phoneDown: true };

export function Icon({ name, size, style, className }: { name: IconName; size?: string | number; style?: CSSProperties; className?: string }) {
  const filled = FILLED[name];
  return (
    <svg
      className={"icon " + (className || "")}
      viewBox="0 0 24 24"
      width={size || "1em"}
      height={size || "1em"}
      aria-hidden="true"
      focusable="false"
      style={style}
      fill={filled ? "currentColor" : "none"}
      stroke={filled ? "none" : "currentColor"}
      strokeWidth={filled ? 0 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {P[name]}
    </svg>
  );
}
