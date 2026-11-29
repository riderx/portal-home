import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";
import { settings } from "./env";
import { sendTelegram } from "./telegram";
import { HttpError, newId } from "./util";

const roomUrl = (origin: string, room: string, name: string, role: "grandpa" | "family", callee?: string, look = false) =>
  `${origin}/call/${room}?name=${encodeURIComponent(name)}&role=${role}${callee ? `&callee=${encodeURIComponent(callee)}` : ""}${look ? "&look=1" : ""}`;

/** The call going on right now (someone is in its room), if any: lets more people join it (group call). */
export async function activeCall(env: Env): Promise<{ callId: string; room: string; grandpaIn: boolean; names: string[] } | null> {
  const { results } = await env.DB.prepare(
    "SELECT id,room FROM calls WHERE status IN ('ringing','answered') AND created_at > ?1 ORDER BY created_at DESC LIMIT 3",
  )
    .bind(Date.now() - 3 * 3600_000)
    .all<{ id: string; room: string }>();
  for (const c of results) {
    const r = await env.CALL_ROOM.get(env.CALL_ROOM.idFromName(c.room)).fetch(`https://room/${c.room}/count`);
    const j = (await r.json()) as { count: number; grandpaIn: boolean; names: string[] };
    if (j.count > 0) return { callId: c.id, room: c.room, grandpaIn: j.grandpaIn, names: j.names };
  }
  return null;
}

/**
 * Grandpa → family member(s). contactId "all" = everyone in the family (group call). If a call is already going
 * on, the person is invited into it instead (group call). Notifies them on Telegram with a join link.
 */
export async function createOutgoingCall(env: Env, origin: string, contactId: string) {
  const { results: all } = await env.DB.prepare("SELECT id,name,telegram_chat_id FROM contacts WHERE telegram_chat_id IS NOT NULL").all<{
    id: string;
    name: string;
    telegram_chat_id: string | null;
  }>();
  const targets =
    contactId === "all"
      ? all
      : [
          await env.DB.prepare("SELECT id,name,telegram_chat_id FROM contacts WHERE id=?1")
            .bind(contactId)
            .first<{ id: string; name: string; telegram_chat_id: string | null }>(),
        ].filter((c): c is { id: string; name: string; telegram_chat_id: string | null } => !!c);
  if (!targets.length) throw new HttpError(404, contactId === "all" ? "no family member on Telegram yet" : "unknown contact");
  const s = settings(env);
  const live = await activeCall(env).catch(() => null);
  const room = live?.room ?? newId("room");
  const callId = live?.callId ?? newId("call");
  const contactName = contactId === "all" ? "la famille" : targets[0].name;
  if (!live)
    await env.DB.prepare("INSERT INTO calls(id,room,direction,contact_name,status,created_at) VALUES(?1,?2,'outgoing',?3,'ringing',?4)")
      .bind(callId, room, contactName, Date.now())
      .run();
  const group = contactId === "all" || !!live;
  await Promise.all(
    targets.map((c) =>
      sendTelegram(
        env,
        c.telegram_chat_id!,
        `📞 ${s.grandpaName} vous appelle${group ? " (appel de groupe)" : ""} ! Touchez le bouton pour rejoindre l'appel vidéo.`,
        { text: "📹 Rejoindre l'appel", url: roomUrl(origin, room, c.name, "family") },
      ),
    ),
  );
  return { callId, contactName, roomUrl: roomUrl(origin, room, s.grandpaName, "grandpa", contactName), joinedLive: !!live && live.grandpaIn };
}

