/**
 * Installer page ("/installer"): installs Portal Home onto a Meta Portal from Chrome/Edge over WebUSB,
 * using ya-webadb (MIT, https://github.com/yume-chan/ya-webadb) loaded from esm.sh with exact versions.
 * Runs the steps of docs/HOSTED.md in order. Never runs `wm density` / `wm size`.
 * Self-contained; written with String.raw and the inline script contains no backticks or "${".
 */
export function installPage(): string {
  return String.raw`<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Installer sur le Portal — Portal Home</title>
<meta name="robots" content="noindex">
<style>
  :root { color-scheme: dark; --bg:#16120F; --card:#211b16; --card2:#2a221c; --ink:#F3EEE6; --muted:#b5aa9b; --accent:#F29B4B; --accent-ink:#1d140c; --line:#3a3029; --ok:#6fcf8f; --err:#ff8a7a; --warn:#ffd27a; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:18px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
  a { color:var(--accent); }
  main { max-width:760px; margin:0 auto; padding:20px 16px 72px; }
  header.top { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:18px; }
  .brand { display:inline-flex; align-items:center; gap:10px; font-weight:800; color:var(--ink); text-decoration:none; }
  .logo { width:32px; height:32px; border-radius:10px; background:linear-gradient(135deg,#F29B4B,#c9652a); display:grid; place-items:center; color:#1d140c; }
  h1 { font-size:clamp(26px,5.5vw,36px); line-height:1.15; margin:0 0 6px; }
  p.sub { color:var(--muted); margin:0 0 20px; }
  section.card { background:var(--card); border:1px solid var(--line); border-radius:20px; padding:20px; margin-bottom:16px; }
  h2 { font-size:21px; margin:0 0 12px; }
  ol.pre { margin:0; padding-left:24px; } ol.pre li { margin:8px 0; } ol.pre li b { color:var(--ink); }
  .muted { color:var(--muted); }
  .small { font-size:15px; color:var(--muted); }
  code { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; background:var(--bg); border:1px solid var(--line); border-radius:6px; padding:1px 6px; font-size:.9em; }
  button, a.btn { font:inherit; font-weight:700; border:0; border-radius:14px; min-height:56px; padding:14px 20px; background:var(--accent); color:var(--accent-ink); cursor:pointer; display:inline-flex; align-items:center; justify-content:center; text-decoration:none; }
  button.wide, a.btn.wide { width:100%; margin-top:14px; }
  button.secondary, a.btn.secondary { background:var(--card2); color:var(--ink); border:1px solid var(--line); }
  button:disabled { opacity:.55; cursor:not-allowed; }
  button:focus-visible, a:focus-visible { outline:3px solid #fff; outline-offset:3px; }
  .banner { border-radius:16px; padding:16px 18px; margin-bottom:16px; border:1px solid; }
  .banner.err { background:#2c1513; border-color:#6a2c25; color:#ffd5cf; }
  .banner.warn { background:#2b2412; border-color:#6b5520; color:#f8e6b8; }
  .banner.ok { background:#13261a; border-color:#2b6a40; color:#cff3da; }
  .banner h2 { margin:0 0 6px; font-size:20px; color:inherit; }
  .banner p { margin:4px 0; }
  .device { display:flex; align-items:center; gap:14px; }
  .device .ico { width:48px; height:48px; border-radius:12px; background:var(--card2); display:grid; place-items:center; font-size:26px; flex:none; }
  .device .name { font-size:22px; font-weight:700; }
  ul.steps { list-style:none; padding:0; margin:0; }
  ul.steps li { display:flex; gap:14px; padding:12px 0; border-bottom:1px solid var(--line); align-items:flex-start; }
  ul.steps li:last-child { border-bottom:0; }
  .mark { width:34px; height:34px; border-radius:50%; flex:none; display:grid; place-items:center; font-weight:800; background:var(--card2); border:1px solid var(--line); color:var(--muted); font-size:17px; }
  li.run .mark { border-color:var(--accent); color:var(--accent); animation:pulse 1.2s ease-in-out infinite; }
  li.ok .mark { background:#1d3a26; border-color:#2b6a40; color:var(--ok); }
  li.warn .mark { background:#3a3016; border-color:#6b5520; color:var(--warn); }
  li.fail .mark { background:#3a1c18; border-color:#6a2c25; color:var(--err); }
  @keyframes pulse { 50% { opacity:.45; } }
  @media (prefers-reduced-motion: reduce) { li.run .mark { animation:none; } }
  .stext { flex:1; min-width:0; }
  .stext .t { font-weight:700; }
  .stext .d { color:var(--muted); font-size:15px; word-break:break-word; white-space:pre-wrap; }
  li.fail .stext .d { color:#ffc2b8; }
  progress { width:100%; height:10px; margin-top:6px; accent-color:var(--accent); }
  .row { display:flex; gap:10px; flex-wrap:wrap; } .row > * { flex:1 1 220px; }
  details { margin-top:10px; } summary { cursor:pointer; color:var(--accent); font-weight:600; min-height:40px; display:flex; align-items:center; }
  pre.log { background:#0d0b09; border:1px solid var(--line); border-radius:12px; padding:12px; font-size:13px; max-height:280px; overflow:auto; white-space:pre-wrap; word-break:break-word; color:#d9cfc1; margin:8px 0 0; }
  .done { text-align:center; }
  .done .big { font-size:clamp(26px,5vw,34px); font-weight:800; margin:8px 0; }
  .spinner { width:42px; height:42px; border-radius:50%; border:4px solid var(--line); border-top-color:var(--accent); margin:10px auto; animation:spin 1s linear infinite; }
  @keyframes spin { to { transform:rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spinner { animation-duration:3s; } }
  [hidden] { display:none !important; }
</style></head>
<body><main>
<header class="top">
  <a class="brand" href="/"><span class="logo" aria-hidden="true">☀</span>Portal Home</a>
  <a href="/compte">Mon compte</a>
</header>

<h1>Installer sur le Portal</h1>
<p class="sub">Environ 5 minutes. Le Portal reste branché à l'ordinateur pendant l'installation.</p>

<div id="noUsb" class="banner err" hidden>
  <h2>Ce navigateur ne peut pas parler au Portal</h2>
  <p>L'installation utilise WebUSB, disponible uniquement dans <b>Google Chrome</b> ou <b>Microsoft Edge</b> sur un ordinateur (Windows, Mac, Linux ou Chromebook). Firefox, Safari et les téléphones ne le permettent pas.</p>
  <p>Ouvrez cette page dans Chrome ou Edge : <code id="hereUrl"></code></p>
</div>

<div id="noToken" class="banner warn" hidden>
  <h2>Connectez-vous d'abord</h2>
  <p>L'installation a besoin du code administrateur de votre compte.</p>
  <p><a class="btn" href="/compte" style="margin-top:8px">Aller à mon compte</a> &nbsp; <a href="/inscription">ou créer un compte</a></p>
</div>

<div id="cfgErr" class="banner err" hidden><h2>Configuration indisponible</h2><p id="cfgErrText"></p><button type="button" class="secondary" id="cfgRetry">Réessayer</button></div>

<section class="card" id="preCard" aria-labelledby="hPre">
  <h2 id="hPre">Avant de commencer</h2>
  <ol class="pre">
    <li>Sur le Portal, activez le débogage : <b>Réglages → Debug → ADB Enabled</b>.</li>
    <li>Branchez le Portal à l'ordinateur avec un <b>câble USB‑C de données</b> (un câble « charge seule » ne marche pas). Laissez le Portal branché sur secteur.</li>
    <li>Utilisez <b>Chrome</b> ou <b>Edge</b> sur l'ordinateur.</li>
    <li>Quand le Portal affiche <b>« Autoriser le débogage USB ? »</b>, cochez « Toujours autoriser » et appuyez sur <b>Autoriser</b>.</li>
    <li>Si vous utilisez déjà <code>adb</code> sur cet ordinateur (Android Studio, scrcpy…), arrêtez-le avec <code>adb kill-server</code> : il bloque l'accès USB. Fermez aussi les autres onglets d'outils ADB.</li>
  </ol>
  <details><summary>Le Portal n'apparaît pas dans la liste ?</summary>
    <ul class="small">
      <li>Essayez un autre câble ou un autre port USB (de préférence directement sur l'ordinateur).</li>
      <li>Vérifiez que « ADB Enabled » est bien activé, puis débranchez et rebranchez.</li>
      <li>Sous Windows, si besoin, installez le <a href="https://developer.android.com/studio/run/win-usb" target="_blank" rel="noopener">pilote USB Google</a>.</li>
      <li>Sous Linux, une règle udev peut être nécessaire pour accéder au périphérique.</li>
    </ul>
  </details>
  <button type="button" class="wide" id="connectBtn" disabled>Connecter le Portal</button>
  <div class="small" id="connectMsg" role="status" aria-live="polite" style="margin-top:10px"></div>
</section>

<section class="card" id="deviceCard" hidden aria-labelledby="hDev">
  <h2 id="hDev">Appareil connecté</h2>
  <div class="device"><span class="ico" aria-hidden="true">🖥</span><div><div class="name" id="devName">—</div><div class="small" id="devSub"></div></div></div>
  <div id="devWarn" class="banner warn" style="margin:14px 0 0" hidden><p>Cet appareil ne ressemble pas à un Meta Portal. Portal Home est conçu uniquement pour les Portal ; continuez seulement si vous êtes sûr.</p></div>
  <button type="button" class="wide" id="startBtn">Installer Portal Home</button>
</section>

<section class="card" id="stepsCard" hidden aria-labelledby="hSteps">
  <h2 id="hSteps">Installation</h2>
  <ul class="steps" id="steps"></ul>
  <div id="failBox" class="banner err" style="margin:14px 0 0" hidden role="alert">
    <p id="failText"></p>
    <div class="row" style="margin-top:10px">
      <button type="button" id="retryBtn">Réessayer</button>
      <button type="button" class="secondary" id="reconnectBtn" hidden>Reconnecter le Portal</button>
      <button type="button" class="secondary" id="restoreBtn" hidden>Remettre l'écran Meta</button>
    </div>
    <p class="small" id="restoreMsg" aria-live="polite"></p>
  </div>
  <details><summary>Journal technique</summary><pre class="log" id="log"></pre></details>
</section>

<section class="card done" id="doneCard" hidden aria-live="polite">
  <div class="big">Installation terminée ✓</div>
  <p><b>Débranchez le câble.</b> Le Portal se met à jour tout seul.</p>
  <div id="waiting"><div class="spinner" aria-hidden="true"></div><p class="muted" id="waitText">En attente du premier signal du Portal…</p></div>
  <div id="online" class="banner ok" hidden><h2>Portal en ligne ✓</h2><p id="onlineText"></p></div>
  <div class="row" style="margin-top:12px"><a class="btn" href="/compte">Aller à mon compte</a></div>
</section>

<script type="module">
const $ = (id) => document.getElementById(id);
const TOKEN_KEY = "ph.adminToken";
const LIBS = {
  adb: "https://esm.sh/@yume-chan/adb@2.6.4?deps=@yume-chan/stream-extra@2.6.1,@yume-chan/struct@2.3.2",
  webusb: "https://esm.sh/@yume-chan/adb-daemon-webusb@2.3.2?deps=@yume-chan/adb@2.6.4,@yume-chan/stream-extra@2.6.1,@yume-chan/struct@2.3.2",
  cred: "https://esm.sh/@yume-chan/adb-credential-web@2.1.0?deps=@yume-chan/adb@2.6.4,@yume-chan/stream-extra@2.6.1,@yume-chan/struct@2.3.2",
};
const APP = "app.portalhome";
const UPDATER = "app.portalhome.updater";
const PKG_RE = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)+$/;

let token = "";
try { token = localStorage.getItem(TOKEN_KEY) || ""; } catch (e) {}
let cfg = null;
let lib = null;
let adb = null;
let connected = false;
let steps = [];
let nextStep = 0;
let running = false;
let debloatTouched = false;

/* ---------- helpers ---------- */
const logEl = $("log");
function log(line) { logEl.textContent += "[" + new Date().toLocaleTimeString("fr-FR") + "] " + line + "\n"; logEl.scrollTop = logEl.scrollHeight; }
function errText(e) {
  if (!e) return "Erreur inconnue";
  if (e.name === "NotFoundError") return "Aucun appareil choisi.";
  return (e.message || String(e)).slice(0, 600);
}
const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

async function api(path) {
  const r = await fetch(path, { headers: { authorization: "Bearer " + token }, cache: "no-store" });
  if (r.status === 401 || r.status === 403) { const e = new Error("Code administrateur refusé. Reconnectez-vous depuis « Mon compte »."); e.auth = true; throw e; }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ("Erreur " + r.status));
  return data;
}

/** Runs a shell command on the Portal. Returns { out, code } (code = exit status). */
async function sh(cmd) {
  if (!adb || !connected) throw new Error("Le Portal n'est plus connecté.");
  log("$ " + cmd.replace(/(deviceToken )'[^']*'/, "$1'•••'"));
  let out, code;
  const shellProto = adb.subprocess.shellProtocol;
  if (shellProto) {
    const r = await shellProto.spawnWaitText(cmd);
    out = ((r.stdout || "") + (r.stderr || "")).trim();
    code = r.exitCode;
  } else {
    const raw = await adb.subprocess.noneProtocol.spawnWaitText(cmd + "; echo __PH_EXIT=$?");
    const m = raw.match(/__PH_EXIT=(\d+)\s*$/);
    code = m ? Number(m[1]) : -1;
    out = raw.replace(/__PH_EXIT=\d+\s*$/, "").trim();
  }
  if (out) log(out.slice(0, 2000));
  if (code !== 0) log("(code " + code + ")");
  return { out, code };
}
async function shOk(cmd, okTest) {
  const r = await sh(cmd);
  const bad = /Exception|^Error|\nError|Failure|Unknown|not found|denied/i.test(r.out);
  const ok = okTest ? okTest(r) : (r.code === 0 && !bad);
  if (!ok) throw new Error((r.out || ("code de sortie " + r.code)).slice(0, 400));
  return r;
}

/* ---------- environment checks ---------- */
$("hereUrl").textContent = location.href;
const hasUsb = !!(navigator.usb && window.isSecureContext);
if (!hasUsb) { $("noUsb").hidden = false; $("connectBtn").hidden = true; }
if (!token) { $("noToken").hidden = false; $("connectBtn").disabled = true; }

async function loadConfig() {
  $("cfgErr").hidden = true;
  try {
    const c = await api("/api/admin/install-config");
    if (!c || !c.hubUrl || !c.deviceToken || !c.apks || !c.apks.app || !c.apks.updater) throw new Error("Réponse incomplète du serveur.");
    c.steps = c.steps || {};
    cfg = c;
    if (hasUsb) $("connectBtn").disabled = false;
    return true;
  } catch (e) {
    cfg = null;
    if (e.auth) { $("noToken").hidden = false; }
    else { $("cfgErrText").textContent = errText(e); $("cfgErr").hidden = false; }
    $("connectBtn").disabled = true;
    return false;
  }
}
$("cfgRetry").onclick = loadConfig;
if (token) loadConfig();

async function loadLibs() {
  if (lib) return lib;
  $("connectMsg").textContent = "Chargement des outils d'installation…";
  const [a, w, c] = await Promise.all([import(LIBS.adb), import(LIBS.webusb), import(LIBS.cred)]);
  if (!a.Adb || !a.AdbDaemonTransport || !w.AdbDaemonWebUsbDeviceManager || !c.default) throw new Error("Bibliothèque ADB incompatible.");
  lib = { Adb: a.Adb, AdbDaemonTransport: a.AdbDaemonTransport, Manager: w.AdbDaemonWebUsbDeviceManager, Device: w.AdbDaemonWebUsbDevice, CredentialStore: c.default };
  return lib;
}

/* ---------- connection ---------- */
async function connect() {
  const L = await loadLibs();
  const manager = L.Manager.BROWSER;
  if (!manager) throw new Error("WebUSB n'est pas disponible dans ce navigateur.");
  $("connectMsg").textContent = "Choisissez le Portal dans la fenêtre du navigateur, puis « Connexion ».";
  const device = await manager.requestDevice();
  if (!device) throw new Error("Aucun appareil choisi. Le Portal n'apparaît pas ? Voir l'aide ci-dessus.");
  let connection;
  try {
    connection = await device.connect();
  } catch (e) {
    const busy = (L.Device && L.Device.DeviceBusyError && e instanceof L.Device.DeviceBusyError) || (e && e.name === "NetworkError");
    if (busy) throw new Error("Le Portal est déjà utilisé par un autre programme. Lancez « adb kill-server » dans un terminal, fermez les autres onglets ADB, débranchez et rebranchez le câble, puis réessayez.");
    throw e;
  }
  $("connectMsg").textContent = "Regardez l'écran du Portal : appuyez sur « Autoriser » (cochez « Toujours autoriser »). Rien ne s'affiche ? Débranchez et rebranchez le câble.";
  const credentialStore = new L.CredentialStore("Portal Home");
  const transport = await L.AdbDaemonTransport.authenticate({ serial: device.serial, connection, credentialStore });
  adb = new L.Adb(transport);
  connected = true;
  log("Connecté : " + device.serial + " (" + device.name + ")");
  adb.disconnected.then(() => {
    connected = false;
    log("Portal déconnecté.");
    if (running) return;
    if (!$("doneCard").hidden) return;
    $("connectMsg").textContent = "Le Portal a été déconnecté.";
  }, () => { connected = false; });
  return device;
}

async function describeDevice() {
  const [model, manuf, release] = await Promise.all([
    adb.getProp("ro.product.model"), adb.getProp("ro.product.manufacturer"), adb.getProp("ro.build.version.release"),
  ]);
  $("devName").textContent = model || "Appareil inconnu";
  $("devSub").textContent = [manuf, release ? "Android " + release : ""].filter(Boolean).join(" · ");
  const looksPortal = /portal|aloha|facebook|meta/i.test(model + " " + manuf);
  $("devWarn").hidden = looksPortal;
  log("Modèle : " + model + " / " + manuf + " / Android " + release);
}

$("connectBtn").onclick = async () => {
  const btn = $("connectBtn");
  btn.disabled = true;
  try {
    if (!cfg && !(await loadConfig())) return;
    await connect();
    await describeDevice();
    $("connectMsg").textContent = "Portal connecté ✓";
    $("deviceCard").hidden = false;
    $("startBtn").focus();
  } catch (e) {
    $("connectMsg").textContent = errText(e);
    log("Connexion : " + errText(e));
  } finally {
    btn.disabled = !cfg;
  }
};

/* ---------- APK download + install ---------- */
async function download(url, onProgress) {
  const sameOrigin = new URL(url, location.href).origin === location.origin;
  const r = await fetch(url, sameOrigin ? { headers: { authorization: "Bearer " + token }, cache: "no-store" } : { cache: "no-store" });
  if (!r.ok) throw new Error("Téléchargement impossible (" + r.status + ").");
  const total = Number(r.headers.get("content-length")) || 0;
  if (!r.body) { const b = new Uint8Array(await r.arrayBuffer()); onProgress(1); return b; }
  const reader = r.body.getReader();
  const chunks = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    onProgress(total ? got / total : NaN, got);
  }
  const out = new Uint8Array(got); let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  if (out.length < 1000 || out[0] !== 0x50 || out[1] !== 0x4b) throw new Error("Le fichier téléchargé n'est pas un APK valide.");
  return out;
}

async function installApk(url, name, ui) {
  ui.detail("Téléchargement…");
  const bytes = await download(url, (p, got) => {
    if (!isNaN(p)) ui.progress(p);
    ui.detail("Téléchargement… " + (got ? (got / 1048576).toFixed(1) + " Mo" : ""));
  });
  log(name + " : " + bytes.length + " octets téléchargés");
  const remote = "/data/local/tmp/portalhome-" + name + ".apk";
  ui.detail("Envoi sur le Portal… (" + (bytes.length / 1048576).toFixed(1) + " Mo)");
  ui.progress(NaN);
  const sync = await adb.sync();
  try {
    const file = new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } });
    await sync.write({ filename: remote, file, permission: 0o644 });
  } finally {
    await sync.dispose().catch(() => {});
  }
  ui.detail("Installation…");
  const r = await sh("pm install -r -g " + q(remote));
  await sh("rm -f " + q(remote)).catch(() => {});
  if (!/Success/.test(r.out)) {
    let hint = "";
    if (/INSTALL_FAILED_UPDATE_INCOMPATIBLE/.test(r.out)) hint = "\nUne ancienne version signée différemment est installée. Désinstallez-la (pm uninstall " + (name === "app" ? APP : UPDATER) + ") puis réessayez.";
    else if (/INSTALL_FAILED_VERSION_DOWNGRADE/.test(r.out)) hint = "\nUne version plus récente est déjà installée.";
    else if (/INSUFFICIENT_STORAGE/.test(r.out)) hint = "\nPlus assez d'espace sur le Portal.";
    throw new Error((r.out || "Échec de l'installation").slice(0, 400) + hint);
  }
  ui.progress(1);
}

/* ---------- steps (docs/HOSTED.md, in order) ---------- */
function buildSteps() {
  const uninstall = (cfg.steps.debloatUninstall || []).filter((p) => PKG_RE.test(p));
  const disable = (cfg.steps.debloatDisable || []).filter((p) => PKG_RE.test(p));
  return [
    { title: "Préparer le Portal", critical: false, run: async () => { await shOk("settings put global package_verifier_enable 0"); } },
    { title: "Retirer les applications Meta inutiles", critical: false, run: async (ui) => {
      debloatTouched = true;
      const problems = [];
      let n = 0; const total = uninstall.length + disable.length;
      for (const p of uninstall) {
        ui.detail(p); ui.progress(total ? n++ / total : NaN);
        const r = await sh("pm uninstall -k --user 0 " + q(p));
        if (!/Success/.test(r.out) && !/not installed|Unknown package|DELETE_FAILED_INTERNAL_ERROR/i.test(r.out)) problems.push(p + " : " + r.out);
      }
      for (const p of disable) {
        ui.detail(p); ui.progress(total ? n++ / total : NaN);
        const r = await sh("pm disable-user --user 0 " + q(p));
        if (!/disabled/i.test(r.out) && !/Unknown package|not found/i.test(r.out)) problems.push(p + " : " + r.out);
      }
      ui.progress(1);
      if (problems.length) throw new Error(problems.length + " application(s) non retirée(s) :\n" + problems.join("\n").slice(0, 500));
      return total + " application(s) traitée(s)";
    } },
    { title: "Installer la mise à jour automatique", critical: true, run: async (ui) => { await installApk(cfg.apks.updater, "updater", ui); } },
    { title: "Installer Portal Home", critical: true, run: async (ui) => { await installApk(cfg.apks.app, "app", ui); } },
    { title: "Donner les autorisations", critical: true, run: async (ui) => {
      const warnings = [];
      const perms = ["WRITE_SECURE_SETTINGS", "READ_LOGS", "DUMP", "PACKAGE_USAGE_STATS"];
      const mustHave = { WRITE_SECURE_SETTINGS: true, RECORD_AUDIO: true, CAMERA: true };
      const grant = async (pkg, perm) => {
        ui.detail(pkg + " · " + perm);
        const r = await sh("pm grant " + pkg + " android.permission." + perm);
        if (r.code !== 0 || /Exception|Error|not a changeable|has not requested/i.test(r.out)) {
          if (mustHave[perm]) throw new Error(pkg + " " + perm + " : " + r.out);
          warnings.push(perm + " (" + pkg + ")");
        }
      };
      for (const pkg of [APP, UPDATER]) for (const perm of perms) await grant(pkg, perm);
      for (const perm of ["RECORD_AUDIO", "CAMERA"]) await grant(APP, perm);
      for (const pkg of [APP, UPDATER]) {
        for (const op of ["REQUEST_INSTALL_PACKAGES", "WRITE_SETTINGS", "SYSTEM_ALERT_WINDOW", "RUN_IN_BACKGROUND", "GET_USAGE_STATS"]) {
          ui.detail(pkg + " · " + op);
          const r = await sh("appops set " + pkg + " " + op + " allow");
          if (r.code !== 0 || /Exception|Error|Unknown/i.test(r.out)) warnings.push(op + " (" + pkg + ")");
        }
        ui.detail(pkg + " · économie d'énergie");
        const r = await sh("dumpsys deviceidle whitelist +" + pkg);
        if (r.code !== 0 || /Exception|Error|not found/i.test(r.out)) warnings.push("deviceidle (" + pkg + ")");
      }
      return warnings.length ? "OK (ignoré : " + warnings.join(", ") + ")" : "";
    } },
    { title: "Faire de Portal Home l'écran d'accueil", critical: true, run: async () => {
      await shOk("cmd package set-home-activity " + APP + "/.MainActivity", (r) => r.code === 0 && !/Exception|Error/i.test(r.out));
    } },
    { title: "Relier le Portal à votre compte", critical: true, run: async () => {
      const extras = " --es hubUrl " + q(cfg.hubUrl) + " --es deviceToken " + q(cfg.deviceToken);
      await shOk("am start -n " + APP + "/.MainActivity" + extras, (r) => r.code === 0 && !/Error|Exception/i.test(r.out));
      await shOk("am start-foreground-service -n " + UPDATER + "/.AgentService" + extras, (r) => r.code === 0 && !/Error|Exception/i.test(r.out));
    } },
    { title: "Garder l'écran allumé", critical: false, run: async () => {
      await shOk("settings put system screen_off_timeout 2147483647");
      await shOk("settings put global stay_on_while_plugged_in 7");
    } },
  ];
}

function renderSteps() {
  const ul = $("steps"); ul.textContent = "";
  steps.forEach((s, i) => {
    const li = document.createElement("li");
    li.innerHTML = '<span class="mark" aria-hidden="true">' + (i + 1) + '</span><div class="stext"><div class="t"></div><div class="d"></div><progress hidden max="1"></progress></div>';
    li.querySelector(".t").textContent = s.title;
    s.li = li;
    ul.appendChild(li);
  });
}
function setState(s, state, text) {
  const li = s.li;
  li.className = state;
  const mark = li.querySelector(".mark");
  mark.textContent = state === "ok" ? "✓" : state === "fail" ? "✗" : state === "warn" ? "!" : state === "run" ? "…" : String(steps.indexOf(s) + 1);
  li.setAttribute("aria-label", s.title + " : " + ({ ok: "terminé", fail: "échec", warn: "terminé avec avertissement", run: "en cours" }[state] || "à faire"));
  if (text != null) li.querySelector(".d").textContent = text;
  if (state !== "run") li.querySelector("progress").hidden = true;
}
function uiFor(s) {
  const d = s.li.querySelector(".d"), p = s.li.querySelector("progress");
  return {
    detail: (t) => { d.textContent = t; },
    progress: (v) => { p.hidden = false; if (isNaN(v)) p.removeAttribute("value"); else p.value = Math.min(1, Math.max(0, v)); },
  };
}

async function runFrom(index) {
  if (running) return;
  running = true;
  $("failBox").hidden = true;
  $("startBtn").disabled = true;
  try {
    for (let i = index; i < steps.length; i++) {
      const s = steps[i];
      nextStep = i;
      setState(s, "run", "");
      s.li.scrollIntoView({ block: "nearest", behavior: "smooth" });
      try {
        const note = await s.run(uiFor(s));
        setState(s, "ok", note || "");
      } catch (e) {
        const msg = errText(e);
        log("✗ " + s.title + " : " + msg);
        if (!s.critical) { setState(s, "warn", msg); continue; }
        setState(s, "fail", msg);
        showFailure(s, msg);
        return;
      }
    }
    nextStep = steps.length;
    await finish();
  } finally {
    running = false;
  }
}

function showFailure(s, msg) {
  $("failText").textContent = "« " + s.title + " » a échoué. L'installation est en pause : rien d'autre n'a été modifié après cette étape.";
  $("failBox").hidden = false;
  $("reconnectBtn").hidden = connected;
  $("retryBtn").hidden = !connected;
  $("restoreBtn").hidden = !debloatTouched;
  $("failBox").scrollIntoView({ block: "nearest", behavior: "smooth" });
}

$("startBtn").onclick = async () => {
  if (!cfg) { if (!(await loadConfig())) return; }
  if (!connected) { $("connectMsg").textContent = "Le Portal n'est plus connecté : cliquez sur « Connecter le Portal »."; $("deviceCard").hidden = true; return; }
  steps = buildSteps();
  renderSteps();
  $("stepsCard").hidden = false;
  $("preCard").hidden = true;
  $("deviceCard").querySelector("button").hidden = true;
  runFrom(0);
};
$("retryBtn").onclick = async () => {
  if (!connected) { showFailure(steps[nextStep], ""); return; }
  try { await loadConfig(); } catch (e) {}
  if (!cfg) return;
  const fresh = buildSteps();
  fresh.forEach((s, i) => { s.li = steps[i].li; });
  steps = fresh;
  runFrom(nextStep);
};
$("reconnectBtn").onclick = async () => {
  const b = $("reconnectBtn"); b.disabled = true;
  try {
    await connect(); await describeDevice();
    $("reconnectBtn").hidden = true; $("retryBtn").hidden = false;
    $("restoreMsg").textContent = "Portal reconnecté ✓ Cliquez sur « Réessayer ».";
  } catch (e) { $("restoreMsg").textContent = errText(e); }
  finally { b.disabled = false; }
};
$("restoreBtn").onclick = async () => {
  if (!connected) { $("restoreMsg").textContent = "Reconnectez d'abord le Portal."; return; }
  const b = $("restoreBtn"); b.disabled = true;
  $("restoreMsg").textContent = "Remise en place de l'écran Meta…";
  try {
    for (const p of (cfg.steps.debloatDisable || []).filter((x) => PKG_RE.test(x))) await sh("pm enable " + q(p));
    for (const p of (cfg.steps.debloatUninstall || []).filter((x) => PKG_RE.test(x))) await sh("cmd package install-existing " + q(p));
    $("restoreMsg").textContent = "Écran Meta remis en place. Vous pouvez réessayer l'installation plus tard.";
  } catch (e) { $("restoreMsg").textContent = "Échec : " + errText(e); }
  finally { b.disabled = false; }
};

/* ---------- done: wait for the Portal to report in ---------- */
async function finish() {
  $("doneCard").hidden = false;
  $("doneCard").scrollIntoView({ block: "start", behavior: "smooth" });
  log("Installation terminée.");
  try { if (adb) await adb.close(); } catch (e) {}
  const started = Date.now();
  for (;;) {
    try {
      const s = await api("/api/admin/status");
      const now = Number(s.now) || Date.now();
      const at = s.app && Number(s.app.at);
      if (at && now - at < 120000) {
        $("waiting").hidden = true; $("online").hidden = false;
        $("onlineText").textContent = "Le Portal s'est connecté" + (s.app.bundleVersion ? " (version " + s.app.bundleVersion + ")" : "") + ". Vous pouvez le régler depuis votre compte.";
        return;
      }
    } catch (e) { log("Statut : " + errText(e)); if (e.auth) return; }
    const waited = Math.round((Date.now() - started) / 1000);
    $("waitText").textContent = waited < 180
      ? "En attente du premier signal du Portal… (" + waited + " s)"
      : "Toujours pas de signal après " + Math.round(waited / 60) + " min. Vérifiez que le Portal est connecté au Wi‑Fi ; il réessaie tout seul.";
    await new Promise((r) => setTimeout(r, 5000));
  }
}
</script>
</main></body></html>`;
}
