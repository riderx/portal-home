// Hosted homes (openportal.store): every family gets its own isolated storage, tokens and Anthropic key.
//
// Home #1 ("default", grandpa's Portal) keeps using the main D1 database, the R2 bucket root and the
// Worker secrets — nothing changes for it. Every other home gets:
//   • its own SQLite Durable Object (HomeStore) with the same schema, reached through a D1-compatible
//     shim, so all existing code (env.DB.prepare(...).bind(...).all()) runs unchanged;
//   • its own R2 prefix (homes/<id>/…) through a prefixed bucket;
//   • its own device/admin/bridge tokens (only SHA-256 hashes are stored) and family join code;
//   • its own Anthropic API key, encrypted with AES-GCM (key derived from SIGNING_KEY).
import Anthropic from "@anthropic-ai/sdk";
import { DurableObject } from "cloudflare:workers";
import schema from "../schema.sql";
import type { Env } from "./env";
import { HttpError } from "./util";

// ---------- per-home SQLite storage ----------

type Mode = "all" | "first" | "run";
interface Q {
  sql: string;
  params: unknown[];
  mode: Mode;
}

export class HomeStore extends DurableObject {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      // Idempotent: CREATE … IF NOT EXISTS for every table (same schema as the main D1).
      for (const stmt of schema.split(/;\s*(?:\n|$)/)) {
        const sql = stmt.replace(/--.*$/gm, "").trim();
        if (sql) this.ctx.storage.sql.exec(sql);
      }
      // Columns added after a home was created (CREATE IF NOT EXISTS does not add them).
      for (const alter of ["ALTER TABLE photos ADD COLUMN archived_at INTEGER"]) {
        try {
          this.ctx.storage.sql.exec(alter);
        } catch {
          /* already there */
        }
      }
    });
  }

  private one(q: Q) {
    const cur = this.ctx.storage.sql.exec(q.sql, ...(q.params as (string | number | null)[]));
    const rows = cur.toArray() as Record<string, unknown>[];
    const changes = cur.rowsWritten;
    if (q.mode === "first") return rows[0] ?? null;
    if (q.mode === "all") return { results: rows, success: true, meta: { changes } };
    return { results: [], success: true, meta: { changes } };
  }

  query(q: Q) {
    return this.one(q);
  }

  batch(list: Q[]) {
    return this.ctx.storage.transactionSync(() => list.map((q) => this.one(q)));
  }
}

/** D1-compatible statement backed by a HomeStore (only what the hub uses: bind/first/all/run + batch). */
class ShimStatement {
  constructor(
    private stub: DurableObjectStub<HomeStore>,
    readonly sql: string,
    readonly params: unknown[] = [],
  ) {}
  bind(...params: unknown[]) {
    return new ShimStatement(this.stub, this.sql, params.map((p) => (p === undefined ? null : p)));
  }
  async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
    const row = (await this.stub.query({ sql: this.sql, params: this.params, mode: "first" })) as Record<string, unknown> | null;
    if (!row) return null;
    return (col ? row[col] : row) as T;
  }
  async all<T = Record<string, unknown>>() {
    return (await this.stub.query({ sql: this.sql, params: this.params, mode: "all" })) as unknown as D1Result<T>;
  }
  async run() {
    return (await this.stub.query({ sql: this.sql, params: this.params, mode: "run" })) as unknown as D1Result;
  }
  toQ(): Q {
    return { sql: this.sql, params: this.params, mode: "all" };
  }
}

function homeDb(stub: DurableObjectStub<HomeStore>): D1Database {
  return {
    prepare: (sql: string) => new ShimStatement(stub, sql),
    batch: async (stmts: ShimStatement[]) => (await stub.batch(stmts.map((s) => s.toQ()))) as unknown,
  } as unknown as D1Database;
}

/** R2 bucket view under homes/<id>/ (get/put/delete/list/head — what the hub uses). */
function prefixedBucket(bucket: R2Bucket, prefix: string): R2Bucket {
  const k = (key: string) => prefix + key;
  return {
    get: (key: string, opts?: R2GetOptions) => bucket.get(k(key), opts),
    head: (key: string) => bucket.head(k(key)),
    put: (key: string, value: unknown, opts?: R2PutOptions) => bucket.put(k(key), value as ReadableStream, opts),
    delete: (keys: string | string[]) => bucket.delete(Array.isArray(keys) ? keys.map(k) : k(keys)),
    list: async (opts?: R2ListOptions) => {
      const res = await bucket.list({ ...opts, prefix: prefix + (opts?.prefix ?? "") });
      return { ...res, objects: res.objects.map((o) => Object.assign(o, { key: o.key.slice(prefix.length) })) } as R2Objects;
    },
  } as unknown as R2Bucket;
}

