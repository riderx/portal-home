// Hub client (docs/CONTRACT.md §1 "Device"). Mock mode replaces `hub` with an in-memory fake.
import type { AssistantResponse, DeviceState, FeedItem, HubEvent } from "../types";
import type { LiveSession } from "./live";
import { getState } from "./store";

export interface HubApi {
  getState(): Promise<DeviceState>;
  getEvents(): Promise<{ events: HubEvent[] }>;
  getFeed(limit?: number): Promise<{ items: FeedItem[] }>;
  assistant(form: FormData): Promise<AssistantResponse>;
  /** Hybrid live voice: one-use Gemini token + session setup (404 when the home has no Gemini key). */
  live(context: unknown): Promise<LiveSession>;
  /** Open-Meteo forecast through the hub (for networks where the Portal has no IPv4 internet). */
  weather(query: string): Promise<any>;
  heartbeat(body: unknown): Promise<void>;
  uploadScreenshot(jpegBase64: string): Promise<void>;
  log(entries: unknown[]): Promise<void>;
  ack(eventId: string): Promise<void>;
  startWebCall(contactId: string): Promise<{ callId: string; roomUrl: string }>;
  webCallStatus(callId: string, status: string): Promise<void>;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function base(): string {
  const u = getState().provisioning.hubUrl || "";
  return u.replace(/\/+$/, "");
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 15000): Promise<T> {
  const p = getState().provisioning;
  if (!p.hubUrl || !p.deviceToken) throw new HttpError(0, "not provisioned");
  const headers: Record<string, string> = { Authorization: `Bearer ${p.deviceToken}` };
  if (init.body && typeof init.body === "string") headers["Content-Type"] = "application/json";
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const to = ctrl ? window.setTimeout(() => ctrl.abort(), timeoutMs) : 0;
  try {
    const res = await fetch(base() + path, { ...init, headers: { ...headers, ...(init.headers as any) }, signal: ctrl?.signal });
    if (!res.ok) throw new HttpError(res.status, `${init.method || "GET"} ${path} → ${res.status}`);
    const ct = res.headers.get("content-type") || "";
    return (ct.includes("json") ? await res.json() : ((await res.text()) as unknown)) as T;
  } finally {
    if (to) clearTimeout(to);
  }
}

export const httpHub: HubApi = {
  getState: () => request<DeviceState>("/api/device/state"),
  getEvents: () => request<{ events: HubEvent[] }>("/api/device/events", {}, 8000),
  getFeed: (limit = 500) => request<{ items: FeedItem[] }>(`/api/device/feed?limit=${limit}`, {}, 30000),
  assistant: (form) => request<AssistantResponse>("/api/device/assistant", { method: "POST", body: form }, 45000),
  live: (context) => request<LiveSession>("/api/device/live", { method: "POST", body: JSON.stringify(context ?? {}) }, 10000),
  weather: (query) => request<any>(`/api/device/weather?${query}`, {}, 15000),
  heartbeat: (body) => request<void>("/api/device/heartbeat", { method: "POST", body: JSON.stringify(body) }),
  uploadScreenshot: (jpeg) => request<void>("/api/device/screenshot", { method: "POST", body: JSON.stringify({ jpeg }) }),
  log: (entries) => request<void>("/api/device/log", { method: "POST", body: JSON.stringify(entries) }),
  ack: (id) => request<void>(`/api/device/events/${encodeURIComponent(id)}/ack`, { method: "POST", body: "{}" }),
  startWebCall: (contactId) => request("/api/device/call", { method: "POST", body: JSON.stringify({ contactId }) }),
  webCallStatus: (id, status) => request<void>(`/api/device/call/${encodeURIComponent(id)}/status`, { method: "POST", body: JSON.stringify({ status }) }),
};

export let hub: HubApi = httpHub;
export function setHub(h: HubApi) {
  hub = h;
}

/** Resolve a hub-relative URL (photo/apk/audio URLs may be relative). */
export function hubUrl(u: string | null | undefined): string {
  if (!u) return "";
  if (/^(https?:|data:|blob:)/.test(u)) return u;
  return base() + (u.startsWith("/") ? u : "/" + u);
}
