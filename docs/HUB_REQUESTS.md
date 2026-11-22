# Hub requests from the app (`app/`)

Things the Portal app needs from `backend/`. The app owner does not edit `backend/`.

## Open

1. **Assistant latency.** `POST /api/device/assistant` takes ~6.7 s for "Quelle heure est-il ?" (measured
   2026-11-22 from a Mac, `wantAudio=false`). Grandpa waits on a "Je réfléchis…" screen meanwhile. Please aim for
   < 3 s for simple questions: a faster model for the first turn, a shorter system prompt, or streaming.
2. **Placeholder location.** `settings.city/lat/lon` default to Paris. The assistant tells grandpa the weather "à Paris".
   Defaults should be empty (the app then hides the city), and the real values set with `PATCH /api/admin/settings`.
3. **Noisy transcripts.** In a room with other people talking, an utterance can run to the 12 s cap and include
   unrelated speech ("Quel temps fait-il demain ? Ils m'ont vu là-bas…"). The assistant handled it, but please keep the
   system prompt telling Claude to answer only the first clear request in the transcript.

## Done

- `ANTHROPIC_API_KEY` Worker secret was missing (every assistant call returned the "je n'arrive pas à me connecter"
  fallback in ~130 ms). Set with `wrangler secret put` on 2026-11-22.
