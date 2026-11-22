# portal-hub (Cloudflare Worker)

Backend for the Portal Home app: photo feed, family upload page, Telegram bot, 1:1 video calls, and the Claude-powered voice assistant.

Speech privacy: the wake word and (by default) speech-to-text run **on the Portal**. This backend only receives the *text* of what was said after the wake word. Audio is uploaded only when the Portal has no local speech model yet and the "cloud speech fallback" setting is on. It is then transcribed with Workers AI Whisper and not stored.

## Deploy (≈10 min)

```bash
cd backend
npm install
npx wrangler login

# storage
npx wrangler r2 bucket create portal-hub-photos
npx wrangler d1 create portal-hub          # paste database_id into wrangler.jsonc
npm run db:init

# secrets
npx wrangler secret put ANTHROPIC_API_KEY     # https://platform.claude.com
npx wrangler secret put DEVICE_TOKEN          # long random string → also entered on the Portal
npx wrangler secret put FAMILY_PASSCODE       # what family types on the web page / bot /join
npx wrangler secret put SIGNING_KEY           # random, signs photo URLs
npx wrangler secret put TELEGRAM_BOT_TOKEN    # optional, from @BotFather
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET  # optional, random [A-Za-z0-9_-]
# optional TURN relay (calls behind strict NATs): Cloudflare dashboard → Realtime → TURN
npx wrangler secret put TURN_KEY_ID
npx wrangler secret put TURN_API_TOKEN

# edit "vars" in wrangler.jsonc: GRANDPA_NAME, LANGUAGE (fr/en/…), CITY, LAT, LON, TIMEZONE,
# GOOGLE_ALBUM_URLS (comma-separated public shared-album links)
npm run deploy
```

Generate random values with `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`.

### Telegram bot

```bash
curl "https://api.telegram.org/bot$TOKEN/setWebhook" \
  -d url="https://portal-hub.<you>.workers.dev/telegram/$WEBHOOK_SECRET" \
  -d secret_token="$WEBHOOK_SECRET"
```

Each family member opens the bot and sends `/join <passcode> Marie granddaughter`. Then:
- photos → frame (AI caption added automatically)
- text → note card on the frame
- photo with caption `/photo` → their contact picture on the "Call" screen
- `/call` → rings grandpa; `/remind 08:00 Take pills`; `/reminders`; `/forget <id>`

When grandpa says "call Marie", Marie receives a Telegram message with the video-call link.

### Google Photos

In Google Photos, share an album and copy the link. Add it to `GOOGLE_ALBUM_URLS`. It syncs every 30 minutes, adding up to 40 new photos per run. Google's API no longer gives apps access to shared albums, so this reads the public share page instead. If Google changes that page, this sync may break, but the bot and the web page will keep working.

## Local dev

```bash
cp .dev.vars.example .dev.vars   # then fill in
npm run db:init:local
npm run dev                       # http://localhost:8787
npm run typecheck
```

Workers AI (Whisper and MeloTTS) needs `wrangler dev --remote` or a deployed worker.

## API

See [`../docs/CONTRACT.md`](../docs/CONTRACT.md).

## Costs (rough)

- Workers, R2 and D1 stay within the free tier for one family.
- Claude Opus 5.5 runs at `effort: low` for voice and captions. Each voice request and each photo caption costs about a cent or less.
- Refusal fallback is on: `fallbacks: "default"` with beta `server-side-fallback-2026-07-01`.
