# Portal Home

**Give an old Meta Portal a second life as a calm, simple home screen for a grandparent.**

Meta stopped selling Portals and the apps around them are dying. Portal Home replaces Meta's launcher with a screen made for an elderly person: big text, family photos, a voice assistant that speaks French (or English), reminders, and video calls with the family — all managed remotely by the family from their phones.

👉 **Website: [openportal.store](https://openportal.store)** — create your Portal Home and install it from the browser.

---

## What it does

### For the grandparent (on the Portal)
- **Family photo frame** — photos and videos from one or more shared Google Photos albums, plus photos the family sends on Telegram. Videos play silently, several photos are grouped into collages, captions are large and readable from across the room.
- **Clock, date and weather** — for where the Portal actually is (located automatically, or set by voice: *"on habite à Lyon"*).
- **Voice assistant** — say the wake word (*"Hey George"*, configurable) and talk normally. It runs on Claude and:
  - answers questions with a big **visual card** next to the spoken answer (weather for the week, lists, numbers, charts…);
  - keeps the conversation going without repeating the wake word; say *"merci, c'est tout"* to stop;
  - **remembers** things: names, *"ma femme s'appelle…"*, habits — and can forget them on request;
  - sets **reminders** (*"rappelle-moi dans 5 minutes de…"*, *"tous les jours à 8 h les médicaments"*);
  - **checks in**: at reminder time it asks *"Avez-vous pris votre comprimé ?"* and alerts the family on Telegram if the answer is no or if nobody answers;
  - **reads and answers family messages** (*"lis-moi mes messages"*, *"réponds-lui que…"*);
  - **calls** a family member (*"appelle Martin"*);
  - creates small **mini-apps** on request (a shopping list, a medication tracker…) and reopens them later;
  - is gentle and grounding for people with memory problems (dementia-aware rules: no correcting, no arguing, short sentences).
- **Messages** — a chime and *"Nouveau message de Martin"* when the family writes; the photo of the sender is shown large; a **Répondre** button lets them dictate the answer. Read or answered messages leave the screen.
- **Notifications list** — reminders and messages in one place, manageable by voice.
- **Video calls** — one tap on a family member's face, or by voice. Works over Wi-Fi and mobile data.
- **Always on** — the screen never dims or locks. A **Réglages** (gear) button gives access to Wi-Fi, volume, brightness and the original Portal settings.

### For the family (on their phones)
- **Telegram bot** (in French): scan the QR code shown on the Portal to join. Then:
  - send a photo or a text → it appears on the Portal;
  - send a photo with the caption `/photo` → it becomes your contact picture;
  - `/call` — start a video call with the Portal;
  - `/remind 08:00 Prendre les comprimés`, `/reminders`, `/forget <n>` — manage reminders;
  - receive **alerts**: missed check-in, Portal offline, system update from Meta.
- **Family dashboard** at [openportal.store/compte](https://openportal.store/compte):
  - Portal status (online, version) and a **live screenshot** of what's on screen;
  - settings: names, wake word, city, Google Photos album links, slideshow speed, night mode;
  - invite QR for relatives, recent alerts, what the assistant remembers (delete anything), the Anthropic API key.

### For you, the maintainer
- **Problem reports**: when someone tells the Portal "ça ne marche pas", sends `/bug <texte>` to the bot, uses "Signaler un problème" on the dashboard, or when the same error repeats on the Portal, a technical report is made: versions, recent logs, the last conversation, settings (no secrets) and a screenshot, behind a signed link. It goes to:
  - everyone who sent `/support` to the family bot (Telegram message with the link);
  - an optional webhook (dashboard → Signaler un problème). It receives a POST of JSON `{"type":"portal.problem_report", summary, versions, logs, conversation, reportUrl, screenshotUrl, …}` with header `x-portal-signature` = hex HMAC-SHA256 of the body, using the secret shown on the dashboard. Point it at a coding agent so it can fix the problem.
- **Updates without touching the Portal**: the interface updates itself (Capgo live updates), and new native versions install silently.
- A separate small **updater app** keeps remote access alive even if the main app breaks.
- Remote shell, screenshots and settings from the hub (`tools/portal-exec.sh`, `tools/portal-screenshot.sh`).

---

## Set it up for your family (no coding)

You need:
- a **Meta Portal** (tested on Portal Mini; other Android Portals should work),
- a computer with **Chrome or Edge** and a **USB-C data cable**,
- an **Anthropic API key** ([console.anthropic.com](https://console.anthropic.com) → API keys). Each family uses its own key and pays its own usage — usually a few euros per month,
- optionally a **shared Google Photos album** link and **Telegram** on the family's phones.

### 1. Create your Portal Home
Go to **[openportal.store/inscription](https://openportal.store/inscription)** and fill in:
- the grandparent's name (how the assistant calls them, e.g. *Papy*),
- your e-mail,
- your Anthropic API key (it is checked, then stored encrypted),
- the language.

You get an **admin token**. **Save it** (password manager): it is your login for the dashboard and it is shown only once.

### 2. Prepare the Portal
On the Portal: **Settings → Debug → ADB Enabled**. Connect it to the computer with the USB-C cable.

> If you have `adb` running on the computer (Android Studio, scrcpy…), stop it first with `adb kill-server`.

### 3. Install from the browser
Open **[openportal.store/installer](https://openportal.store/installer)** in Chrome/Edge, click **Connect**, pick the Portal, and accept *"Allow USB debugging"* on the Portal screen. The page then runs every step and shows ✓ / ✗:
1. removes Meta's launcher and apps that would get in the way (they can be restored),
2. installs the updater and Portal Home,
3. grants their permissions,
4. makes Portal Home the home screen,
5. links the Portal to your account,
6. keeps the screen always on.

When it says **"Portal en ligne ✓"**, unplug the cable. From now on everything is remote.

### 4. Bring the family in
- In the [dashboard](https://openportal.store/compte), add your **Google Photos album links** (Google Photos → album → Share → Create link).
- Show the **invite QR** (dashboard, or ask the Portal *"comment inviter la famille ?"*). Each relative scans it with their phone and joins the Telegram bot.
- Say the wake word and try: *"Quel temps fera-t-il cette semaine ?"*

### Undo
The installer page has a **Restore Meta** button. By hand, with ADB:
```bash
adb shell pm enable com.facebook.alohaapps.launcher
adb shell cmd package set-home-activity com.facebook.alohaapps.launcher/com.facebook.aloha.app.home.touch.HomeActivity
adb uninstall app.portalhome
adb uninstall app.portalhome.updater
```

### Privacy
- Your photos, messages, memories and reminders are stored in your own isolated space; other families can't see them.
- Voice: the wake word and speech recognition run **on the Portal**. Only the recognized text of a request is sent to Claude, with your own API key.
- No ads; website visits use privacy-friendly analytics (DataFast).

### Good to know
- Meta system updates are blocked by a Cloudflare Zero Trust filtered DNS (Android "Private DNS"): the "Block Meta OTA" policy blocks `facebook-hardware.com facebook.com facebook.net fbcdn.net fbsbx.com fb.com meta.com oculus.com` (on since 2026-12-01; Meta's update check is `graph.facebook-hardware.com`). Portal Home still warns on Telegram if the system fingerprint changes. Use the **Zero Trust DNS** GitHub workflow with `status`, `domains`, `hourly` (lookups per hour) or `block` (to change the list). If that DNS ever cuts the Portal off for 10 minutes, the updater app puts the normal DNS back by itself.
- Never change the Portal's "display size" / density: it can make it boot-loop.

---

## For developers

| Folder | What |
|---|---|
| `app/` | The Portal app (`app.portalhome`): Capacitor 8 + React 19 + Vite. A native Kotlin plugin does voice (sherpa-onnx: wake word, French ASR, Piper TTS) and device access. It includes the remote agent (installs, shell, settings). The web part is live-updated with [Capgo](https://capgo.app). |
| `updater/` | A small standalone app (`app.portalhome.updater`): watchdog, silent install confirm, a second remote agent, DNS safety net. |
| `backend/` | Cloudflare Worker "hub" (openportal.store): the Claude assistant and its tools, Telegram bot, calls (WebRTC + Cloudflare TURN), photos (R2), web pages (landing, signup, dashboard, installer, family page). Data is in D1 for the first home and one Durable Object per hosted family. |
| `bridge/` | Python service to bridge real Telegram calls (work in progress). |
| `bootstrap/` | The first minimal agent, used before `app/` existed (historical). |
| `tools/` | `portal-exec.sh 'cmd'` (remote shell), `portal-screenshot.sh`, `debloat-meta.sh`, `install-updater.sh`. |
| `docs/` | [CONTRACT.md](docs/CONTRACT.md) (architecture and APIs), [HOSTED.md](docs/HOSTED.md) (hosted multi-family and installer steps). |

### Develop
```bash
# Portal app
cd app && npm install && npm run dev          # UI in the browser
npm run build && npx cap sync android && (cd android && ./gradlew assembleRelease)

# Hub
cd backend && npm install && npx wrangler dev
```

### Deploy
Every push to `main` runs [.github/workflows/deploy.yml](.github/workflows/deploy.yml), which only builds the parts that changed:
- `backend/` → `wrangler deploy` plus a smoke test,
- `app/` web → a Capgo bundle on the `production` channel (needs the `CAPGO_TOKEN` secret),
- `app/` native → a signed APK as a build artifact,
- `bridge/` → tests.

Secrets live in `.secrets/` (git-ignored), never in the repo. That includes the APK signing keystore: **losing it means the next install needs USB again**.

### Device facts (Portal Mini)
Android 10 (API 29), Qualcomm QCS605, 2.8 GB RAM, ~1.6 GB free storage. Display 800×1280, used in landscape at 1280×800, 160 dpi. WebView `com.facebook.portal.webview` (Chromium 131). The camera needs Meta's `aiservice` package, so the debloat keeps it.
