// Problem reports ("bug reports") & feature requests for whoever maintains the Portal.
// A report bundles what a person (or an agent) needs to understand and fix a problem: what went wrong, versions,
// recent device logs, the last conversation, settings (no secrets) and a screenshot. It is stored in R2
// (reports/<id>.json + .jpg, readable with a signed link) and delivered to:
//   - Telegram: the support people (family members who sent /support to the bot);
//   - a webhook (settings.supportWebhookUrl): POST JSON, header x-portal-signature = hex HMAC-SHA256 of the body
//     with the home's support secret (shown on the dashboard). Meant for a coding agent that fixes the problem.
// Sources: the assistant (report_problem tool), the dashboard, Telegram (/bug, /feature, AI assistant),
// and automatic failure detection (device logs, Worker 500s, call errors, Mini App errors, TURN/assistant errors).
import type { Env } from "./env";
import { patchSettings, settings } from "./env";
import { sendTelegram } from "./telegram";
import { newId, signedUrl } from "./util";

export type ReportSource = "voice" | "auto" | "dashboard" | "telegram" | "test";
export type ReportKind = "bug" | "feature" | "failure" | "test";

export interface ReportOpts {
  reporter?: string | null;
  reporterChatId?: string | null;
  kind?: ReportKind;
  dedupeKey?: string | null;
  extra?: Record<string, unknown> | null;
  webhookOnly?: boolean;
}

export interface ReportIndexItem {
  id: string;
  createdAt: string;
  source: ReportSource;
  kind: ReportKind;
  summary: string;
  reporter: string | null;
  reporterChatId: string | null;
  reportUrl: string;
  screenshotUrl: string | null;
  handledAt?: string | null;
  handledNote?: string | null;
}

const COOLDOWN_MS = 6 * 3600_000;
const NOISE_RE = /\[CapgoUpdater\].*Failed to send stats batch/i;
const CRITICAL_WARN_RE = /live:|web call|call iframe|getUserMedia|camera|mic|voice|permission|render crash|event failed|capgo: update failed|installApk/i;

