# Hub requests from the app (`app/`)

Things the Portal app needs from `backend/`. The app owner does not edit `backend/`.

## Open

1. **Assistant latency.** `POST /api/device/assistant` takes ~6.7 s for "Quelle heure est-il ?" (measured
   2026-11-22 from a Mac, `wantAudio=false`). Grandpa waits on a "Je réfléchis…" screen meanwhile. Please aim for
   < 3 s for simple questions: a faster model for the first turn, a shorter system prompt, or streaming.
2. **Auto-detect location from the network (user request).** `settings.city/lat/lon/timezone` default to Paris, so the
   assistant tells grandpa the weather "à Paris". Instead, when an admin has not set them explicitly, fill them from the
   Portal's own requests: Cloudflare gives `request.cf.city`, `latitude`, `longitude`, `timezone` on every
   `GET /api/device/state`. Store the last values seen and return them in `settings`. Keep an admin override with `PATCH /api/admin/settings`.
3. **Noisy transcripts.** In a room with other people talking, an utterance can run to the 12 s cap and include
   unrelated speech ("Quel temps fait-il demain ? Ils m'ont vu là-bas…"). The assistant handled it, but please keep the
   system prompt telling Claude to answer only the first clear request in the transcript.
4. **Google Photos albums managed at runtime (user request).** Grandpa's frame should show several Google Photos shared
   albums. `syncGoogleAlbums` already handles several links, but reads them from the `GOOGLE_ALBUM_URLS` var, which needs a
   redeploy to change. Please also read a D1 setting (e.g. `settings.googleAlbumUrls: string[]`) editable with
   `PATCH /api/admin/settings`, and run a sync right after it changes. **Editable from the family web page** (add / remove
   album links, show each album's title, photo count and last sync error) **and over MCP** (list / add / remove album
   links, trigger a sync). First album: `https://photos.app.goo.gl/example-album` (public, resolves to a shared album).

5. **Google Photos parser is broken.** `IMAGE_RE` in `backend/src/google.ts` matches 0 photos on today's share pages; only
   `FALLBACK_RE` matches, which also loses sizes and dates. Today's format is
   `["AF1Qip<id>",["https://lh3.googleusercontent.com/pw/<base>",<w>,<h>, …]], <takenAt 13 digits>, …`.
   The app's working parser is in `app/src/lib/albums.ts` (`ITEM_RE`, 300/300 photos on the first album). Meanwhile the
   **app reads the albums itself** (default list in `albums.ts`, overridden by `settings.googleAlbumUrls` when the hub sends it).
6. **`PATCH /api/admin/settings` returns 404** on the deployed hub. The location now comes from the network on the app side
   (it wins over the hub unless `settings.locationFixed` is true), but the assistant system prompt still says
   "who lives in Paris" from the `CITY` var: please drop that var or use the city from the request context.

## Done

- `ANTHROPIC_API_KEY` Worker secret was missing (every assistant call returned the "je n'arrive pas à me connecter"
  fallback in ~130 ms). Set with `wrangler secret put` on 2026-11-22.
