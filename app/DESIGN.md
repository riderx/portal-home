# Portal Home — design notes

**Who it's for:** one elderly man who may not see, hear or move his fingers well, and who never
learned smartphones. He looks at the screen from 1–2 m away on a table. The UI should be calm,
warm and dignified, never childish. If a design choice would make him hesitate, it is wrong.

**Screens:** the target is a **Portal Mini, 8" 1280×800, landscape or portrait (800×1280)**. That is the primary
design size, and both orientations are tested (`docs/screenshots/*-1280x800.png`, `*-800x1280.png`). The screen is small,
so it is viewed from closer, but text is physically small: we never go below body 28 px or buttons 120 px tall.
The tokens scale with `vmin`, so the 10.1" Portal (1280×800) and the 15.6" Portal+ (1920×1080) also work.
At most 4 dock buttons and 6 contacts per screen (paged beyond that). No scrolling on any main screen.

## Principles
1. **One tap does one obvious thing.** No swipes, long presses or double taps. The only exception
   is the hidden admin gesture (hold the clock for 5 s).
2. **Every button has a big icon and a word.** Color is never the only signal. Green means answer,
   red means hang up or decline, and orange is the main action.
3. **Nothing moves away from his finger.** Auto-hide timers restart on every touch. Overlays never
   animate their buttons into place under a finger. Press states show instantly (`:active` plus
   a JS `is-pressed` class, because old WebViews delay `:active`).
4. **Plain words.** Errors say what happened and what happens next: "Pas de connexion internet.
   Je réessaie…". One action at most.
5. **Calm motion.** Crossfades take 1.6 s and Ken Burns drifts slowly. With `prefers-reduced-motion`
   both are switched off (plain 0.4 s fades only).

## Tokens (`src/styles/tokens.css`)
| Token | Value | Use |
|---|---|---|
| `--bg` | `#14110e` warm black | page background |
| `--surface` | `#221c17` | cards, dock |
| `--surface-2` | `#2e261f` | pressed / secondary buttons |
| `--line` | `#4a3e33` | 2 px borders on secondary buttons |
| `--text` | `#f7f0e4` cream | 17.6:1 on `--bg` (AAA) |
| `--text-dim` | `#dccfb9` | 12.8:1 on `--bg` (AAA) |
| `--accent` | `#f29a4a` warm orange | primary buttons; text on it is `--on-accent #1c1007` (9.4:1) |
| `--green` | `#1d7440` | answer; white text 5.9:1 (AAA large text) |
| `--red` | `#b42a20` | hang up / decline; white text 6.5:1 |
| `--paper` | `#f4ead8` | family note cards; ink `#2a1f16` (14:1) |
| `--night` | `#6f6257` | night clock on black (3.6:1, intentionally dim, decorative) |

All text is ≥ 28 px, so it counts as "large text" under WCAG. Every pair above still meets the
7:1 normal-text AAA ratio except green/red buttons, which meet the 4.5:1 large-text AAA ratio.

### Type scale (Roboto / system sans; notes use Noto Serif / Georgia)
Sizes scale with `vmin` so 1280×800 and 800×1280 get the same size, and the 1080p Portal+ gets larger text.
| Token | Formula | at 1280×800 | at 1920×1080 |
|---|---|---|---|
| `--fs-small` | `clamp(28px, 3.5vmin, 46px)` | 28 px (secondary labels) | 38 px |
| `--fs-body` | `clamp(30px, 4vmin, 56px)` | 32 px | 43 px |
| `--fs-button` | `clamp(36px, 4.9vmin, 64px)` | 39 px | 53 px |
| `--fs-title` | `clamp(38px, 5.4vmin, 76px)` | 43 px | 58 px |
| `--fs-huge` | `clamp(52px, 8.5vmin, 120px)` | 68 px | 92 px |
| `--fs-caption` | `clamp(28px, min(4vh, 5.2vw), 60px)` | 32 px | 43 px |
| `--fs-clock` | `min(22vh, 20vw)` | 176 px | 238 px |

### Space and size
| Token | Value |
|---|---|
| `--tap` | `max(120px, 17vmin)` minimum button height (136 px at 800 px) |
| `--gap` | `clamp(32px, 4.5vmin, 64px)` minimum space between targets |
| `--pad` | `clamp(24px, 4vmin, 72px)` screen padding |
| `--radius` | `clamp(20px, 3vmin, 36px)` |

## Screens
| # | Screen | Entry | Main actions |
|---|---|---|---|
| 1 | **Home / ambient** | default | Full-bleed slideshow (photos, family notes, "1 year ago" memories), clock, date and weather top-left, caption and "de Marie" at the bottom. Tap anywhere to show the dock. |
| 2 | **Dock** | tap on Home | Appeler · Photos · Parler · Rappels, plus the hint "Dites « Bonjour Portail » pour me parler". Hides 20 s after the last touch. |
| 3 | **Photos** | dock / assistant `show_photos` | One photo at a time, with Précédent · Suivant · Accueil. Can be filtered by sender. |
| 4 | **Appeler (contacts)** | dock | 2–6 round photos with names, favorites first, initials fallback. Pages of 6 with a "Autres personnes" button. Retour. |
| 5 | **Outgoing call** | tap a contact / assistant | Big photo, "J'appelle Marie…", status (Ça sonne…), giant red **Raccrocher**. |
| 6 | **In call** | active | Remote video full screen, self-view in a corner, **Micro** and **Caméra** with state words ("Caméra coupée"), giant red **Raccrocher**. |
| 7 | **Call ended / no answer** | call_state | "Marie ne répond pas", **Rappeler** and **Retour**. Returns home after 30 s. |
| 8 | **Incoming call** | bridge `incoming_call` | Max brightness, ringtone, huge photo and name, "Marie vous appelle", green **Répondre** (left) and red **Refuser** (right), far apart. |
| 9 | **Assistant** | wake word / Parler | Orb with listening (pulsing rings), thinking (orbiting dots) and speaking (waves) states, "Je vous écoute…", live transcript, then the reply in large text. **Fermer**. |
| 10 | **Rappels** | dock | Big cards with time, text and days. Up to 4 per page, with the next one highlighted. |
| 11 | **Reminder alert** | at the reminder minute | Full-screen card with a chime and spoken text, huge **OK**. Repeats aloud every 5 min until OK. |
| 12 | **Night** | nightStart–nightEnd | Dim clock on black at minimum brightness. Touch, wake word, call or reminder wakes it for 60 s. |
| 13 | **Message** | `show_message` command | Paper card with the text and **OK**. |
| 14 | **Missed call** | incoming call not answered | "Marie a essayé de vous appeler", **Rappeler** and **OK**. |
| 15 | **Admin** | hold the clock 5 s → PIN | Provisioning, versions, voice and model status, bridge status, tests, reload, restart. |
| 16 | **Setup** | no hub URL / token | Large form (hub URL, device token). |
| 17 | **Fatal error** | JS failed to load | Inline in `index.html`: plain message, WebView version and a "Réessayer" button. |

## Layout rules
- Landscape: the clock block is top-left, the caption is bottom-left, and the dock is a row of 4.
  Portrait: the clock block is top-left and the dock is a 2×2 grid (each cell is still ≥ 120 px tall).
- Overlays (call, incoming, assistant, reminder) cover the whole screen. Only one shows at a
  time, in priority order: incoming call > active call > reminder > assistant > message.
- Over photos, text sits on a soft dark gradient and has a 2-layer text shadow.
