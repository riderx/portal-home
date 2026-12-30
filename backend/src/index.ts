import type { Env } from "./env";
import { patchSettings, refreshSettings, settings } from "./env";
import { googleConnect, googleDisconnect, googleForDevice, googleStartUrl, googleStateHome, googleStatus, googleSync } from "./gaccount";
import { createReport, getReport, listReports, markReportHandled, reportAutoFailure, supportSecret, watchLogs } from "./support";
import { handleTgApp, previewInitData } from "./tgapp";
import { tgAppPage } from "./pages/tgapp";
import { handleAssistant, liveSession, liveProxy } from "./assistant";
import { CallRoom, callMissed, checkRoom, createIncomingCall, createOutgoingCall, iceServers, setCallStatus } from "./calls";
import { callPage, expiredCallPage } from "./pages/call";
import { familyPage } from "./pages/family";
import { feedItems, storeNote, storePhoto } from "./photos";
import { addReminder, deleteReminder, listReminders, pruneOnceReminders } from "./reminders";
import { botUsername, familyInvite, handleTelegram, sendTelegram, setupBot } from "./telegram";
import { allHomeIds, deviceTokenFor, envForHomeId, HomeStore, resolveEnv, setAnthropicKey, signup } from "./homes";
import { landingPage } from "./pages/landing";
import { howItWorksPage } from "./pages/howItWorks";
import { whyFreePage } from "./pages/whyFree";
import { faqPage } from "./pages/faq";
import { privacyPage } from "./pages/privacy";
import { signupPage } from "./pages/signup";
import { accountPage } from "./pages/account";
import { installPage } from "./pages/install";
import { adminCommand, adminQueue, adminStatus, agentPoll, agentResult, requireAdmin } from "./agent";
import { portalPage } from "./pages/portal";
import { corsHeaders, html, HttpError, json, newId, publicHtml, requireDevice, requireFamily, signedUrl, verifySigned } from "./util";

export { CallRoom, HomeStore };

const MAX_UPLOAD = 15 * 1024 * 1024;

async function deviceState(env: Env, origin: string) {
  const [contacts, reminders, events, fv] = await Promise.all([
    env.DB.prepare("SELECT id,name,relation,photo_r2_key,channel,favorite FROM contacts ORDER BY name").all<{
      id: string;
      name: string;
      relation: string | null;
      photo_r2_key: string | null;
      channel: string | null;
      favorite: number | null;
    }>(),
    listReminders(env),
    env.DB.prepare("SELECT id,type,payload,created_at FROM events WHERE acked=0 AND created_at > ?1 ORDER BY created_at")
      .bind(Date.now() - 120_000)
      .all<{ id: string; type: string; payload: string; created_at: number }>(),
    env.DB.prepare("SELECT value FROM kv WHERE key='feedVersion'").first<{ value: string }>(),
  ]);
  return {
    serverTime: Date.now(),
    // Support routing stays on the hub.
    settings: (({ supportChatIds: _c, supportWebhookUrl: _w, ...rest }) => rest)(settings(env) as ReturnType<typeof settings> & { supportChatIds?: unknown; supportWebhookUrl?: unknown }),
    contacts: await Promise.all(
      contacts.results.map(async (c) => ({
        id: c.id,
        name: c.name,
        relation: c.relation,
        // "telegram" = real Telegram call through the bridge; otherwise the web call (link sent by the bot).
        channel: c.channel === "telegram" && settings(env).bridgeUrl ? "telegram" : "web",
        favorite: !!c.favorite,
        photoUrl: c.photo_r2_key ? await signedUrl(env, origin, `/c/${c.id}`) : null,
      })),
    ),
    reminders,
    events: events.results.map((e) => ({ id: e.id, type: e.type, createdAt: e.created_at, ...JSON.parse(e.payload) })),
    feedVersion: Number(fv?.value ?? 0),
    // For the "join the family" QR code on the Portal (device is trusted: it holds the device token).
    invite: await familyInvite(env),
    // Google account connected from the dashboard: appointments and birthdays of the coming week.
    ...(await googleForDevice(env).catch(() => ({ agenda: [], birthdays: [] }))),
  };
}

