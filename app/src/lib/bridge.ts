// Persistent WebSocket to the Telegram bridge: wss://<bridge>/portal?token=DEVICE_TOKEN
// Reconnects with exponential backoff + jitter, pings every 20 s, treats a missing pong as dead.
import type { BridgeIn, BridgeOut } from "../types";
import { logger } from "./logger";
import { setState } from "./store";

export interface SocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: any) => void) | null;
  onclose: ((ev: any) => void) | null;
  onerror: ((ev: any) => void) | null;
  onmessage: ((ev: { data: any }) => void) | null;
}

type Factory = (url: string) => SocketLike;
type Listener = (m: BridgeIn) => void;

class BridgeClient {
  private ws: SocketLike | null = null;
  private url: string | null = null;
  private token: string | null = null;
  private attempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private lastPong = 0;
  private listeners = new Set<Listener>();
  private openListeners = new Set<() => void>();
  factory: Factory = (u) => new WebSocket(u) as unknown as SocketLike;

  configure(url: string | null, token: string | null) {
    if (url === this.url && token === this.token) return;
    this.url = url;
    this.token = token;
    this.attempt = 0;
    this.teardown();
    if (url && token) this.connect();
    else setState({ bridge: "off" });
  }

  get isOpen() {
    return !!this.ws && this.ws.readyState === 1;
  }

  on(l: Listener) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  onOpen(l: () => void) {
    this.openListeners.add(l);
    return () => this.openListeners.delete(l);
  }

  send(m: BridgeOut): boolean {
    if (!this.isOpen) {
      logger.warn("bridge send while closed", m.type);
      return false;
    }
    this.ws!.send(JSON.stringify(m));
    return true;
  }

  /** Force a reconnect now (e.g. network came back). */
  kick() {
    if (this.isOpen || !this.url) return;
    this.attempt = 0;
    this.teardown();
    this.connect();
  }

  private connect() {
    if (!this.url || !this.token) return;
    const sep = this.url.includes("?") ? "&" : "?";
    const full = `${this.url}${sep}token=${encodeURIComponent(this.token)}`;
    setState({ bridge: "connecting" });
    let ws: SocketLike;
    try {
      ws = this.factory(full);
    } catch (e) {
      logger.warn("bridge connect failed", e);
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.lastPong = Date.now();
      setState({ bridge: "open" });
      this.startPing();
      this.openListeners.forEach((l) => l());
    };
    ws.onmessage = (ev) => {
      let m: BridgeIn;
      try {
        m = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data));
      } catch {
        return;
      }
      if (m.type === "pong") {
        this.lastPong = Date.now();
        return;
      }
      if (m.type === "hello") setState({ telegram: m.telegram });
      this.lastPong = Date.now();
      this.listeners.forEach((l) => {
        try {
          l(m);
        } catch (e) {
          logger.error("bridge listener", e);
        }
      });
    };
    ws.onerror = () => {
      /* onclose follows */
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopPing();
      setState({ bridge: "closed", telegram: "unknown" });
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    if (this.reconnectTimer != null || !this.url) return;
    const delay = Math.min(30000, 1000 * Math.pow(2, this.attempt)) * (0.75 + Math.random() * 0.5);
    this.attempt = Math.min(this.attempt + 1, 6);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (!this.isOpen) return;
      if (Date.now() - this.lastPong > 50000) {
        logger.warn("bridge: no pong, reconnecting");
        this.teardown();
        this.scheduleReconnect();
        return;
      }
      this.send({ type: "ping" });
    }, 20000);
  }

  private stopPing() {
    if (this.pingTimer != null) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private teardown() {
    this.stopPing();
    if (this.reconnectTimer != null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = ws.onmessage = ws.onerror = ws.onopen = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
  }
}

export const bridge = new BridgeClient();
