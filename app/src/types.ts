// Types mirroring docs/CONTRACT.md (v2). Keep in sync with the hub and the bridge.

export type Lang = "fr" | "en";

export interface Settings {
  grandpaName: string;
  language: Lang | string;
  city: string;
  lat: number;
  lon: number;
  timezone: string;
  wakeWord: string;
  bridgeUrl: string | null;
  nightStart: string; // "HH:MM"
  nightEnd: string; // "HH:MM"
  slideSeconds: number;
  allowCloudSpeech: boolean;
  highAccuracyStt: boolean;
  voice: "local" | "cloud";
  updateChannel: string;
  // Optional extensions (see app/CONTRACT_QUESTIONS.md). All have safe defaults.
  adminPin?: string;
  iceServers?: RTCIceServer[];
  wakeAliases?: string[];
  voiceModels?: Partial<Record<"kws" | "asr" | "asrOffline" | "tts", string>>;
  volume?: number;
  maxBrightness?: number;
  nightBrightness?: number;
  /** Dim clock between nightStart and nightEnd. Off unless explicitly true. */
  nightMode?: boolean;
  googleAlbumUrls?: string[] | string; // Google Photos shared-album links (else DEFAULT_ALBUMS in lib/albums.ts)
}

export interface Contact {
  id: string;
  name: string;
  relation?: string | null;
  photoUrl?: string | null;
  channel: "telegram" | "web";
  favorite?: boolean;
}

export interface Reminder {
  id: string;
  time: string; // "HH:MM"
  days: string; // "daily" | "mon,tue,..."
  text: string;
}

export interface HubEvent {
  id: string;
  type: "command" | "incoming_call" | string;
  command?: "reload" | "restart_voice" | "restart_app" | "install_apk" | "show_message" | "speak" | "set_volume" | string;
  text?: string;
  level?: number;
  screen?: string;
  createdAt: number;
  // legacy web-room incoming call
  callId?: string;
  from?: string;
  roomUrl?: string;
}

export interface DeviceState {
  serverTime: number;
  settings: Settings;
  contacts: Contact[];
  reminders: Reminder[];
  events: HubEvent[];
  feedVersion: number;
  minNativeVersion: number;
  apk: { versionCode: number; url: string } | null;
  /** Join-the-family link for the QR code (t.me/<bot>?start=<code>). */
  invite?: { bot: string; code: string; url: string } | null;
  /** Google Calendar (connected from the dashboard): the coming week. */
  agenda?: AgendaEvent[];
  /** Google contacts' birthdays in the coming week. */
  birthdays?: { name: string; inDays: number; age: number | null }[];
}

export interface AgendaEvent {
  title: string;
  start: string; // ISO date-time, or YYYY-MM-DD when allDay
  end: string;
  allDay: boolean;
  location: string | null;
  calendar: string;
}

export interface FeedItem {
  id: string;
  kind: "photo" | "note";
  url?: string | null;
  caption?: string | null;
  text?: string | null;
  sender?: string | null;
  source?: "telegram" | "upload" | "google_photos" | string;
  createdAt: number;
  takenAt?: number | null;
  /** Family messages: read by voice ("lis-moi mes messages") → no "new" badge, no announcement. */
  read?: boolean;
  /** Pixel size when known up front (Google Photos albums): lets the slideshow plan collages. */
  width?: number;
  height?: number;
  /** Video items: `url` is the poster image, `videoUrl` the stream (played muted). */
  videoUrl?: string | null;
  durationMs?: number;
}

export type AssistantAction =
  | { type: "start_call"; contactId: string; contactName?: string; channel?: "telegram" | "web"; video?: boolean; callId?: string; roomUrl?: string }
  | { type: "show_photos"; sender?: string }
  | { type: "set_volume"; level: number }
  | { type: "set_brightness"; level: number }
  | { type: "show_home" }
  | { type: "end_call" }
  | { type: "answer_call" }
  | { type: "reminders_changed" }
  | { type: "show_card"; card: Card }
  | { type: "settings_changed" }
  | { type: "open_settings"; what: "wifi" | "all" | "bluetooth" | "sound" | "display" };

/** Visual card from the assistant's show_card tool (backend/src/assistant.ts). */
export interface Card {
  kind: "weather_week" | "weather_today" | "list" | "chart" | "big_number" | "text" | "invite";
  title: string;
  subtitle: string | null;
  items: { label: string; value: string | null; detail: string | null }[] | null;
  points: { label: string; value: number }[] | null;
  unit: string | null;
  value: string | null;
  /** Photo of the subject (person, place, dish…), from Wikipedia. */
  imageUrl?: string | null;
}

export interface AssistantResponse {
  transcript: string;
  reply: string;
  audioUrl: string | null;
  expectsFollowUp: boolean;
  actions: AssistantAction[];
}

// Bridge WebSocket protocol
export type BridgeIn =
  | { type: "hello"; bridgeVersion: string; telegram: "connected" | "disconnected"; iceServers?: RTCIceServer[] }
  | { type: "incoming_call"; callId: string; contactId: string; name: string; video: boolean }
  | { type: "call_state"; callId: string; state: CallWireState; reason?: string }
  | { type: "rtc_answer"; callId: string; sdp: string }
  | { type: "rtc_ice"; callId: string; candidate: RTCIceCandidateInit }
  | { type: "remote_video"; callId: string; enabled: boolean }
  | { type: "contacts_changed" }
  | { type: "new_message" }
  | { type: "pong" };

export type BridgeOut =
  | { type: "start_call"; contactId: string; video: boolean }
  | { type: "answer"; callId: string }
  | { type: "decline"; callId: string }
  | { type: "hangup"; callId: string }
  | { type: "rtc_offer"; callId: string; sdp: string }
  | { type: "rtc_ice"; callId: string; candidate: RTCIceCandidateInit }
  | { type: "set_video"; callId: string; enabled: boolean }
  | { type: "ping" };

export type CallWireState = "ringing" | "connecting" | "active" | "ended" | "declined" | "busy" | "no_answer" | "failed";

export interface Provisioning {
  hubUrl: string | null;
  deviceToken: string | null;
}
