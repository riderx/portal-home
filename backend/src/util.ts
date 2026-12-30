import type { Env } from "./env";

export const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...corsHeaders, ...headers },
  });

export const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, x-family-passcode",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
};

export const html = (body: string, headers: HeadersInit = {}) =>
  new Response(body, { headers: { "content-type": "text/html; charset=utf-8", ...headers } });

const HEAD_ASSETS = [
  '<meta name="theme-color" content="#16120F">',
  '<link rel="icon" href="/favicon.ico" sizes="48x48">',
  '<link rel="icon" type="image/svg+xml" href="/favicon.svg">',
  '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">',
  '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png">',
  '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">',
  '<link rel="manifest" href="/site.webmanifest">',
  '<script defer data-website-id="dfid_Wfdftgrb5FVRQfGrkcMVq" data-domain="openportal.store" src="https://datafa.st/js/script.js"></script>',
].join("\n");

const DEFAULT_SOCIAL_META = [
  '<meta property="og:type" content="website">',
  '<meta property="og:site_name" content="Portal Home">',
  '<meta property="og:image" content="https://openportal.store/og-image.png">',
  '<meta property="og:image:width" content="1200">',
  '<meta property="og:image:height" content="630">',
  '<meta name="twitter:card" content="summary_large_image">',
  '<meta name="twitter:image" content="https://openportal.store/og-image.png">',
].join("\n");

export const publicHtml = (body: string, headers: HeadersInit = {}) => {
  const extra = body.includes('property="og:image"') ? HEAD_ASSETS : `${DEFAULT_SOCIAL_META}\n${HEAD_ASSETS}`;
  return html(body.replace("</head>", `\n${extra}\n</head>`), headers);
};

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function newId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  const s = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${prefix}_${s}`;
}

/** Constant-time string compare. */
export function safeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  if (ea.length !== eb.length) return false;
  let diff = 0;
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i];
  return diff === 0;
}

async function hmac(env: Env, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.SIGNING_KEY || env.DEVICE_TOKEN),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(sig).slice(0, 18)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

/** Signed media link; hosted homes add h=<home> (covered by the signature) so the hub knows whose file it is. */
export async function signedUrl(env: Env, origin: string, path: string): Promise<string> {
  if (env.HOME_ID) return `${origin}${path}?h=${env.HOME_ID}&sig=${await hmac(env, `${env.HOME_ID}:${path}`)}`;
  return `${origin}${path}?sig=${await hmac(env, path)}`;
}

export async function verifySigned(env: Env, path: string, sig: string | null): Promise<boolean> {
  return safeEqual(await hmac(env, env.HOME_ID ? `${env.HOME_ID}:${path}` : path), sig);
}

export function requireDevice(req: Request, env: Env) {
  const auth = req.headers.get("authorization") ?? "";
  if (!safeEqual(auth.replace(/^Bearer\s+/i, ""), env.DEVICE_TOKEN)) throw new HttpError(401, "unauthorized");
}

export function requireFamily(req: Request, env: Env) {
  if (!safeEqual(req.headers.get("x-family-passcode"), env.FAMILY_PASSCODE)) throw new HttpError(401, "wrong passcode");
}

export function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function bumpFeedVersion(env: Env) {
  await env.DB.prepare("INSERT INTO kv(key,value) VALUES('feedVersion',?1) ON CONFLICT(key) DO UPDATE SET value=?1")
    .bind(String(Date.now()))
    .run();
}
