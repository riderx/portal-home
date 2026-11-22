import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";
import { settings } from "./env";
import { sendTelegram } from "./telegram";
import { HttpError, newId } from "./util";

const roomUrl = (origin: string, room: string, name: string, role: "grandpa" | "family") =>
  `${origin}/call/${room}?name=${encodeURIComponent(name)}&role=${role}`;

/** Grandpa → family member. Notifies them on Telegram with a join link. */
export async function createOutgoingCall(env: Env, origin: string, contactId: string) {
  const contact = await env.DB.prepare("SELECT id,name,telegram_chat_id FROM contacts WHERE id=?1")
    .bind(contactId)
    .first<{ id: string; name: string; telegram_chat_id: string | null }>();
  if (!contact) throw new HttpError(404, "unknown contact");
  const s = settings(env);
  const room = newId("room");
  const callId = newId("call");
  await env.DB.prepare("INSERT INTO calls(id,room,direction,contact_name,status,created_at) VALUES(?1,?2,'outgoing',?3,'ringing',?4)")
    .bind(callId, room, contact.name, Date.now())
    .run();
  if (contact.telegram_chat_id) {
    await sendTelegram(
      env,
      contact.telegram_chat_id,
      `📞 ${s.grandpaName} vous appelle ! Touchez le lien pour rejoindre l'appel vidéo :\n${roomUrl(origin, room, contact.name, "family")}`,
    );
  }
  return { callId, contactName: contact.name, roomUrl: roomUrl(origin, room, s.grandpaName, "grandpa") };
}

/** Family member → grandpa. Rings the Portal via a state event. */
export async function createIncomingCall(env: Env, origin: string, fromName: string) {
  const s = settings(env);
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
 * Minimal 1:1 signaling relay. Uses WebSocket hibernation so idle rooms cost nothing.
 * Protocol (JSON): server → {type:"welcome", peers}, {type:"peer-joined"}, {type:"peer-left"};
 * clients relay {type:"offer"|"answer"|"ice"|"bye", ...} which is forwarded to the other peer.
 */
export class CallRoom extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get("upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const existing = this.ctx.getWebSockets();
    if (existing.length >= 2) return new Response("room full", { status: 409 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].send(JSON.stringify({ type: "welcome", peers: existing.length }));
    for (const ws of existing) ws.send(JSON.stringify({ type: "peer-joined" }));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string" || message.length > 64_000) return;
    for (const other of this.ctx.getWebSockets()) if (other !== ws) other.send(message);
  }

  async webSocketClose(ws: WebSocket) {
    for (const other of this.ctx.getWebSockets()) if (other !== ws) other.send(JSON.stringify({ type: "peer-left" }));
  }
}