/** Nobody answered grandpa's call (reported by his call page after 60 s): tell them they missed it. */
export async function callMissed(env: Env, room: string) {
  const call = await env.DB.prepare("SELECT id,contact_name,status,direction FROM calls WHERE room=?1").bind(room).first<{
    id: string;
    contact_name: string | null;
    status: string;
    direction: string;
  }>();
  if (!call || call.direction !== "outgoing" || call.status !== "ringing") return;
  await env.DB.prepare("UPDATE calls SET status='missed' WHERE id=?1").bind(call.id).run();
  const s = settings(env);
  const { results } = await env.DB.prepare(
    call.contact_name === "la famille"
      ? "SELECT telegram_chat_id AS c FROM contacts WHERE telegram_chat_id IS NOT NULL"
      : "SELECT telegram_chat_id AS c FROM contacts WHERE telegram_chat_id IS NOT NULL AND name=?1",
  )
    .bind(...(call.contact_name === "la famille" ? [] : [call.contact_name ?? ""]))
    .all<{ c: string }>();
  await Promise.all(results.map((r) => sendTelegram(env, r.c, `📵 ${s.grandpaName} a essayé de vous appeler. Envoyez /call pour le rappeler.`)));
}

/** Family member → grandpa. Rings the Portal via a state event. If a call is going on, joins it (group call). */
export async function createIncomingCall(env: Env, origin: string, fromName: string) {
  const s = settings(env);
  const live = await activeCall(env).catch(() => null);
  if (live) return { callId: live.callId, familyUrl: roomUrl(origin, live.room, fromName, "family"), joining: live.names };
  const room = newId("room");
  const callId = newId("call");
  const grandpaUrl = roomUrl(origin, room, s.grandpaName, "grandpa");
  await env.DB.batch([
    env.DB.prepare("INSERT INTO calls(id,room,direction,contact_name,status,created_at) VALUES(?1,?2,'incoming',?3,'ringing',?4)").bind(
      callId,
      room,
      fromName,
      Date.now(),
    ),
    env.DB.prepare("INSERT INTO events(id,type,payload,created_at) VALUES(?1,'incoming_call',?2,?3)").bind(
      newId("ev"),
      JSON.stringify({ callId, from: fromName, roomUrl: grandpaUrl }),
      Date.now(),
    ),
  ]);
  return { callId, familyUrl: roomUrl(origin, room, fromName, "family") };
}

/**
 * "Voir la caméra": a family member worried about grandpa opens the Portal's camera without him having to answer.
 * The Portal joins the room by itself, but never silently: it wakes the screen, chimes, and shows
 * "👁 <name> regarde" with a big button to stop. The family member starts with mic and camera off (they can talk).
 * Every look is written to the alerts log. Can be switched off with the setting lookIn.
 */
export async function createLookIn(env: Env, origin: string, fromName: string) {
  const s = settings(env);
  if (!s.lookIn) throw new HttpError(403, `La caméra à distance est désactivée sur le Portal de ${s.grandpaName}.`);
  const hb = await env.DB.prepare("SELECT value FROM kv WHERE key='heartbeat'").first<{ value: string }>();
  const seen = hb ? Number((JSON.parse(hb.value) as { at?: number }).at ?? 0) : 0;
  if (seen && Date.now() - seen > 12 * 60_000) throw new HttpError(503, `Le Portal de ${s.grandpaName} ne répond pas (hors ligne depuis ${Math.round((Date.now() - seen) / 60_000)} min).`);
  const live = await activeCall(env).catch(() => null);
  if (live) return { callId: live.callId, familyUrl: roomUrl(origin, live.room, fromName, "family"), busy: live.names };
  const room = newId("room");
  const callId = newId("call");
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO calls(id,room,direction,contact_name,status,created_at) VALUES(?1,?2,'incoming',?3,'answered',?4)").bind(callId, room, `👁 ${fromName}`, now),
    env.DB.prepare("INSERT INTO events(id,type,payload,created_at) VALUES(?1,'look_in',?2,?3)").bind(
      newId("ev"),
      JSON.stringify({ callId, from: fromName, roomUrl: roomUrl(origin, room, s.grandpaName, "grandpa") }),
      now,
    ),
    env.DB.prepare("INSERT INTO alerts(id,level,text,created_at) VALUES(?1,'info',?2,?3)").bind(newId("al"), `${fromName} a regardé la caméra du Portal à distance.`, now),
  ]);
  return { callId, familyUrl: roomUrl(origin, room, fromName, "family", undefined, true), busy: null };
}

