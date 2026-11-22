/** Family web page: send photos/notes, ring grandpa, manage reminders. */
export const familyPage = (grandpaName: string) => `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${grandpaName}'s Portal</title>
<style>
  :root { --bg:#faf7f2; --card:#fff; --ink:#1d1b18; --muted:#6b645a; --accent:#c2410c; --line:#e7e0d5; }
  @media (prefers-color-scheme: dark) { :root { --bg:#16140f; --card:#211e18; --ink:#f3eee6; --muted:#a39a8c; --accent:#fb923c; --line:#36302a; } }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:16px/1.5 system-ui, sans-serif; }
  main { max-width:560px; margin:0 auto; padding:24px 16px 64px; }
  h1 { font-size:26px; margin:0 0 4px; } p.sub { color:var(--muted); margin:0 0 20px; }
  section { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:18px; margin-bottom:16px; }
  h2 { font-size:17px; margin:0 0 12px; }
  label { display:block; font-size:14px; color:var(--muted); margin:10px 0 4px; }
  input, textarea, select { width:100%; font:inherit; padding:10px 12px; border-radius:10px; border:1px solid var(--line); background:var(--bg); color:var(--ink); }
  button { font:inherit; font-weight:600; border:0; border-radius:12px; padding:12px 16px; background:var(--accent); color:#fff; width:100%; margin-top:12px; cursor:pointer; }
  button.ghost { background:transparent; color:var(--accent); border:1px solid var(--line); width:auto; padding:6px 10px; margin:0; }
  #previews { display:grid; grid-template-columns:repeat(4,1fr); gap:6px; margin-top:8px; }
  #previews img { width:100%; aspect-ratio:1; object-fit:cover; border-radius:8px; }
  .msg { margin-top:10px; font-size:14px; color:var(--muted); min-height:1.5em; }
  ul { list-style:none; padding:0; margin:0; } li { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 0; border-bottom:1px solid var(--line); }
  .row { display:flex; gap:8px; } .row > * { flex:1; }
  [hidden] { display:none !important; }
</style></head>
<body><main>
<h1>${grandpaName}'s Portal</h1>
<p class="sub">Send photos and notes to the frame, or start a video call.</p>

<section id="login">
  <h2>Family passcode</h2>
  <input id="pass" type="password" inputmode="numeric" autocomplete="current-password" placeholder="Passcode">
  <label>Your name</label><input id="name" placeholder="e.g. Marie" autocomplete="given-name">
  <button id="save">Continue</button><div class="msg" id="loginMsg"></div>
</section>

<div id="app" hidden>
  <section>
    <h2>📸 Send photos</h2>
    <input id="files" type="file" accept="image/*" multiple>
    <div id="previews"></div>
    <label>Message (optional)</label><textarea id="note" rows="2" placeholder="Hi ${grandpaName}! Here's Léo at the beach"></textarea>
    <button id="send">Send to the frame</button><div class="msg" id="sendMsg"></div>
  </section>
  <section>
    <h2>📞 Video call</h2>
    <button id="call">Call ${grandpaName} now</button><div class="msg" id="callMsg"></div>
  </section>
  <section>
    <h2>⏰ Reminders</h2>
    <ul id="rem"></ul>
    <div class="row"><div><label>Time</label><input id="rtime" type="time" value="08:00"></div>
      <div><label>Days</label><select id="rdays"><option value="daily">Every day</option><option value="mon,tue,wed,thu,fri">Weekdays</option><option value="sat,sun">Weekends</option></select></div></div>
    <label>Text</label><input id="rtext" placeholder="Take your blood pressure pill">
    <button id="radd">Add reminder</button><div class="msg" id="remMsg"></div>
  </section>
  <button class="ghost" id="logout">Sign out</button>
</div>

<script>
const $ = (id) => document.getElementById(id);
const store = { get(k){ try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set(k,v){ try { localStorage.setItem(k,v); } catch {} } };
let pass = store.get("pass"), me = store.get("name");
const api = (path, opts = {}) => fetch(path, { ...opts, headers: { "x-family-passcode": pass, ...(opts.headers || {}) } })
  .then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText); return r.json(); });

function show() { $("login").hidden = !!(pass && me); $("app").hidden = !(pass && me); if (pass && me) loadReminders(); }
$("pass").value = pass; $("name").value = me;
$("save").onclick = async () => {
  pass = $("pass").value.trim(); me = $("name").value.trim();
  if (!pass || !me) return ($("loginMsg").textContent = "Enter the passcode and your name.");
  try { await api("/api/family/reminders"); store.set("pass", pass); store.set("name", me); show(); }
  catch (e) { $("loginMsg").textContent = "Wrong passcode."; }
};
$("logout").onclick = () => { pass = ""; store.set("pass", ""); show(); };

// Downscale on the phone: faster upload, less storage, fits the AI captioner.
function shrink(file) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 2048 / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => resolve(b || file), "image/jpeg", 0.86);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => resolve(file);
    img.src = URL.createObjectURL(file);
  });
}
$("files").onchange = () => {
  $("previews").innerHTML = "";
  [...$("files").files].slice(0, 12).forEach(f => { const i = new Image(); i.src = URL.createObjectURL(f); $("previews").append(i); });
};
$("send").onclick = async () => {
  const files = [...$("files").files], note = $("note").value.trim();
  if (!files.length && !note) return ($("sendMsg").textContent = "Pick a photo or write a message.");
  $("send").disabled = true; $("sendMsg").textContent = "Sending…";
  try {
    const fd = new FormData(); fd.append("sender", me); fd.append("text", note);
    for (const f of files) fd.append("photos", await shrink(f), (f.name || "photo").replace(/\\.[^.]+$/, "") + ".jpg");
    const r = await api("/api/family/upload", { method: "POST", body: fd });
    $("sendMsg").textContent = "Sent " + r.count + " item(s) ✅"; $("files").value = ""; $("previews").innerHTML = ""; $("note").value = "";
  } catch (e) { $("sendMsg").textContent = "Error: " + e.message; }
  $("send").disabled = false;
};
$("call").onclick = async () => {
  $("callMsg").textContent = "Ringing…";
  try { const r = await api("/api/family/call", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: me }) }); location.href = r.roomUrl; }
  catch (e) { $("callMsg").textContent = "Error: " + e.message; }
};
async function loadReminders() {
  try {
    const { reminders } = await api("/api/family/reminders");
    $("rem").innerHTML = reminders.length ? "" : "<li>No reminders yet.</li>";
    for (const r of reminders) {
      const li = document.createElement("li"); const span = document.createElement("span");
      span.textContent = r.time + " · " + (r.days === "daily" ? "every day" : r.days) + " — " + r.text;
      const b = document.createElement("button"); b.className = "ghost"; b.textContent = "Delete";
      b.onclick = async () => { await api("/api/family/reminders/" + r.id, { method: "DELETE" }); loadReminders(); };
      li.append(span, b); $("rem").append(li);
    }
  } catch (e) { $("remMsg").textContent = "Error: " + e.message; }
}
$("radd").onclick = async () => {
  const text = $("rtext").value.trim(); if (!text) return;
  try {
    await api("/api/family/reminders", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ time: $("rtime").value, days: $("rdays").value, text }) });
    $("rtext").value = ""; loadReminders();
  } catch (e) { $("remMsg").textContent = "Error: " + e.message; }
};
show();
</script></main></body></html>`;
