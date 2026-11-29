// Tiny global store (no dependency): one mutable snapshot + subscribers, read with useStore(selector).
import { useSyncExternalStore } from "react";
import type { Card, Contact, DeviceState, FeedItem, Provisioning, Reminder, Settings } from "../types";
import type { VoiceStatus } from "./native";

export type Screen = "home" | "photos" | "contacts" | "reminders" | "admin" | "setup" | "system";

export type CallPhase = "idle" | "outgoing" | "ringing" | "connecting" | "active" | "ended";
export type EndReason = "ended" | "declined" | "busy" | "no_answer" | "failed" | "cancelled" | "unavailable";

export interface CallInfo {
  phase: CallPhase;
  callId: string | null;
  contact: Contact;
  direction: "out" | "in";
  video: boolean;
  micMuted: boolean;
  camOff: boolean;
  remoteVideo: boolean;
  startedAt: number | null; // when active
  endReason: EndReason | null;
  endedAt: number | null;
  roomUrl: string | null; // web-channel calls
  hasRemoteStream: boolean;
  lookIn?: boolean; // family opened the camera remotely ("voir la caméra"): answered by itself, banner shown
}

export interface IncomingInfo {
  callId: string;
  contact: Contact;
  video: boolean;
  source: "bridge" | "web";
  roomUrl?: string;
  at: number;
}

export type AssistantPhase = "listening" | "thinking" | "speaking" | "error";
export interface AssistantInfo {
  phase: AssistantPhase;
  partial: string;
  transcript: string;
  reply: string;
  error: string | null;
  since: number;
  /** Visual shown next to the reply (assistant tool show_card). Kept across follow-up turns until a new one. */
  card?: Card | null;
  /** True while listening for a follow-up in an ongoing conversation. */
  followUp?: boolean;
}

export interface Turn {
  role: "user" | "assistant";
  text: string;
}

export interface WeatherInfo {
  temp: number;
  code: number;
  isDay: boolean;
  max: number;
  min: number;
  fetchedAt: number;
}

export interface AppState {
  booted: boolean;
  provisioning: Provisioning;
  settings: Settings;
  contacts: Contact[];
  reminders: Reminder[];
  feed: FeedItem[];
  feedVersion: number;
  minNativeVersion: number;
  apk: DeviceState["apk"];
  invite: DeviceState["invite"];
  agenda: NonNullable<DeviceState["agenda"]>;
  birthdays: NonNullable<DeviceState["birthdays"]>;
  screen: Screen;
  photosSender: string | null;
  dockVisible: boolean;
  online: boolean; // hub reachable
  lastStateAt: number;
  bridge: "off" | "connecting" | "open" | "closed";
  telegram: "connected" | "disconnected" | "unknown";
  call: CallInfo | null;
  incoming: IncomingInfo | null;
  missedCall: { contact: Contact; at: number } | null;
  assistant: AssistantInfo | null;
  history: Turn[];
  reminderAlert: { reminder: Reminder; firedAt: number } | null;
  message: { text: string; at: number } | null;
  subtitle: string | null; // text spoken by a "speak" command
  weather: WeatherInfo | null;
  night: boolean;
  nightWokenUntil: number;
  voice: VoiceStatus | null;
  nativeVersion: number;
  bundleVersion: string;
  pendingUpdate: string | null;
  lastError: string | null;
  now: number;
  /** Hardware: volume keys, camera/mic privacy switch, Quick Controls (swipe up from the bottom). */
  hw: HwState;
}

export interface HwState {
  volume: number | null;
  volumeAt: number;
  camOff: boolean;
  micOff: boolean;
  privacyKnown: boolean;
  /** "Le micro est coupé" with an arrow to the switch, shown when something needs it. */
  hint: null | { what: "mic" | "camera" | "both"; reason: string; at: number };
  quick: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  grandpaName: "Papy",
  language: "fr",
  city: "",
  lat: 0,
  lon: 0,
  timezone: "Europe/Paris",
  wakeWord: "bonjour portail",
  bridgeUrl: null,
  nightStart: "22:00",
  nightEnd: "07:00",
  slideSeconds: 12,
  allowCloudSpeech: true,
  highAccuracyStt: false,
  voice: "local",
  updateChannel: "production",
};

let state: AppState = {
  hw: { volume: null, volumeAt: 0, camOff: false, micOff: false, privacyKnown: false, hint: null, quick: false },
  booted: false,
  provisioning: { hubUrl: null, deviceToken: null },
  settings: DEFAULT_SETTINGS,
  contacts: [],
  reminders: [],
  feed: [],
  feedVersion: 0,
  minNativeVersion: 1,
  apk: null,
  invite: null,
  agenda: [],
  birthdays: [],
  screen: "home",
  photosSender: null,
  dockVisible: false,
  online: true,
  lastStateAt: 0,
  bridge: "off",
  telegram: "unknown",
  call: null,
  incoming: null,
  missedCall: null,
  assistant: null,
  history: [],
  reminderAlert: null,
  message: null,
  subtitle: null,
  weather: null,
  night: false,
  nightWokenUntil: 0,
  voice: null,
  nativeVersion: 0,
  bundleVersion: "builtin",
  pendingUpdate: null,
  lastError: null,
  now: Date.now(),
};

const listeners = new Set<() => void>();

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === "function" ? patch(state) : patch;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useStore<T>(sel: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state));
}

export function patchCall(p: Partial<CallInfo>) {
  setState((s) => (s.call ? { call: { ...s.call, ...p } } : {}));
}

export function go(screen: Screen, extra: Partial<AppState> = {}) {
  setState({ screen, dockVisible: false, ...extra });
}