// ---------- tokens & secrets ----------

const enc = new TextEncoder();
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function randomToken(bytes = 24) {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** Family join code: 8 easy characters (no 0/O/1/I), shown on the Portal and in the QR. */
function joinCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => A[b % A.length]).join("");
}

export async function sha256(s: string) {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
}

async function aesKey(env: Env) {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`${env.SIGNING_KEY}:home-secrets:v1`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptSecret(env: Env, plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), enc.encode(plain)));
  return `${b64url(iv)}.${b64url(ct)}`;
}

export async function decryptSecret(env: Env, stored: string) {
  const [iv, ct] = stored.split(".").map((p) => Uint8Array.from(atob(p.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await aesKey(env), ct));
}

/** Checks an Anthropic key with a free call (models list). */
export async function checkAnthropicKey(key: string) {
  if (!/^sk-ant-[\w-]{20,}$/.test(key)) return false;
  try {
    await new Anthropic({ apiKey: key, maxRetries: 0, timeout: 15_000 }).models.list({ limit: 1 });
    return true;
  } catch {
    return false;
  }
}

// ---------- resolving which home a request belongs to ----------

export interface HomeRow {
  id: string;
  name: string;
  email: string;
  language: string;
  join_code: string;
  anthropic_key_enc: string;
}

// Caches who a token belongs to (never the Env: Durable Object stubs can't be reused across requests).
const homeCache = new Map<string, { at: number; home: HomeRow & { role: "device" | "admin" | "bridge" } }>();

/** The Env a home's code runs with: its storage, its tokens, its Anthropic key. */
async function envForHome(env: Env, home: HomeRow, presented: Partial<Record<"device" | "admin" | "bridge", string>>): Promise<Env> {
  const stub = env.HOME_STORE.get(env.HOME_STORE.idFromName(home.id));
  // Tokens a home did not present get an unguessable value, so requireX() only accepts the one that matched.
  const nope = () => `x-${randomToken(32)}`;
  return {
    ...env,
    HOME_ID: home.id,
    DB: homeDb(stub),
    PHOTOS: prefixedBucket(env.PHOTOS, `homes/${home.id}/`),
    DEVICE_TOKEN: presented.device ?? nope(),
    ADMIN_TOKEN: presented.admin ?? nope(),
    BRIDGE_TOKEN: presented.bridge ?? nope(),
    FAMILY_PASSCODE: home.join_code,
    ANTHROPIC_API_KEY: await decryptSecret(env, home.anthropic_key_enc),
    GEMINI_API_KEY: "", // grandpa's key is not shared with other families (live voice → classic voice)
    GRANDPA_NAME: home.name,
    LANGUAGE: home.language,
    CITY: "",
    LAT: "0",
    LON: "0",
    GOOGLE_ALBUM_URLS: "",
    BRIDGE_URL: "",
  };
}

export async function homeById(env: Env, id: string): Promise<HomeRow | null> {
  return env.DB.prepare("SELECT id,name,email,language,join_code,anthropic_key_enc FROM homes WHERE id=?1").bind(id).first<HomeRow>();
}

export async function envForHomeId(env: Env, id: string): Promise<Env | null> {
  if (!id || id === "default") return env;
  const home = await homeById(env, id);
  return home ? envForHome(env, home, {}) : null;
}

/**
 * Picks the Env for a request: the default home (grandpa) unless the bearer token, family passcode or
 * signed-media `h=` parameter belongs to a hosted home. Unknown credentials fall through to the default
 * Env, where the usual require*() checks reject them.
 */
export async function resolveEnv(req: Request, env: Env, url: URL): Promise<Env> {
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (bearer && bearer !== env.DEVICE_TOKEN && bearer !== env.ADMIN_TOKEN && bearer !== env.BRIDGE_TOKEN) {
    const cached = homeCache.get(bearer);
    if (cached && Date.now() - cached.at < 60_000) return envForHome(env, cached.home, { [cached.home.role]: bearer });
    const h = await sha256(bearer);
    const home = await env.DB.prepare(
      "SELECT id,name,email,language,join_code,anthropic_key_enc, CASE WHEN device_hash=?1 THEN 'device' WHEN admin_hash=?1 THEN 'admin' ELSE 'bridge' END AS role FROM homes WHERE device_hash=?1 OR admin_hash=?1 OR bridge_hash=?1",
    )
      .bind(h)
      .first<HomeRow & { role: "device" | "admin" | "bridge" }>();
    if (home) {
      homeCache.set(bearer, { at: Date.now(), home });
      return envForHome(env, home, { [home.role]: bearer });
    }
    return env;
  }
  const pass = req.headers.get("x-family-passcode");
  if (pass && pass !== env.FAMILY_PASSCODE) {
    const home = await env.DB.prepare("SELECT id,name,email,language,join_code,anthropic_key_enc FROM homes WHERE join_code=?1")
      .bind(pass.trim().toUpperCase())
      .first<HomeRow>();
    if (home) return envForHome(env, home, {});
  }
  const h = url.searchParams.get("h");
  if (h) return (await envForHomeId(env, h)) ?? env;
  return env;
}

/** Home for a family join code (Telegram /start <code>); "default" for grandpa's passcode. */
export async function homeIdForJoinCode(env: Env, code: string): Promise<string | null> {
  if (code === env.FAMILY_PASSCODE) return "default";
  const row = await env.DB.prepare("SELECT id FROM homes WHERE join_code=?1").bind(code.trim().toUpperCase()).first<{ id: string }>();
  return row?.id ?? null;
}

export async function allHomeIds(env: Env): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT id FROM homes").all<{ id: string }>();
  return results.map((r) => r.id);
}