const enc = new TextEncoder();
async function hmacHex(secret: string, body: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Secret the webhook receiver uses to check x-portal-signature (stable per home). */
export async function supportSecret(env: Env) {
  return (await hmacHex(env.SIGNING_KEY, `support-webhook:${env.HOME_ID ?? "default"}`)).slice(0, 40);
}

async function kv(env: Env, key: string) {
  const r = await env.DB.prepare("SELECT value FROM kv WHERE key=?1").bind(key).first<{ value: string }>();
  return r ? JSON.parse(r.value) : null;
}

const SECRET_KEYS = /pin|token|key|secret|password|passcode/i;

export async function createReport(env: Env, origin: string, src: ReportSource, summary: string, opts?: ReportOpts | string) {
  const o: ReportOpts = typeof opts === "string" ? { reporter: opts } : opts ?? {};
  const id = newId("bug");
  const now = Date.now();
  const kind: ReportKind = o.kind ?? (src === "test" ? "test" : src === "auto" ? "failure" : "bug");
  const dedupeKey = o.dedupeKey ?? id;
  const s = settings(env) as unknown as Record<string, unknown>;
  const [app, agent, updater, logs, convo, alerts] = await Promise.all([
    kv(env, "heartbeat"),
    kv(env, "agentInfo"),
    kv(env, "agentInfo:updater"),
    env.DB.prepare("SELECT at,text FROM device_logs ORDER BY at DESC LIMIT 150").all<{ at: number; text: string }>(),
    env.DB.prepare("SELECT at,role,text FROM conversation ORDER BY at DESC LIMIT 16").all<{ at: number; role: string; text: string }>(),
    env.DB.prepare("SELECT level,text,created_at FROM alerts ORDER BY created_at DESC LIMIT 10").all(),
  ]);
  // Screenshot: keep a copy of the latest one with the report, and ask the Portal for a fresh one.
  let screenshotUrl: string | null = null;
  const shot = await env.PHOTOS.get("screenshots/latest.jpg");
  if (shot) {
    await env.PHOTOS.put(`reports/${id}.jpg`, shot.body, { httpMetadata: { contentType: "image/jpeg" }, customMetadata: shot.customMetadata });
    screenshotUrl = await signedUrl(env, origin, `/r/${id}.jpg`);
  }
  if (src !== "test" && kind !== "feature") {
    await env.DB.prepare("INSERT INTO events(id,type,payload,created_at) VALUES(?1,'command',?2,?3)")
      .bind(newId("ev"), JSON.stringify({ command: "screenshot" }), now)
      .run()
      .catch(() => undefined);
  }
  const report = {
    id,
    createdAt: new Date(now).toISOString(),
    source: src,
    kind,
    dedupeKey,
    summary: summary.slice(0, 1000),
    reporter: o.reporter ?? null,
    reporterChatId: o.reporterChatId ?? null,
    extra: o.extra ?? null,
    home: env.HOME_ID ?? "default",
    hub: origin,
    repo: "https://github.com/riderx/portal-home",
    versions: {
      app: app ? { bundle: app.bundleVersion, apk: app.appVersion, native: app.nativeVersion, webView: app.webView, android: app.android } : null,
      agent: agent ? { versionCode: agent.versionCode, build: agent.build } : null,
      updater: updater ? { versionCode: updater.versionCode, privateDns: updater.privateDns } : null,
    },
    device: app ? { lastSeen: app.at, screen: app.screen, voice: app.voice, lastError: app.lastError, freeRamMb: app.freeRamMb } : null,
    settings: Object.fromEntries(Object.entries(s).filter(([k]) => !SECRET_KEYS.test(k))),
    logs: logs.results.reverse().map((l) => `${new Date(l.at).toISOString()} ${l.text}`),
    conversation: convo.results.reverse().map((c) => `${new Date(c.at).toISOString()} ${c.role}: ${c.text}`),
    alerts: alerts.results,
    screenshotUrl,
  };
  await env.PHOTOS.put(`reports/${id}.json`, JSON.stringify(report, null, 2), { httpMetadata: { contentType: "application/json" } });
  const reportUrl = await signedUrl(env, origin, `/r/${id}.json`);
  const prev = ((await kv(env, "recentReports")) ?? []) as ReportIndexItem[];
  const entry: ReportIndexItem = {
    id,
    createdAt: report.createdAt,
    source: src,
    kind,
    summary: report.summary,
    reporter: report.reporter,
    reporterChatId: report.reporterChatId,
    reportUrl,
    screenshotUrl,
  };
  const next = [entry, ...prev.filter((x) => x.id !== id)].slice(0, 50);
  await env.DB.prepare("INSERT INTO kv(key,value) VALUES('recentReports',?1) ON CONFLICT(key) DO UPDATE SET value=?1")
    .bind(JSON.stringify(next))
    .run();
  const alertPrefix = kind === "feature" ? "Demande de fonctionnalité" : "Problème signalé";
  await env.DB.prepare("INSERT INTO alerts(id,level,text,created_at) VALUES(?1,?2,?3,?4)")
    .bind(newId("al"), kind === "feature" || kind === "test" ? "info" : "concern", `${alertPrefix} (${src}) : ${summary.slice(0, 300)}`, now)
    .run();
  const delivered = await deliver(env, { ...report, reportUrl }, { webhookOnly: o.webhookOnly });
  return { id, reportUrl, delivered };
}

export async function listReports(env: Env, opts?: { unhandledOnly?: boolean }): Promise<ReportIndexItem[]> {
  const list = ((await kv(env, "recentReports")) ?? []) as ReportIndexItem[];
  return opts?.unhandledOnly ? list.filter((r) => !r.handledAt) : list;
}

export async function getReport(env: Env, origin: string, id: string) {
  const obj = await env.PHOTOS.get(`reports/${id}.json`);
  if (!obj) return null;
  const parsed = (await obj.json()) as Record<string, unknown>;
  const idx = (await listReports(env)).find((r) => r.id === id);
  return {
    ...parsed,
    reportUrl: await signedUrl(env, origin, `/r/${id}.json`),
    handledAt: idx?.handledAt ?? null,
    handledNote: idx?.handledNote ?? null,
  };
}

export async function markReportHandled(env: Env, id: string, note?: string) {
  const list = await listReports(env);
  let found = false;
  const now = new Date().toISOString();
  const cleanNote = note ? String(note).slice(0, 500) : null;
  const next = list.map((r) => {
    if (r.id !== id) return r;
    found = true;
    return { ...r, handledAt: now, handledNote: cleanNote };
  });
  if (found) {
    await env.DB.prepare("INSERT INTO kv(key,value) VALUES('recentReports',?1) ON CONFLICT(key) DO UPDATE SET value=?1")
      .bind(JSON.stringify(next))
      .run();
  }
  return { ok: true, found };
}

async function deliver(
  env: Env,
  r: { id: string; source: string; kind: ReportKind; summary: string; versions: any; reportUrl: string; screenshotUrl: string | null } & Record<string, unknown>,
  opts?: { webhookOnly?: boolean },
) {
  const s = settings(env) as unknown as { supportChatIds?: string[]; supportWebhookUrl?: string; grandpaName: string };
  const out: string[] = [];
  const label: Record<string, string> = { voice: "à la voix", auto: "automatique", dashboard: "depuis le site", telegram: "sur Telegram", test: "test" };
  const head = r.kind === "feature" ? "💡 Demande de fonctionnalité" : "🐞 Problème";
  const msg =
    `${head} sur le Portal de ${s.grandpaName} (${label[r.source] ?? r.source})\n${r.summary}\n\n` +
    `App ${r.versions?.app?.bundle ?? "?"} · APK ${r.versions?.app?.apk ?? "?"}\nRapport technique : ${r.reportUrl}` +
    (r.screenshotUrl ? `\nCapture : ${r.screenshotUrl}` : "");
  if (!opts?.webhookOnly) {
    for (const chat of s.supportChatIds ?? []) {
      try {
        await sendTelegram(env, chat, msg);
        out.push(`telegram:${chat}`);
      } catch (e) {
        console.error("support telegram", e);
      }
    }
  }
  if (s.supportWebhookUrl) {
    const body = JSON.stringify({ type: "portal.problem_report", ...r });
    try {
      const res = await fetch(s.supportWebhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json", "x-portal-signature": await hmacHex(await supportSecret(env), body), "user-agent": "PortalHome-Support/1" },
        body,
      });
      out.push(`webhook:${res.status}`);
    } catch (e) {
      out.push("webhook:failed");
      console.error("support webhook", e);
    }
  }
  return out;
}

