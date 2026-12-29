// Batched remote logging to POST /api/device/log + global error capture.
import { setState } from "./store";

type Level = "debug" | "info" | "warn" | "error";
interface Entry {
  level: Level;
  message: string;
  at: number;
}

let queue: Entry[] = [];
let sender: ((entries: Entry[]) => Promise<void>) | null = null;
let timer: number | null = null;
let sentThisMinute = 0;
let minuteStart = Date.now();
const MAX_QUEUE = 300;

function stringify(a: unknown): string {
  if (a instanceof Error) return `${a.name}: ${a.message}${a.stack ? "\n" + a.stack.split("\n").slice(0, 6).join("\n") : ""}`;
  if (typeof a === "string") return a;
  try {
    return JSON.stringify(a);
  } catch {
    return String(a);
  }
}

export function log(level: Level, ...args: unknown[]) {
  const message = args.map(stringify).join(" ").slice(0, 4000);
  const now = Date.now();
  if (now - minuteStart > 60000) {
    minuteStart = now;
    sentThisMinute = 0;
  }
  if (++sentThisMinute > 120) return; // rate limit runaway loops
  queue.push({ level, message, at: now });
  if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
  if (level === "error") setState({ lastError: message.slice(0, 300) });
  if (level === "error" || queue.length >= 25) void flush();
}

export const logger = {
  debug: (...a: unknown[]) => log("debug", ...a),
  info: (...a: unknown[]) => log("info", ...a),
  warn: (...a: unknown[]) => log("warn", ...a),
  error: (...a: unknown[]) => log("error", ...a),
};

export async function flush() {
  if (!sender || !queue.length) return;
  const batch = queue.slice(0, 50);
  try {
    await sender(batch);
    queue = queue.slice(batch.length);
  } catch {
    /* keep for next time */
  }
}

export function recentLogs(): Entry[] {
  return queue.slice(-30);
}

export function installLogger(send: (entries: Entry[]) => Promise<void>) {
  sender = send;
  if (timer == null) timer = window.setInterval(() => void flush(), 30000);
}

let captured = false;
export function captureGlobalErrors() {
  if (captured) return;
  captured = true;
  window.addEventListener("error", (e) => {
    log("error", "window.onerror", e.message, `${e.filename}:${e.lineno}:${e.colno}`, e.error ? stringify(e.error) : "");
  });
  window.addEventListener("unhandledrejection", (e: PromiseRejectionEvent) => {
    log("error", "unhandledrejection", stringify(e.reason));
  });
  const origErr = console.error.bind(console);
  const origWarn = console.warn.bind(console);
  console.error = (...a: unknown[]) => {
    origErr(...a);
    log("error", ...a);
  };
  console.warn = (...a: unknown[]) => {
    origWarn(...a);
    log("warn", ...a);
  };
}
