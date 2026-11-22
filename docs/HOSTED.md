# Hosted Portal Home (openportal.store) — contract between hub API and web pages

Goal: any family turns a Meta Portal into a Portal Home from a web page, with its own data and its own
Anthropic API key. Grandpa's existing setup is "home #1" (default) and keeps working unchanged.

## Pages (served by the hub Worker, French first, English second)
| Path | Page | File (exports `xxxPage(): string`) |
|---|---|---|
| `/` | Landing: what it is, photos/voice/calls/reminders, "Créer mon Portal" | `backend/src/pages/landing.ts` → `landingPage()` |
| `/inscription` | Signup form → shows tokens once, then "Installer sur le Portal" | `backend/src/pages/signup.ts` → `signupPage()` |
| `/compte` | Family dashboard (login = admin token, kept in localStorage) | `backend/src/pages/account.ts` → `accountPage()` |
| `/installer` | Install on the Portal from Chrome over USB (WebUSB + ADB) | `backend/src/pages/install.ts` → `installPage()` |
| `/famille` | Existing family page (upload photos, reminders) — unchanged | `backend/src/pages/family.ts` |

Pages are self-contained HTML strings (inline CSS/JS). External JS only from esm.sh / cdn.jsdelivr.net with an
exact version. Design: warm dark theme like the Portal app (bg `#16120F`, text `#F3EEE6`, accent `#F29B4B`),
big readable type, mobile friendly. No tracking.

## API (all JSON)
### Public
- `POST /api/signup` body `{ name: string /* how the elder is called, e.g. "Papy" */, email: string,
  anthropicKey: string /* sk-ant-… */, language: "fr" | "en" }`
  → `200 { homeId, adminToken, joinCode }` or `400 { error }` (key checked against Anthropic before creating).
  `adminToken` is shown once; the page stores it in `localStorage["ph.adminToken"]` and tells the user to save it.

### Owner (header `Authorization: Bearer <adminToken>`)
- `GET  /api/admin/settings` → `{ settings }` · `PATCH /api/admin/settings` body = partial settings → `{ settings }`.
  Editable keys: `grandpaName, assistantName, language, city, lat, lon, timezone, locationFixed, wakeWord,
  googleAlbumUrls (string[]), nightMode, nightStart, nightEnd, slideSeconds`.
- `PUT  /api/admin/anthropic-key` body `{ key }` → `{ ok: true }` (validated first).
- `GET  /api/admin/status` → `{ now, app: { at, bundleVersion, voice… } | null, agent, updater, logs[], commands[] }`
  (`app.at` = last heartbeat, epoch ms → "en ligne il y a N min").
- `GET  /api/admin/invite` → `{ bot, code, url }` (QR for relatives to join on Telegram; url = t.me/<bot>?start=<code>).
- `GET  /api/admin/memory` → `{ memory: [{ id, text, created_at }] }` · `DELETE /api/admin/memory/:id`.
- `GET  /api/admin/alerts` → `{ alerts: [{ id, level, text, created_at }] }`.
- `GET  /api/admin/apps` → `{ apps: [...] }` (voice mini-apps).
- `GET  /api/admin/install-config` → `{ hubUrl, deviceToken, apks: { app: url, updater: url },
  steps: { debloatDisable: string[], debloatUninstall: string[] } }` — everything the installer page needs.
- `GET  /api/admin/screenshot` → `image/jpeg` (last remote screenshot) · `POST /api/admin/command {command:"screenshot"}`.

## Installer steps (run by `/installer` over WebUSB ADB, in this order; show each step with ✓/✗)
Prerequisite on the Portal: Settings → Debug → **ADB Enabled**, USB‑C data cable, Chrome/Edge. Accept the
"Allow USB debugging" prompt on the Portal screen.
1. `settings put global package_verifier_enable 0`
2. For each `steps.debloatUninstall`: `pm uninstall -k --user 0 <pkg>`; for each `steps.debloatDisable`:
   `pm disable-user --user 0 <pkg>` (Meta launcher, appverifier, etc. — list comes from the API).
3. Install `apks.updater` then `apks.app` (download in the browser, push with ADB sync, `pm install -r -g`).
4. Grants for `app.portalhome` and `app.portalhome.updater`:
   `pm grant <pkg> android.permission.{WRITE_SECURE_SETTINGS,READ_LOGS,DUMP,PACKAGE_USAGE_STATS}`,
   app only: `pm grant app.portalhome android.permission.{RECORD_AUDIO,CAMERA}`;
   `appops set <pkg> {REQUEST_INSTALL_PACKAGES,WRITE_SETTINGS,SYSTEM_ALERT_WINDOW,RUN_IN_BACKGROUND,GET_USAGE_STATS} allow`;
   `dumpsys deviceidle whitelist +<pkg>`.
5. `cmd package set-home-activity app.portalhome/.MainActivity`
6. Provision: `am start -n app.portalhome/.MainActivity --es hubUrl <hubUrl> --es deviceToken <deviceToken>` and
   `am start-foreground-service -n app.portalhome.updater/.AgentService --es hubUrl <hubUrl> --es deviceToken <deviceToken>`.
7. `settings put system screen_off_timeout 2147483647; settings put global stay_on_while_plugged_in 7`.
8. Done → "Débranchez le câble. Le Portal se met à jour tout seul." Poll `GET /api/admin/status` until `app.at`
   is recent and show "Portal en ligne ✓".
Never run `wm density` / change display size (boot-loop risk on Portal).