/** /support on the family bot: this chat receives problem reports (send again to stop). */
export async function toggleSupportChat(env: Env, chatId: string) {
  const cur = ((settings(env) as unknown as { supportChatIds?: string[] }).supportChatIds ?? []).map(String);
  const on = !cur.includes(chatId);
  await patchSettings(env, { supportChatIds: on ? [...cur, chatId] : cur.filter((c) => c !== chatId) } as never);
  return on;
}

// ---- automatic failure detection ----

const sigOf = (t: string) =>
  t
    .replace(/\d+/g, "#")
    .replace(/https?:\/\/\S+/g, "<url>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);

/** Non-blocking automatic failure report with per-signature 6 h cooldown. Never throws into caller. */
export function reportAutoFailure(
  env: Env,
  ctx: ExecutionContext,
  origin: string,
  key: string,
  summary: string,
  extra?: Record<string, unknown>,
) {
  ctx.waitUntil(
    (async () => {
      const sig = sigOf(key);
      const state = ((await kv(env, "autoReport")) ?? {}) as Record<string, { n: number; first: number; reported?: number }>;
      const now = Date.now();
      const prev = state[sig];
      if (prev?.reported && now - prev.reported < COOLDOWN_MS) return;
      state[sig] = { n: (prev?.n ?? 0) + 1, first: prev && now - prev.first < 24 * 3600_000 ? prev.first : now, reported: now };
      for (const k of Object.keys(state)) if (now - state[k].first > 24 * 3600_000 && (!state[k].reported || now - state[k].reported! > 24 * 3600_000)) delete state[k];
      await env.DB.prepare("INSERT INTO kv(key,value) VALUES('autoReport',?1) ON CONFLICT(key) DO UPDATE SET value=?1").bind(JSON.stringify(state)).run();
      await createReport(env, origin, "auto", summary, { kind: "failure", dedupeKey: sig, extra: extra ?? null });
    })().catch((e) => console.error("autoFailure", e)),
  );
}

/**
 * Called with the log lines the Portal just sent.
 * - Harmless telemetry noise (e.g. Capgo stats batch) is ignored.
 * - Errors and critical warnings (call/live/camera/mic/voice/permission/render crash/update) report immediately (6 h cooldown).
 * - Other warnings report after 3 occurrences within 30 min (6 h cooldown).
 */
export async function watchLogs(env: Env, origin: string, lines: { level?: string; message?: string }[]) {
  const relevant = lines
    .filter((l) => (l.level === "error" || l.level === "warn") && !NOISE_RE.test(String(l.message ?? "")))
    .map((l) => {
      const msg = String(l.message ?? "");
      const immediate = l.level === "error" || CRITICAL_WARN_RE.test(msg);
      return { sig: sigOf(msg), msg, immediate };
    });
  if (!relevant.length) return;
  const state = ((await kv(env, "autoReport")) ?? {}) as Record<string, { n: number; first: number; reported?: number }>;
  const now = Date.now();
  let toReport: { sig: string; msg: string; immediate: boolean } | null = null;
  for (const item of relevant) {
    const e = state[item.sig] && now - state[item.sig].first < 30 * 60_000 ? state[item.sig] : { n: 0, first: now, reported: state[item.sig]?.reported };
    e.n++;
    state[item.sig] = e;
    const threshold = item.immediate ? 1 : 3;
    if (!toReport && e.n >= threshold && (!e.reported || now - e.reported > COOLDOWN_MS)) {
      e.reported = now;
      toReport = item;
    }
  }
  for (const k of Object.keys(state)) if (now - state[k].first > 24 * 3600_000 && (!state[k].reported || now - state[k].reported! > 24 * 3600_000)) delete state[k];
  await env.DB.prepare("INSERT INTO kv(key,value) VALUES('autoReport',?1) ON CONFLICT(key) DO UPDATE SET value=?1").bind(JSON.stringify(state)).run();
  if (toReport) {
    await createReport(env, origin, "auto", `${toReport.immediate ? "Erreur" : "Avertissement répété"} sur le Portal : ${toReport.msg.slice(0, 400)}`, {
      kind: "failure",
      dedupeKey: toReport.sig,
      extra: { level: toReport.immediate ? "error_or_critical" : "repeated_warn", sample: toReport.msg.slice(0, 1000) },
    });
  }
}
