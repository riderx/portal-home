/**
 * Signup page ("/inscription"): creates a hosted home via POST /api/signup, then shows the admin token once.
 * Self-contained; written with String.raw and the inline script contains no backticks or "${".
 */
export function signupPage(): string {
  return String.raw`<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Créer mon Portal — Portal Home</title>
<meta name="robots" content="noindex">
<style>
  :root { color-scheme: dark; --bg:#16120F; --card:#211b16; --card2:#2a221c; --ink:#F3EEE6; --muted:#b5aa9b; --accent:#F29B4B; --accent-ink:#1d140c; --line:#3a3029; --ok:#6fcf8f; --err:#ff8a7a; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:18px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
  a { color:var(--accent); }
  main { max-width:600px; margin:0 auto; padding:20px 16px 64px; }
  .brand { display:inline-flex; align-items:center; gap:10px; font-weight:800; color:var(--ink); text-decoration:none; margin-bottom:18px; }
  .logo { width:32px; height:32px; border-radius:10px; background:linear-gradient(135deg,#F29B4B,#c9652a); display:grid; place-items:center; color:#1d140c; }
  h1 { font-size:clamp(28px,6vw,38px); line-height:1.15; margin:0 0 8px; }
  p.sub { color:var(--muted); margin:0 0 22px; }
  section.card, form.card { background:var(--card); border:1px solid var(--line); border-radius:20px; padding:22px; margin-bottom:16px; }
  label { display:block; font-weight:600; margin:16px 0 6px; }
  label:first-child { margin-top:0; }
  .hint { display:block; font-weight:400; color:var(--muted); font-size:15px; margin-top:2px; }
  input, select { width:100%; font:inherit; min-height:52px; padding:12px 14px; border-radius:12px; border:1px solid var(--line); background:var(--bg); color:var(--ink); }
  input:focus, select:focus { outline:3px solid var(--accent); outline-offset:1px; border-color:transparent; }
  button { font:inherit; font-weight:700; border:0; border-radius:14px; min-height:56px; padding:14px 18px; background:var(--accent); color:var(--accent-ink); width:100%; margin-top:20px; cursor:pointer; }
  button:disabled { opacity:.6; cursor:progress; }
  button.secondary { background:var(--card2); color:var(--ink); border:1px solid var(--line); }
  button:focus-visible, a.btn:focus-visible { outline:3px solid #fff; outline-offset:3px; }
  a.btn { display:flex; align-items:center; justify-content:center; min-height:56px; border-radius:14px; background:var(--accent); color:var(--accent-ink); font-weight:700; text-decoration:none; margin-top:16px; }
  details { background:var(--card2); border:1px solid var(--line); border-radius:14px; padding:12px 14px; margin-top:10px; }
  summary { cursor:pointer; font-weight:600; color:var(--accent); min-height:32px; }
  details ol { margin:10px 0 4px; padding-left:22px; color:var(--muted); }
  details li { margin:6px 0; }
  .radio { display:flex; gap:10px; }
  .radio label { flex:1; margin:0; display:flex; align-items:center; gap:10px; min-height:52px; padding:10px 14px; border:1px solid var(--line); border-radius:12px; background:var(--bg); font-weight:600; cursor:pointer; }
  .radio input { width:22px; min-height:22px; height:22px; accent-color:var(--accent); }
  .msg { margin-top:12px; min-height:1.5em; font-size:16px; }
  .msg.err { color:var(--err); }
  .token { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:16px; word-break:break-all; background:var(--bg); border:1px dashed var(--accent); border-radius:12px; padding:14px; margin:12px 0 0; user-select:all; }
  .warn { background:#2b1f12; border:1px solid #6b4520; border-radius:14px; padding:14px 16px; color:#f1d9bd; margin-top:14px; }
  .warn strong { color:#ffd2a1; }
  .ok { color:var(--ok); font-weight:700; }
  .row { display:flex; gap:10px; } .row > * { flex:1; }
  .small { font-size:15px; color:var(--muted); }
  [hidden] { display:none !important; }
</style></head>
<body><main>
<a class="brand" href="/"><span class="logo" aria-hidden="true">☀</span>Portal Home</a>

<div id="formView">
  <h1>Créer mon Portal</h1>
  <p class="sub">Deux minutes pour créer le compte familial. L'installation sur le Portal vient juste après.</p>
  <form id="form" class="card" novalidate>
    <div>
      <label for="name">Comment appelez-vous la personne ? <span class="hint">Son prénom ou son surnom, par exemple « Papy », « Mamie Jeanne ».</span></label>
      <input id="name" name="name" required maxlength="40" autocomplete="off" placeholder="Papy">

      <label for="email">Votre email <span class="hint">Pour vous joindre en cas de souci avec le Portal. Jamais revendu.</span></label>
      <input id="email" name="email" type="email" required autocomplete="email" inputmode="email" placeholder="vous@exemple.fr">

      <label for="key">Clé API Anthropic <span class="hint">Elle commence par « sk-ant- ». Vous payez directement votre consommation à Anthropic.</span></label>
      <input id="key" name="key" type="password" required autocomplete="off" spellcheck="false" placeholder="sk-ant-…">
      <details>
        <summary>Comment obtenir une clé ?</summary>
        <ol>
          <li>Ouvrez <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com/settings/keys</a> et créez un compte (ou connectez-vous).</li>
          <li>Dans « Billing », ajoutez un moyen de paiement et un peu de crédit (5 € suffisent pour commencer). Vous pouvez fixer une limite mensuelle.</li>
          <li>Cliquez sur « Create Key », nommez-la « Portal », puis copiez-la et collez-la ici.</li>
        </ol>
      </details>

      <fieldset style="border:0;padding:0;margin:16px 0 0">
        <legend style="font-weight:600;margin-bottom:6px;padding:0">Langue du Portal</legend>
        <div class="radio">
          <label><input type="radio" name="language" value="fr" checked> Français</label>
          <label><input type="radio" name="language" value="en"> English</label>
        </div>
      </fieldset>

      <button id="submit" type="submit">Créer le compte</button>
      <div class="msg" id="msg" role="alert" aria-live="assertive"></div>
      <p class="small">Déjà un compte ? <a href="/compte">Se connecter</a></p>
    </div>
  </form>
</div>

<div id="doneView" hidden>
  <h1>C'est créé ✓</h1>
  <p class="sub">Voici votre <strong>code administrateur</strong>. Il sert à gérer le Portal et à l'installer.</p>
  <section class="card">
    <label for="tokenBox" style="margin-top:0">Code administrateur</label>
    <div class="token" id="tokenBox" tabindex="0"></div>
    <div class="row"><button id="copy" type="button" class="secondary">Copier le code</button></div>
    <div class="msg" id="copyMsg" aria-live="polite"></div>
    <div class="warn"><strong>Gardez ce code précieusement.</strong> Il ne sera plus jamais affiché. Notez-le dans votre gestionnaire de mots de passe ou sur papier. Sans lui, impossible de modifier le Portal depuis un autre appareil.</div>
    <p class="small" id="joinLine" hidden>Code famille (pour inviter les proches) : <strong id="joinCode"></strong> — vous le retrouverez aussi dans votre compte.</p>
    <label style="display:flex;gap:12px;align-items:flex-start;font-weight:600;margin-top:18px">
      <input id="saved" type="checkbox" style="width:26px;min-height:26px;height:26px;accent-color:var(--accent);flex:none"> J'ai bien noté mon code administrateur.
    </label>
    <a class="btn" id="installBtn" href="/installer" aria-disabled="true">Installer sur le Portal</a>
    <p class="small">Pas le Portal sous la main ? Vous pourrez l'installer plus tard depuis <a href="/compte">votre compte</a>.</p>
  </section>
</div>

<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  function store(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  var form = $("form"), msg = $("msg"), btn = $("submit");

  function fail(text, field) {
    msg.textContent = text; msg.className = "msg err";
    if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); }
  }

  form.addEventListener("submit", async function (ev) {
    ev.preventDefault();
    ["name", "email", "key"].forEach(function (id) { $(id).removeAttribute("aria-invalid"); });
    var name = $("name").value.trim();
    var email = $("email").value.trim();
    var key = $("key").value.trim();
    var langEl = document.querySelector("input[name=language]:checked");
    var language = langEl ? langEl.value : "fr";
    if (!name) return fail("Indiquez comment vous appelez la personne.", $("name"));
    if (!email || email.indexOf("@") < 1 || email.indexOf(".") < 0) return fail("Indiquez un email valide.", $("email"));
    if (key.indexOf("sk-ant-") !== 0) return fail("La clé Anthropic doit commencer par « sk-ant- ».", $("key"));

    btn.disabled = true; btn.textContent = "Vérification de la clé…";
    msg.textContent = ""; msg.className = "msg";
    try {
      var r = await fetch("/api/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name, email: email, anthropicKey: key, language: language })
      });
      var data = await r.json().catch(function () { return {}; });
      if (!r.ok || !data.adminToken) throw new Error(data.error || ("Erreur " + r.status));
      store("ph.adminToken", data.adminToken);
      if (data.homeId) store("ph.homeId", String(data.homeId));
      $("key").value = "";
      $("tokenBox").textContent = data.adminToken;
      if (data.joinCode) { $("joinCode").textContent = data.joinCode; $("joinLine").hidden = false; }
      $("formView").hidden = true; $("doneView").hidden = false;
      window.scrollTo(0, 0);
      $("tokenBox").focus();
    } catch (e) {
      fail("Impossible de créer le compte : " + (e && e.message ? e.message : e));
    } finally {
      btn.disabled = false; btn.textContent = "Créer le compte";
    }
  });

  $("copy").addEventListener("click", async function () {
    var t = $("tokenBox").textContent;
    try { await navigator.clipboard.writeText(t); $("copyMsg").textContent = "Copié ✓"; }
    catch (e) {
      var range = document.createRange(); range.selectNodeContents($("tokenBox"));
      var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
      $("copyMsg").textContent = "Sélectionné : copiez-le avec Ctrl+C (ou appui long).";
    }
  });

  var install = $("installBtn");
  install.addEventListener("click", function (ev) {
    if (!$("saved").checked) {
      ev.preventDefault();
      $("copyMsg").textContent = "Cochez d'abord « J'ai bien noté mon code administrateur ».";
      $("saved").focus();
    }
  });
  $("saved").addEventListener("change", function () { install.setAttribute("aria-disabled", String(!this.checked)); install.style.opacity = this.checked ? "1" : ".6"; });
  install.style.opacity = ".6";
})();
</script>
</main></body></html>`;
}