export async function setCallStatus(env: Env, callId: string, status: string) {
  if (!["answered", "declined", "ended"].includes(status)) throw new HttpError(400, "bad status");
  await env.DB.prepare("UPDATE calls SET status=?1 WHERE id=?2").bind(status, callId).run();
}

export async function iceServers(env: Env): Promise<RTCIceServerLike[]> {
  const stun: RTCIceServerLike[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
  if (!env.TURN_KEY_ID || !env.TURN_API_TOKEN) return stun;
  const headers = { authorization: `Bearer ${env.TURN_API_TOKEN}`, "content-type": "application/json" };
  const base = `https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials`;
  // Two Cloudflare endpoints exist: generate-ice-servers (array) and the older generate (single object).
  for (const path of ["generate-ice-servers", "generate"]) {
    try {
      const res = await fetch(`${base}/${path}`, { method: "POST", headers, body: JSON.stringify({ ttl: 86400 }) });
      if (!res.ok) {
        console.error("TURN", path, res.status, (await res.text()).slice(0, 200));
        continue;
      }
      const data = (await res.json()) as { iceServers: RTCIceServerLike | RTCIceServerLike[] };
      const list = Array.isArray(data.iceServers) ? data.iceServers : [data.iceServers];
      return [...stun, ...list];
    } catch (e) {
      console.error("TURN credentials failed", path, e);
    }
  }
  return stun;
}

interface RTCIceServerLike {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/**
 * Signaling relay for a small group call (mesh, up to MAX_PEERS). WebSocket hibernation: idle rooms cost nothing.
 * Server → client: {type:"welcome", id, peers:[{id,name}]}, {type:"peer-joined", id, name}, {type:"peer-left", id}.
 * Client → server: {type:"offer"|"answer"|"ice"|"bye", to?, ...}; the server stamps `from` and forwards it to `to`
 * (or to everyone when `to` is missing). GET …/count returns the number of people in the room.
 */
const MAX_PEERS = 6;
export class CallRoom extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.endsWith("/count")) {
      const people = this.ctx.getWebSockets().map((w) => w.deserializeAttachment() as { name: string; role: string });
      return Response.json({ count: people.length, grandpaIn: people.some((p) => p.role === "grandpa"), names: people.map((p) => p.name) });
    }
    if (req.headers.get("upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const existing = this.ctx.getWebSockets();
    if (existing.length >= MAX_PEERS) return new Response("room full", { status: 409 });
    const id = crypto.randomUUID().slice(0, 8);
    const name = (url.searchParams.get("name") || "").slice(0, 40);
    const role = url.searchParams.get("role") === "grandpa" ? "grandpa" : "family";
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ id, name, role });
    const peers = existing.map((w) => w.deserializeAttachment() as { id: string; name: string });
    pair[1].send(JSON.stringify({ type: "welcome", id, peers }));
    for (const ws of existing) ws.send(JSON.stringify({ type: "peer-joined", id, name }));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string" || message.length > 64_000) return;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(message);
    } catch {
      return;
    }
    const me = ws.deserializeAttachment() as { id: string };
    const out = JSON.stringify({ ...m, from: me.id });
    for (const other of this.ctx.getWebSockets()) {
      if (other === ws) continue;
      if (m.to && (other.deserializeAttachment() as { id: string }).id !== m.to) continue;
      other.send(out);
    }
  }

  async webSocketClose(ws: WebSocket) {
    const me = ws.deserializeAttachment() as { id: string } | null;
    for (const other of this.ctx.getWebSockets()) if (other !== ws) other.send(JSON.stringify({ type: "peer-left", id: me?.id }));
  }
}
