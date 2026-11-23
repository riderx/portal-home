// Problem reports ("bug reports") for whoever maintains the Portal.
// A report bundles what a person (or an agent) needs to understand and fix a problem: what went wrong, versions,
// recent device logs, the last conversation, settings (no secrets) and a screenshot. It is stored in R2
// (reports/<id>.json + .jpg, readable with a signed link) and delivered to:
//   - Telegram: the support people (family members who sent /support to the bot);
//   - a webhook (settings.supportWebhookUrl): POST JSON, header x-portal-signature = hex HMAC-SHA256 of the body
//     with the home's support secret (shown on the dashboard). Meant for a coding agent that fixes the problem.
// Sources: the assistant (report_problem tool, "ça ne marche pas"), the dashboard, Telegram /bug, and automatic
// detection of repeated errors in the device logs.
import type { Env } from "./env";
import { patchSettings, settings } from "./env";
import { sendTelegram } from "./telegram";
import { newId, signedUrl } from "./util";

export type ReportSource = "voice" | "auto" | "dashboard" | "telegram" | "test";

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

export async function createReport(env: Env, origin: string, src: ReportSource, summary: string, reporter?: string) {
  const id = newId("bug");
  const now = Date.now();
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
  await env.DB.prepare("INSERT INTO events(id,type,payload,created_at) VALUES(?1,'command',?2,?3)")
    .bind(newId("ev"), JSON.stringify({ command: "screenshot" }), now)
    .run()
    .catch(() => undefined);
  const report = {
    id,
    createdAt: new Date(now).toISOString(),
    source: src,
    summary: summary.slice(0, 1000),
    reporter: reporter ?? null,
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
  await env.DB.prepare("INSERT INTO alerts(id,level,text,created_at) VALUES(?1,'concern',?2,?3)")
    .bind(newId("al"), `Problème signalé (${src}) : ${summary.slice(0, 300)}`, now)
    .run();
  const delivered = await deliver(env, { ...report, reportUrl });
  return { id, reportUrl, delivered };
}

async function deliver(env: Env, r: { id: string; source: string; summary: string; versions: any; reportUrl: string; screenshotUrl: string | null } & Record<string, unknown>) {
  const s = settings(env) as unknown as { supportChatIds?: string[]; supportWebhookUrl?: string; grandpaName: string };
  const out: string[] = [];
  const label: Record<string, string> = { voice: "à la voix", auto: "automatique", dashboard: "depuis le site", telegram: "sur Telegram", test: "test" };
  const msg =
    `🐞 Problème sur le Portal de ${s.grandpaName} (${label[r.source] ?? r.source})\n${r.summary}\n\n` +
    `App ${r.versions?.app?.bundle ?? "?"} · APK ${r.versions?.app?.apk ?? "?"}\nRapport technique : ${r.reportUrl}` +
    (r.screenshotUrl ? `\nCapture : ${r.screenshotUrl}` : "");
  for (const chat of s.supportChatIds ?? []) {
    try {
      await sendTelegram(env, chat, msg);
      out.push(`telegram:${chat}`);
    } catch (e) {
      console.error("support telegram", e);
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

// ---- automatic detection: the same error repeated in the device logs ----

const sigOf = (t: string) =>
  t
    .replace(/\d+/g, "#")
    .replace(/https?:\/\/\S+/g, "<url>")
    .replace(/\s+/g, " ")
    .slice(0, 90);

/** Called with the log lines the Portal just sent. 5 identical warnings/errors in 30 min → one report (max 1 per 12 h per kind). */
export async function watchLogs(env: Env, origin: string, lines: { level?: string; message?: string }[]) {
  const bad = lines.filter((l) => l.level === "error" || l.level === "warn").map((l) => sigOf(String(l.message ?? "")));
  if (!bad.length) return;
  const state = ((await kv(env, "autoReport")) ?? {}) as Record<string, { n: number; first: number; reported?: number }>;
  const now = Date.now();
  let toReport: string | null = null;
  for (const sig of bad) {
    const e = state[sig] && now - state[sig].first < 30 * 60_000 ? state[sig] : { n: 0, first: now, reported: state[sig]?.reported };
    e.n++;
    state[sig] = e;
    if (e.n >= 5 && (!e.reported || now - e.reported > 12 * 3600_000)) {
      e.reported = now;
      toReport = sig;
    }
  }
  for (const k of Object.keys(state)) if (now - state[k].first > 24 * 3600_000 && (!state[k].reported || now - state[k].reported! > 24 * 3600_000)) delete state[k];
  await env.DB.prepare("INSERT INTO kv(key,value) VALUES('autoReport',?1) ON CONFLICT(key) DO UPDATE SET value=?1").bind(JSON.stringify(state)).run();
  if (toReport) await createReport(env, origin, "auto", `Erreur répétée sur le Portal : ${toReport}`);
}