// ---------- signup ----------

export async function signup(env: Env, body: { name?: string; email?: string; anthropicKey?: string; language?: string }) {
  const name = String(body.name ?? "").trim().slice(0, 40);
  const email = String(body.email ?? "").trim().toLowerCase().slice(0, 120);
  const key = String(body.anthropicKey ?? "").trim();
  const language = body.language === "en" ? "en" : "fr";
  if (!name) throw new HttpError(400, "Indiquez le prénom ou le surnom de la personne.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "Adresse e-mail invalide.");
  // light abuse guard: 5 homes per email
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM homes WHERE email=?1").bind(email).first<{ n: number }>();
  if ((n?.n ?? 0) >= 5) throw new HttpError(400, "Trop de Portals pour cette adresse.");
  if (!(await checkAnthropicKey(key))) throw new HttpError(400, "Cette clé API Anthropic ne fonctionne pas. Vérifiez-la sur console.anthropic.com.");

  const id = `home_${randomToken(9)}`;
  const deviceToken = randomToken();
  const adminToken = randomToken();
  const bridgeToken = randomToken();
  let code = joinCode();
  for (let i = 0; i < 5 && (await env.DB.prepare("SELECT 1 FROM homes WHERE join_code=?1").bind(code).first()); i++) code = joinCode();
  await env.DB.prepare(
    "INSERT INTO homes(id,name,email,language,created_at,device_hash,admin_hash,bridge_hash,join_code,anthropic_key_enc) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
  )
    .bind(id, name, email, language, Date.now(), await sha256(deviceToken), await sha256(adminToken), await sha256(bridgeToken), code, await encryptSecret(env, key))
    .run();
  // The device token is only ever needed by the installer: keep it retrievable for the owner (encrypted).
  await env.DB.prepare("INSERT INTO kv(key,value) VALUES(?1,?2)").bind(`deviceToken:${id}`, await encryptSecret(env, deviceToken)).run();
  return { homeId: id, adminToken, joinCode: code };
}

export async function deviceTokenFor(env: Env, homeId: string) {
  if (homeId === "default" || !homeId) return env.DEVICE_TOKEN;
  const row = await env.DB.prepare("SELECT value FROM kv WHERE key=?1").bind(`deviceToken:${homeId}`).first<{ value: string }>();
  if (!row) throw new HttpError(404, "no device token");
  return decryptSecret(env, row.value);
}

export async function setAnthropicKey(env: Env, homeId: string, key: string) {
  if (!homeId || homeId === "default") throw new HttpError(400, "the default home uses the Worker secret");
  if (!(await checkAnthropicKey(key))) throw new HttpError(400, "Cette clé API Anthropic ne fonctionne pas.");
  await env.DB.prepare("UPDATE homes SET anthropic_key_enc=?1 WHERE id=?2").bind(await encryptSecret(env, key), homeId).run();
  homeCache.clear();
}