async function serveObject(env: Env, key: string, immutable = true) {
  const obj = await env.PHOTOS.get(key);
  if (!obj) throw new HttpError(404, "not found");
  return new Response(obj.body, {
    headers: {
      "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream",
      "cache-control": immutable ? "private, max-age=31536000, immutable" : "private, max-age=300",
      etag: obj.httpEtag,
    },
  });
}

async function route(req: Request, env: Env, ctx: ExecutionContext, base: Env): Promise<Response> {
  const url = new URL(req.url);
  // Public address used in links (calls, photos, Telegram): openportal.store once live, else the request's own origin.
  const origin = env.PUBLIC_URL || url.origin;
  const path = url.pathname;
  const m = req.method;
  await refreshSettings(env); // D1 overrides (cached 15 s per isolate)
  let p: RegExpMatchArray | null;
  if (m === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // ---- public pages ----
  if (m === "GET" && path === "/") return publicHtml(landingPage());
  if (m === "GET" && path === "/comment-ca-marche") return publicHtml(howItWorksPage());
  if (m === "GET" && path === "/gratuit") return publicHtml(whyFreePage());
  if (m === "GET" && path === "/pourquoi-gratuit") return Response.redirect(`${origin}/gratuit`, 301);
  if (m === "GET" && path === "/faq") return publicHtml(faqPage());
  if (m === "GET" && path === "/confidentialite") return publicHtml(privacyPage());
  if (m === "GET" && path === "/inscription") return publicHtml(signupPage());
  if (m === "GET" && path === "/compte") return publicHtml(accountPage());
  if (m === "GET" && path === "/installer") return publicHtml(installPage());
  if (m === "GET" && path === "/famille") return publicHtml(familyPage(settings(env).grandpaName));
  if (m === "POST" && path === "/api/signup") return json(await signup(base, (await req.json()) as Record<string, string>));
  // Public install files (APKs) for the /installer page.
  if (m === "GET" && (p = path.match(/^\/dl\/public\/([\w.-]+\.apk)$/))) {
    const obj = await base.PHOTOS.get(`files/public/${p[1]}`);
    if (!obj) throw new HttpError(404, "not found");
    return new Response(obj.body, {
      headers: { "content-type": "application/vnd.android.package-archive", "access-control-allow-origin": "*", "cache-control": "public, max-age=300" },
    });
  }
  if (m === "GET" && path === "/api/ice") return json({ iceServers: await iceServers(env, ctx, origin) });
  if (m === "POST" && path === "/api/call-error") {
    const b = (await req.json().catch(() => ({}))) as { room?: string; role?: string; kind?: string; message?: string; ua?: string };
    const room = String(b.room ?? "").trim();
    if (!/^room_[\w-]+$/.test(room)) throw new HttpError(400, "bad room");
    const exists = await env.DB.prepare("SELECT id FROM calls WHERE room=?1 LIMIT 1").bind(room).first<{ id: string }>();
    if (!exists) throw new HttpError(404, "unknown room");
    const role = String(b.role ?? "?").slice(0, 20);
    const kind = String(b.kind ?? "error").slice(0, 40);
    const msg = String(b.message ?? "").slice(0, 1000);
    const ua = String(b.ua ?? "").slice(0, 200);
    reportAutoFailure(env, ctx, origin, `call:${kind}:${msg}`, `Erreur appel vidéo (${role}, ${room}) : ${msg.slice(0, 400)}`, { room, role, kind, message: msg, ua });
    return json({ ok: true });
  }

  if ((p = path.match(/^\/call\/(room_[\w-]+)\/ws$/))) {
    const chk = await checkRoom(env, p[1]);
    if (!chk.ok) return new Response("call expired", { status: 410 });
    return env.CALL_ROOM.get(env.CALL_ROOM.idFromName(p[1])).fetch(req);
  }
  if (m === "GET" && (p = path.match(/^\/call\/(room_[\w-]+)$/))) {
    const role = url.searchParams.get("role") === "grandpa" ? "grandpa" : "family";
    const look = url.searchParams.get("look") === "1";
    const fromTg = url.searchParams.get("from") === "tg";
    const noCache = { "cache-control": "no-store, no-cache, must-revalidate" };
    const chk = await checkRoom(env, p[1]);
    const bot = await botUsername(env);
    const grandpaName = settings(env).grandpaName;
    if (!chk.ok) {
      return html(
        expiredCallPage({
          reason: chk.reason,
          grandpaName,
          isLookIn: look || !!chk.isLookIn,
          botUsername: bot,
          fromTg,
          isGrandpa: role === "grandpa",
        }),
        noCache,
      );
    }
    return html(callPage(p[1], { grandpaName, botUsername: bot, isGrandpa: role === "grandpa" }), noCache);
  }
  if (m === "POST" && (p = path.match(/^\/call\/(room_[\w-]+)\/missed$/))) {
    await callMissed(env, p[1]);
    return json({ ok: true });
  }

  // ---- Telegram Mini App (family) ----
  if (m === "GET" && path === "/tg") return html(tgAppPage());
  if (path.startsWith("/api/tg/")) return handleTgApp(req, base, ctx, origin, path);

  // ---- Google account (dashboard → Connexions): OAuth callback ----
  if (m === "GET" && path === "/oauth/google/callback") {
    const done = (q: string) => Response.redirect(`${origin}/compte?google=${q}`, 302);
    if (url.searchParams.get("error")) return done("cancelled");
    try {
      const h = await envForHomeId(env, await googleStateHome(env, url.searchParams.get("state")));
      if (!h) throw new HttpError(404, "home not found");
      await googleConnect(h, origin, url.searchParams.get("code") ?? "");
      return done("ok");
    } catch (e) {
      console.error("google connect", e);
      return done("error");
    }
  }

  // ---- live voice: WebSocket to Gemini through the hub, with a short-lived signed ticket (browsers can't set headers) ----
  if (m === "GET" && (p = path.match(/^\/live-ws\/(\d+)$/))) {
    if (Number(p[1]) < Date.now() || !(await verifySigned(env, path, url.searchParams.get("sig")))) throw new HttpError(403, "bad ticket");
    return liveProxy(env);
  }

  // ---- problem reports (signed links sent to the maintainers) ----
  if (m === "GET" && (p = path.match(/^\/r\/(bug_[\w-]+)\.(json|jpg)$/))) {
    if (!(await verifySigned(env, path, url.searchParams.get("sig")))) throw new HttpError(403, "bad signature");
    const obj = await env.PHOTOS.get(`reports/${p[1]}.${p[2]}`);
    if (!obj) throw new HttpError(404, "not found");
    return new Response(obj.body, { headers: { "content-type": p[2] === "json" ? "application/json; charset=utf-8" : "image/jpeg", "cache-control": "private, max-age=3600" } });
  }

  // ---- signed media ----
  if (m === "GET" && (p = path.match(/^\/(p|c)\/([\w-]+)$/))) {
    if (!(await verifySigned(env, path, url.searchParams.get("sig")))) throw new HttpError(403, "bad signature");
    if (p[1] === "c") return serveObject(env, `contacts/${p[2]}`, false);
    const row = await env.DB.prepare("SELECT r2_key FROM photos WHERE id=?1").bind(p[2]).first<{ r2_key: string | null }>();
    if (!row?.r2_key) throw new HttpError(404, "not found");
    return serveObject(env, row.r2_key);
  }
  if (m === "GET" && (p = path.match(/^\/tts\/(tts_[\w-]+\.mp3)$/))) {
    if (!(await verifySigned(env, path, url.searchParams.get("sig")))) throw new HttpError(403, "bad signature");
    return serveObject(env, `tts/${p[1]}`);
  }

  // ---- temporary hosted Portal UI (loaded by the bootstrap app) ----
  if (m === "GET" && (path === "/portal" || path === "/portal/")) return html(portalPage());

  // ---- signed downloads (APK, setup scripts) ----
  if (m === "GET" && (p = path.match(/^\/dl\/([\w.-]+)$/))) {
    if (!(await verifySigned(env, path, url.searchParams.get("sig")))) throw new HttpError(403, "bad signature");
    const obj = await env.PHOTOS.get(`files/${p[1]}`);
    if (!obj) throw new HttpError(404, "not found");
    return new Response(obj.body, {
      headers: {
        "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream",
        "content-disposition": `attachment; filename="${p[1]}"`,
        "cache-control": "no-store",
      },
    });
  }

  // ---- admin (remote management) ----
  if (path.startsWith("/api/admin/")) {
    requireAdmin(req, env);
    if (m === "GET" && path === "/api/admin/status") return adminStatus(env);
    if (m === "GET" && path === "/api/admin/settings") return json({ settings: settings(env) });
    if (m === "PATCH" && path === "/api/admin/settings") {
      const patch = (await req.json()) as Record<string, unknown>;
      const next = await patchSettings(env, patch);
      return json({ settings: next });
    }
    // Commands for the app itself (reload, screenshot, speak, show_message, set_volume, restart_voice…),
    // delivered with the next state poll (≤ 30 s). Shell/APK work goes to /api/admin/agent instead.
    if (m === "POST" && path === "/api/admin/command") {
      const { command, ...args } = (await req.json()) as { command?: string; [k: string]: unknown };
      if (!command) throw new HttpError(400, "command required");
      const id = newId("ev");
      await env.DB.prepare("INSERT INTO events(id,type,payload,created_at) VALUES(?1,'command',?2,?3)")
        .bind(id, JSON.stringify({ command, ...args }), Date.now())
        .run();
      return json({ id });
    }
    if (m === "POST" && path === "/api/admin/telegram/setup") return json({ status: await setupBot(env) });
    if (m === "POST" && path === "/api/admin/telegram/notify") {
      const { chatId, text } = (await req.json().catch(() => ({}))) as { chatId?: string; text?: string };
      const msg = String(text ?? "").trim().slice(0, 3500);
      if (!msg) throw new HttpError(400, "text required");
      const targets = chatId ? [String(chatId)] : ((settings(env) as unknown as { supportChatIds?: string[] }).supportChatIds ?? []).map(String);
      if (!targets.length) return json({ sent: 0 });
      await Promise.all(targets.map((c) => sendTelegram(env, c, msg)));
      return json({ sent: targets.length });
    }
    if (m === "PUT" && path === "/api/admin/anthropic-key") {
      const { key } = (await req.json()) as { key?: string };
      await setAnthropicKey(base, env.HOME_ID ?? "default", String(key ?? "").trim());
      return json({ ok: true });
    }
    if (m === "GET" && path === "/api/admin/invite") {
      const inv = await familyInvite(env);
      if (!inv) throw new HttpError(404, "Telegram bot not configured");
      return json(inv);
    }
    if (m === "GET" && path === "/api/admin/install-config") {
      return json({
        hubUrl: base.PUBLIC_URL || origin,
        deviceToken: await deviceTokenFor(base, env.HOME_ID ?? "default"),
        apks: { app: `${base.PUBLIC_URL || origin}/dl/public/portal-home.apk`, updater: `${base.PUBLIC_URL || origin}/dl/public/portal-updater.apk` },
        steps: { debloatDisable: DEBLOAT_DISABLE, debloatUninstall: DEBLOAT_UNINSTALL },
      });
    }
    if (m === "GET" && path === "/api/admin/screenshot") {
      const obj = await env.PHOTOS.get("screenshots/latest.jpg");
      if (!obj) throw new HttpError(404, "no screenshot yet");
      return new Response(obj.body, { headers: { "content-type": "image/jpeg", "x-taken-at": obj.customMetadata?.at ?? "", "cache-control": "no-store" } });
    }
    if (m === "GET" && path === "/api/admin/apps")
      return json({ apps: (await env.DB.prepare("SELECT id,name,kind,description,unit,data,updated_at FROM mini_apps ORDER BY updated_at DESC").all()).results });
    if (m === "GET" && path === "/api/admin/alerts")
      return json({ alerts: (await env.DB.prepare("SELECT id,level,text,created_at FROM alerts ORDER BY created_at DESC LIMIT 100").all()).results });
    if (m === "GET" && path === "/api/admin/memory")
      return json({ memory: (await env.DB.prepare("SELECT id,text,created_at FROM memory ORDER BY created_at").all()).results });
    if (m === "DELETE" && (p = path.match(/^\/api\/admin\/memory\/([\w-]+)$/))) {
      await env.DB.prepare("DELETE FROM memory WHERE id=?1").bind(p[1]).run();
      return json({ ok: true });
    }
    if (m === "POST" && path === "/api/admin/agent") return adminQueue(req, env);
    if (m === "GET" && path === "/api/admin/google") return json(await googleStatus(env));
    if (m === "GET" && path === "/api/admin/tg-initdata") return json({ initData: await previewInitData(base, url.searchParams.get("chat") ?? "") });
    if (m === "POST" && path === "/api/admin/report") {
      const { summary, test, kind, webhookOnly } = (await req.json().catch(() => ({}))) as { summary?: string; test?: boolean; kind?: "bug" | "feature"; webhookOnly?: boolean };
      if (!test && !String(summary ?? "").trim()) throw new HttpError(400, "Décrivez le problème.");
      return json(
        await createReport(
          env,
          origin,
          test ? "test" : "dashboard",
          test ? "Test d'envoi des signalements (tout va bien)." : String(summary),
          test ? { kind: "test", webhookOnly: !!webhookOnly } : { kind: kind === "feature" ? "feature" : "bug" },
        ),
      );
    }
    if (m === "GET" && path === "/api/admin/reports") {
      return json({ reports: await listReports(env, { unhandledOnly: url.searchParams.get("unhandled") === "1" }) });
    }
    if (m === "GET" && path === "/api/admin/reports/latest") {
      const list = await listReports(env, { unhandledOnly: url.searchParams.get("unhandled") === "1" });
      if (!list.length) throw new HttpError(404, "no reports yet");
      const full = await getReport(env, origin, list[0].id);
      if (!full) throw new HttpError(404, "not found");
      return json(full);
    }
    if (m === "GET" && (p = path.match(/^\/api\/admin\/reports\/(bug_[\w-]+)$/))) {
      const full = await getReport(env, origin, p[1]);
      if (!full) throw new HttpError(404, "not found");
      return json(full);
    }
    if (m === "POST" && (p = path.match(/^\/api\/admin\/reports\/(bug_[\w-]+)\/handled$/))) {
      const { note } = (await req.json().catch(() => ({}))) as { note?: string };
      return json(await markReportHandled(env, p[1], note));
    }
    if (m === "GET" && path === "/api/admin/support") {
      const s = settings(env) as unknown as { supportChatIds?: string[]; supportWebhookUrl?: string };
      return json({ chats: (s.supportChatIds ?? []).length, webhookUrl: s.supportWebhookUrl ?? "", secret: await supportSecret(env) });
    }
    if (m === "POST" && path === "/api/admin/google/start") return json({ url: await googleStartUrl(env, origin) });
    if (m === "POST" && path === "/api/admin/google/sync") {
      await googleSync(env, origin);
      return json(await googleStatus(env));
    }
    if (m === "DELETE" && path === "/api/admin/google") {
      await googleDisconnect(env);
      return json({ ok: true });
    }
    if (m === "GET" && path === "/api/admin/live-ws") return liveProxy(env);
    if (m === "GET" && (p = path.match(/^\/api\/admin\/agent\/([\w-]+)$/))) return adminCommand(env, p[1]);
    if (m === "PUT" && (p = path.match(/^\/api\/admin\/files\/([\w.-]+)$/))) {
      await env.PHOTOS.put(`files/${p[1]}`, req.body, {
        httpMetadata: { contentType: req.headers.get("content-type") ?? "application/octet-stream" },
      });
      return json({ url: await signedUrl(env, origin, `/dl/${p[1]}`) });
    }
    throw new HttpError(404, "not found");
  }

  // ---- telegram ----
  if (m === "POST" && (p = path.match(/^\/telegram\/([\w-]+)$/))) return handleTelegram(req, base, ctx, origin, p[1]);

  // ---- device ----
  if (path.startsWith("/api/device/")) {
    requireDevice(req, env);
    if (m === "POST" && path === "/api/device/agent") return agentPoll(req, env);
    if (m === "POST" && path === "/api/device/agent/result") return agentResult(req, env);
    if (m === "GET" && path === "/api/device/state") return json(await deviceState(env, origin));
    if (m === "GET" && path === "/api/device/events") {
      const { results } = await env.DB.prepare("SELECT id,type,payload,created_at FROM events WHERE acked=0 AND created_at > ?1 ORDER BY created_at")
        .bind(Date.now() - 120_000)
        .all<{ id: string; type: string; payload: string; created_at: number }>();
      return json({ events: results.map((e) => ({ id: e.id, type: e.type, createdAt: e.created_at, ...JSON.parse(e.payload) })) });
    }
    if (m === "GET" && path === "/api/device/feed")
      return json({ items: await feedItems(env, origin, Number(url.searchParams.get("limit") ?? 500)) });
    if (m === "POST" && path === "/api/device/assistant") return json(await handleAssistant(req, env, ctx, origin));
    if (m === "POST" && path === "/api/device/live") return json(await liveSession(req, env, origin));
    if (m === "GET" && path === "/api/device/weather") {
      // Open-Meteo is IPv4-only; some Wi-Fi networks only give the Portal IPv6. Same query, fetched from here.
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?${url.searchParams.toString()}`);
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", ...corsHeaders } });
    }
    if (m === "POST" && path === "/api/device/call") {
      const { contactId } = (await req.json()) as { contactId?: string };
      if (!contactId) throw new HttpError(400, "contactId required");
      const c = await createOutgoingCall(env, origin, contactId);
      return json({ callId: c.callId, roomUrl: c.roomUrl });
    }
    if (m === "POST" && (p = path.match(/^\/api\/device\/call\/([\w-]+)\/status$/))) {
      const { status } = (await req.json()) as { status: string };
      await setCallStatus(env, p[1], status);
      return json({ ok: true });
    }
    if (m === "POST" && (p = path.match(/^\/api\/device\/events\/([\w-]+)\/ack$/))) {
      await env.DB.prepare("UPDATE events SET acked=1 WHERE id=?1").bind(p[1]).run();
      return json({ ok: true });
    }
    // App logs (batched by app/src/lib/logger.ts) → device_logs, shown in GET /api/admin/status.
    if (m === "POST" && path === "/api/device/log") {
      const entries = (await req.json().catch(() => [])) as { level?: string; message?: string; at?: number }[];
      const list = (Array.isArray(entries) ? entries : []).slice(-50);
      if (list.length)
        await env.DB.batch(
          list.map((e) =>
            env.DB.prepare("INSERT INTO device_logs(at,text) VALUES(?1,?2)").bind(Number(e.at) || Date.now(), `[app ${e.level ?? "info"}] ${String(e.message ?? "").slice(0, 2000)}`),
          ),
        );
      await env.DB.prepare("DELETE FROM device_logs WHERE at < ?1").bind(Date.now() - 7 * 86_400_000).run();
      ctx.waitUntil(watchLogs(env, origin, list).catch((e) => console.error("watchLogs", e)));
      return json({ ok: true });
    }
    if (m === "POST" && path === "/api/device/screenshot") {
      const { jpeg } = (await req.json()) as { jpeg?: string };
      if (!jpeg) throw new HttpError(400, "jpeg required");
      const bin = Uint8Array.from(atob(jpeg), (c) => c.charCodeAt(0));
      await env.PHOTOS.put("screenshots/latest.jpg", bin, { httpMetadata: { contentType: "image/jpeg" }, customMetadata: { at: String(Date.now()) } });
      return json({ ok: true });
    }
    if (m === "POST" && path === "/api/device/heartbeat") {
      const body = await req.text();
      await env.DB.prepare("INSERT INTO kv(key,value) VALUES('heartbeat',?1) ON CONFLICT(key) DO UPDATE SET value=?1")
        .bind(JSON.stringify({ at: Date.now(), ...JSON.parse(body || "{}") }))
        .run();
      return json({ ok: true });
    }
    throw new HttpError(404, "not found");
  }

  // ---- family ----
  if (path.startsWith("/api/family/")) {
    requireFamily(req, env);
    if (m === "POST" && path === "/api/family/upload") {
      const form = await req.formData();
      const sender = String(form.get("sender") ?? "").slice(0, 60) || "Family";
      const text = String(form.get("text") ?? "").trim().slice(0, 1000);
      const files = form.getAll("photos").filter((f): f is File => typeof f !== "string");
      let count = 0;
      for (const f of files.slice(0, 20)) {
        if (f.size > MAX_UPLOAD || !f.type.startsWith("image/")) continue;
        await storePhoto(env, ctx, { bytes: await f.arrayBuffer(), contentType: f.type, source: "upload", sender, text: text || null });
        count++;
      }
      if (!count && text) {
        await storeNote(env, sender, text, "upload");
        count = 1;
      }
      return json({ count });
    }
    if (m === "POST" && path === "/api/family/call") {
      const { name } = (await req.json()) as { name?: string };
      const c = await createIncomingCall(env, origin, (name || "Family").slice(0, 60));
      return json({ callId: c.callId, roomUrl: c.familyUrl });
    }
    if (m === "GET" && path === "/api/family/reminders") return json({ reminders: await listReminders(env) });
    if (m === "POST" && path === "/api/family/reminders") {
      const b = (await req.json()) as { time: string; days?: string; text: string };
      if (!b.text?.trim()) throw new HttpError(400, "text required");
      try {
        return json({ reminder: await addReminder(env, { time: b.time, days: b.days, text: b.text.trim(), createdBy: "web" }) });
      } catch (e) {
        throw new HttpError(400, String((e as Error).message));
      }
    }
    if (m === "DELETE" && (p = path.match(/^\/api\/family\/reminders\/([\w-]+)$/)))
      return json({ ok: await deleteReminder(env, p[1]) });
    throw new HttpError(404, "not found");
  }

  throw new HttpError(404, "not found");
}

// Meta software removed by the installer (same lists as tools/debloat-meta.sh; aiservice is KEPT: it feeds the camera).
const DEBLOAT_DISABLE = [
  "com.facebook.alohaapps.launcher", "com.facebook.alohaservices.abilitymanager", "com.facebook.aloha.app.messenger",
  "com.facebook.aloha.app.whatsapp", "com.facebook.alohaservices.player2", "com.facebook.alohaapps.bugreporter",
  "com.facebook.alohaapps.superframe", "com.facebook.aloha.app.portalfeed", "com.facebook.aloha.app.ttsservice",
  "com.facebook.aloha.fbttsservice", "com.facebook.aloha.app.cameraeditor", "com.facebook.aloha.app.storytime",
  "com.facebook.alohaapps.contacts", "com.facebook.aloha.analytics", "com.facebook.aloha.websafety",
  "com.facebook.aloha.wifidiagnostic", "com.facebook.aloha.otaui", "com.facebook.aloha.alohaotasetup",
  "com.facebook.alohasdk.pushnotification", "com.facebook.alohaservices.abilities.pages", "com.facebook.aloha.cnshealthmonitor",
  "com.facebook.alohaappmanager", "com.facebook.aloha.platformmobileconfig", "com.facebook.portal.dummybp",
  "com.facebook.portal.dummymk", "com.android.traceur",
];
const DEBLOAT_UNINSTALL = [
  "com.facebook.alohaapps.controlcenter", "com.facebook.alohaapps.personaluser", "com.facebook.appverifier",
  "com.facebook.services", "com.facebook.system",
];

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    let henv: Env = env;
    try {
      henv = await resolveEnv(req, env, url);
      return await route(req, henv, ctx, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error("unhandled", e);
      if (!/^\/api\/(admin\/report|call-error|tg\/client-error)$/.test(url.pathname)) {
        const origin = henv.PUBLIC_URL || url.origin;
        reportAutoFailure(
          henv,
          ctx,
          origin,
          `worker-500:${req.method}:${url.pathname}:${String(e).slice(0, 60)}`,
          `Erreur serveur 500 sur ${req.method} ${url.pathname} : ${String(e).slice(0, 300)}`,
          { method: req.method, path: url.pathname, error: String(e).slice(0, 1000) },
        );
      }
      return json({ error: "internal error" }, 500);
    }
  },
  async scheduled(_event, env, ctx) {
    // Google Photos albums are read by the Portal itself (app/src/lib/albums.ts) from settings.googleAlbumUrls;
    // importing them here too would show every photo twice. syncGoogleAlbums stays available for a manual run.
    // housekeeping for every home: past one-time reminders, old events
    for (const id of ["default", ...(await allHomeIds(env))]) {
      const h = await envForHomeId(env, id);
      if (!h) continue;
      try {
        await refreshSettings(h);
        await pruneOnceReminders(h, new Date().toLocaleDateString("en-CA", { timeZone: settings(h).timezone }));
        await h.DB.prepare("DELETE FROM events WHERE created_at < ?1").bind(Date.now() - 86_400_000).run();
        await googleSync(h, h.PUBLIC_URL || "");
      } catch (e) {
        console.error("housekeeping", id, e);
      }
    }
    const old = await env.PHOTOS.list({ prefix: "tts/", limit: 500 });
    const stale = old.objects.filter((o) => o.uploaded.getTime() < Date.now() - 86_400_000).map((o) => o.key);
    if (stale.length) await env.PHOTOS.delete(stale);
  },
} satisfies ExportedHandler<Env>;
