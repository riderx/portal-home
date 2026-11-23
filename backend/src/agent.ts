import type { Env } from "./env";
import { HttpError, json, newId, safeEqual } from "./util";
import { sendTelegram } from "./telegram";

/** Telegram alert to every family member on the bot, at most once per `key` until it changes. */
async function alertOnce(env: Env, key: string, value: string, text: string) {
  const prev = await env.DB.prepare("SELECT value FROM kv WHERE key=?1").bind(key).first<{ value: string }>();
  if (prev?.value === value) return;
  await env.DB.prepare("INSERT INTO kv(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=?2").bind(key, value).run();
  if (!prev) return; // first observation: just remember it
  const { results } = await env.DB.prepare("SELECT telegram_chat_id AS chat FROM contacts WHERE telegram_chat_id IS NOT NULL").all<{ chat: string }>();
  await Promise.all(results.map((r) => sendTelegram(env, r.chat, text)));
}

/** Remote management of the Portal through the native agent (bootstrap app). */
export function requireAdmin(req: Request, env: Env) {
  const auth = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!env.ADMIN_TOKEN || !safeEqual(auth, env.ADMIN_TOKEN)) throw new HttpError(401, "unauthorized");
}

export async function agentPoll(req: Request, env: Env) {
  const body = (await req.json().catch(() => ({}))) as { info?: { package?: string; role?: string }; log?: string };
  const now = Date.now();
  // Two agents may poll: the one inside the main app ("app") and the standalone updater ("updater").
  const role = body.info?.role === "updater" ? "updater" : "app";
  const stmts = [
    env.DB.prepare("INSERT INTO kv(key,value) VALUES(?2,?1) ON CONFLICT(key) DO UPDATE SET value=?1").bind(
      JSON.stringify({ at: now, ...(body.info as object) }),
      role === "updater" ? "agentInfo:updater" : "agentInfo",
    ),
  ];
  if (body.log) stmts.push(env.DB.prepare("INSERT INTO device_logs(at,text) VALUES(?1,?2)").bind(now, body.log.slice(0, 20000)));
  await env.DB.batch(stmts);
  // A command delivered to an agent that was then killed (restart, APK update) never reports back:
  // deliver it once more after 3 minutes.
  await env.DB.prepare(
    "UPDATE agent_commands SET status='pending', output='redelivered' WHERE status='sent' AND output IS NULL AND created_at < ?1 AND created_at > ?2",
  )
    .bind(now - 180_000, now - 3_600_000)
    .run();
  const { results: all } = await env.DB.prepare(
    "SELECT id,type,payload FROM agent_commands WHERE status='pending' ORDER BY created_at LIMIT 20",
  ).all<{ id: string; type: string; payload: string }>();
  // A command can name its agent with "target": "updater" | "app"; otherwise the first agent to poll takes it.
  const mine = all.filter((r) => {
    const t = (JSON.parse(r.payload) as { target?: string }).target;
    return !t || t === role;
  }).slice(0, 10);
  const results = mine;
  if (results.length)
    await env.DB.batch(results.map((r) => env.DB.prepare("UPDATE agent_commands SET status='sent' WHERE id=?1").bind(r.id)));
  // Watchdog input for the updater: seconds since the main app's last heartbeat.
  const hb = await env.DB.prepare("SELECT value FROM kv WHERE key='heartbeat'").first<{ value: string }>();
  const hbAt = hb ? Number((JSON.parse(hb.value) as { at?: number }).at ?? 0) : 0;
  // Early warnings (Telegram): a Meta system update was installed, or Portal Home stopped answering.
  const fp = (body.info as { fingerprint?: string } | undefined)?.fingerprint;
  if (fp)
    await alertOnce(env, "watch:fingerprint", fp, `⚠️ Le Portal a reçu une mise à jour système de Meta (${fp.split("/").slice(-2).join("/")}). Portal Home tourne toujours ; vérifiez l'écran si quelque chose a changé.`);
  if (role === "updater" && hbAt) {
    const silent = now - hbAt > 30 * 60_000;
    await alertOnce(env, "watch:appSilent", silent ? "silent" : "ok", silent
      ? "🚨 Portal Home ne répond plus depuis 30 minutes (l'outil de mise à jour essaie de le relancer). Vérifiez le Portal."
      : "✅ Portal Home répond de nouveau.");
  }
  return json({
    appAgeSec: hbAt ? Math.round((now - hbAt) / 1000) : -1,
    pollSeconds: results.length ? 3 : 15,
    commands: results.map((r) => ({ id: r.id, type: r.type, ...JSON.parse(r.payload) })),
  });
}

export async function agentResult(req: Request, env: Env) {
  const { id, output } = (await req.json()) as { id: string; output: string };
  await env.DB.prepare("UPDATE agent_commands SET status='done', output=?1, done_at=?2 WHERE id=?3")
    .bind(String(output ?? "").slice(0, 100000), Date.now(), id)
    .run();
  return json({ ok: true });
}

export async function adminQueue(req: Request, env: Env) {
  const { type, ...args } = (await req.json()) as { type: string; [k: string]: unknown };
  if (!type) throw new HttpError(400, "type required");
  const id = newId("cmd");
  await env.DB.prepare("INSERT INTO agent_commands(id,type,payload,created_at) VALUES(?1,?2,?3,?4)")
    .bind(id, type, JSON.stringify(args), Date.now())
    .run();
  return json({ id });
}

export async function adminCommand(env: Env, id: string) {
  const row = await env.DB.prepare("SELECT * FROM agent_commands WHERE id=?1").bind(id).first();
  if (!row) throw new HttpError(404, "not found");
  return json(row);
}

export async function adminStatus(env: Env) {
  const info = await env.DB.prepare("SELECT value FROM kv WHERE key='agentInfo'").first<{ value: string }>();
  const { results: logs } = await env.DB.prepare("SELECT at,text FROM device_logs ORDER BY at DESC LIMIT 20").all();
  const { results: cmds } = await env.DB.prepare(
    "SELECT id,type,status,created_at,done_at,substr(output,1,300) AS output FROM agent_commands ORDER BY created_at DESC LIMIT 10",
  ).all();
  const upd = await env.DB.prepare("SELECT value FROM kv WHERE key='agentInfo:updater'").first<{ value: string }>();
  const hb = await env.DB.prepare("SELECT value FROM kv WHERE key='heartbeat'").first<{ value: string }>();
  return json({
    now: Date.now(),
    agent: info ? JSON.parse(info.value) : null,
    updater: upd ? JSON.parse(upd.value) : null,
    app: hb ? JSON.parse(hb.value) : null,
    logs,
    commands: cmds,
  });
}
