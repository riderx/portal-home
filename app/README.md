# Portal Home

A home-screen (launcher) app that replaces Meta's abandoned software on a Meta Portal / Portal Mini /
Portal+ (Gen 1/2, Android 9). It is a calm photo frame for an elderly man. It makes **real Telegram
video calls** to his family (through the `bridge/` WebSocket plus WebRTC), runs a hands-free
**offline** voice assistant, and shows reminders. After a one-time USB install, everything is
updated and controlled remotely.

- Architecture and APIs: [`../docs/CONTRACT.md`](../docs/CONTRACT.md). Gaps and assumptions: [`CONTRACT_QUESTIONS.md`](CONTRACT_QUESTIONS.md)
- Design system, sizes and screens: [`DESIGN.md`](DESIGN.md). Screenshots: [`docs/screenshots/`](docs/screenshots/)

```
app/
├─ src/                    React 19 + TS web layer (ALL features and policy, live-updated with Capgo)
│  ├─ lib/                 sync (hub), bridge (WS), calls (WebRTC), assistant, voice policy, reminders,
│  │                       night, weather (Open-Meteo), updater (Capgo), logger, cache, i18n (fr/en)
│  ├─ screens/             Home/slideshow, Photos, Contacts, Call, Incoming, Assistant, Reminders, Admin, Setup…
│  ├─ mock/                ?mock=1 fake hub + bridge (real WebRTC loopback) + native plugin + scenes
│  └─ styles/              tokens.css (design tokens), app.css
├─ android/                Capacitor 8 Android project
│  └─ app/src/main/java/app/portalhome/
│     ├─ MainActivity.kt   HOME launcher, immersive, keep-screen-on, back/home → JS, provisioning extras
│     ├─ BootReceiver.kt   boot / package-replaced → start voice service (+ relaunch after APK update)
│     ├─ plugin/           PortalNative Capacitor plugin, APK installer
│     └─ voice/            VoiceService (FGS microphone), VoiceEngine (KWS / streaming ASR), TtsEngine
│                          (Piper), ModelManager (downloads), SpmTokenizer, WakeMatcher
└─ scripts/setup-portal.sh one-shot adb setup
```

## Develop

```bash
pnpm install
pnpm dev                                  # http://localhost:5173/?mock=1
pnpm build && npx cap sync android        # web → android/app/src/main/assets/public
cd android && ./gradlew assembleDebug     # app/build/outputs/apk/debug/app-debug.apk
cd android && ./gradlew assembleRelease   # app/build/outputs/apk/release/app-release.apk
cd android && ./gradlew testDebugUnitTest # tokenizer + wake-phrase matcher tests
```

**Mock mode** (`?mock=1`) fakes the hub, the bridge, the contacts and the native plugin, so every screen works in a desktop
browser. Calls go through a real local WebRTC loopback peer. Options:
- `&scene=` one of `home dock note memory portrait-photo empty photos contacts calling incall incall-muted remote-cam-off noanswer ended incoming missed listening thinking speaking assistant-error reminders reminder message night offline admin setup`
- `&time=10:24` fakes the clock, `&lang=en` switches to English, `&say=Appelle Pierre` sets what "Parler" hears.
- Keyboard: `i` incoming call, `w` wake word, `r` reminder, `m` message, `n` night, `h` home.

**Signing.** Both debug and release builds are signed with `~/.android/debug.keystore` (alias
`androiddebugkey`, password `android`). The bootstrap app already on the Portal uses that key, and
Android only accepts updates signed by the same key. **Back up that keystore.** If you lose it, the
next update needs a USB uninstall/reinstall. Bump `versionCode` in `android/app/build.gradle` for every published APK (it is currently 2).

## First-time USB setup on the Portal

You need a computer with `adb` (Android platform-tools) and a USB-C cable.

1. On the Portal: **Settings → Debug → enable ADB** (on some firmware: Settings → About → tap the build number, then Debug).
   Plug in the cable and accept the RSA fingerprint prompt on the screen. `adb devices` must show the device.
2. Build the APK (`pnpm apk:release`), then run the script, which does every step below:
   ```bash
   ./scripts/setup-portal.sh --hub https://hub.example.com --token DEVICE_TOKEN
   # with several devices attached: add --serial <serial from adb devices>
   ```

The same steps by hand:
```bash
adb shell dumpsys webviewupdate | grep -i "current webview"          # check the WebView version (see below)
adb shell settings put global package_verifier_enable 0               # let adb installs through
adb install -r -g android/app/build/outputs/apk/release/app-release.apk
adb shell pm grant app.portalhome android.permission.RECORD_AUDIO
adb shell pm grant app.portalhome android.permission.CAMERA
adb shell pm grant app.portalhome android.permission.POST_NOTIFICATIONS   # may fail on Android 9: fine
adb shell appops set app.portalhome WRITE_SETTINGS allow              # system brightness
adb shell appops set app.portalhome REQUEST_INSTALL_PACKAGES allow    # APK self-update
adb shell dumpsys deviceidle whitelist +app.portalhome                # never doze the voice service
adb shell am start -n app.portalhome/.MainActivity --es hubUrl https://hub.example.com --es deviceToken DEVICE_TOKEN
adb shell cmd package set-home-activity app.portalhome/.MainActivity
adb shell pm disable-user --user 0 com.facebook.alohaapps.launcher
adb shell pm disable-user --user 0 com.facebook.alohaservices.abilitymanager
adb shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME
#   → last line must be: app.portalhome/.MainActivity
```
If the provisioning intent was not sent, the app shows an on-screen **setup form** (hub URL + device code).
You can change it later from the admin screen (hold the clock for 5 s, PIN `1234` or `settings.adminPin`).

### WebView
The UI is built for Chrome 69+ (ES2018), with an automatic legacy bundle (SystemJS + core-js) for anything older,
and CSS that degrades gracefully (no `:has`, container queries, CSS nesting or `dvh`; `clamp()` only inside `@supports`).
Chrome < 105 uses the legacy bundle, which is fine. If the bundle cannot start at all, `index.html` shows a readable error
screen with the WebView version and retries every minute. Check the version with `adb shell dumpsys webviewupdate`.
WebViews older than about Chrome 60 may not support WebRTC well: see that screen and the admin screen.

### Troubleshooting
- **Voice does not react / admin shows "microphone unavailable".** Meta's voice services may hold the mic.
  Run `adb shell dumpsys audio | grep -i rec` to see who records. Disable the culprit with
  `adb shell pm disable-user --user 0 <package>` (look for `com.facebook.alohaservices.*`, `*.voice*`, `*.wakeword*`),
  then `adb shell am force-stop app.portalhome`.
- **Wrong home screen after a reboot**: re-run `cmd package set-home-activity` and check `resolve-activity`.
- **Screen too big or too small**: never change "Display size". Run `adb shell wm density reset` and `adb shell wm size reset`.
- **Logs**: `adb logcat -s PortalVoice PortalModels PortalTts PortalApk PortalBoot Capacitor`, or `chrome://inspect`
  (WebView debugging is enabled). The app also sends logs to `POST /api/device/log` (see `GET /api/admin/status`).

### Undo (give the Portal back to Meta's software)
```bash
./scripts/setup-portal.sh --undo
# or by hand:
adb shell pm enable com.facebook.alohaapps.launcher
adb shell pm enable com.facebook.alohaservices.abilitymanager
adb shell cmd package set-home-activity com.facebook.alohaapps.launcher/.MainActivity
adb uninstall app.portalhome
```

## Remote-management agent (from `bootstrap/`)
`AgentService`, `Installer`, `InstallReceiver`, `BootReceiver` (merged) and `Prefs` are ported from the bootstrap APK
(versionCode 4) with the same behaviour: it polls `POST /api/device/agent` and runs `exec`, `install_apk`, `put_setting`,
`get_setting`, `start_activity`, `set_pref`, `reload`, `volume`, `restart`, then reports to `/api/device/agent/result`.
- It runs in its **own process** (`app.portalhome:agent`, ~10 MB PSS), so a crash of the WebView or the voice engine
  never cuts remote access. `restart` kills both processes; Android restarts the agent and the home screen.
- `hubUrl` / `deviceToken` live in the `portal` SharedPreferences file (same keys as the bootstrap), shared by
  both processes. The setup form, the provisioning intent and `set_pref` all write there.
- The manifest keeps **every** permission the bootstrap declared: a permission missing from an update loses its USB grant.
- From the Mac: `tools/portal-exec.sh '<cmd>'`, and for APKs `PUT /api/admin/files/<name>.apk` then
  `POST /api/admin/agent {"type":"install_apk","url":…}`. Installs are silent on the Portal (no confirmation dialog).

## Portal Mini camera
Apps only see camera `0`, a **virtual** camera fed by Meta's Smart Camera service in `com.facebook.portal.aiservice`
(auto-framing). If that package is disabled, `getUserMedia({video})` hangs and the camera HAL writes black frames.
Keep it enabled (`tools/debloat-meta.sh` does). It costs ~230 MB RSS and starts at boot.

## Remote updates and control

| What | How |
|---|---|
| **Web layer** (UI, features, policy, model registry, voice policy) | **Capgo live update.** `@capgo/capacitor-updater` with `autoUpdate: "atInstall"`, which means auto-update on plus `directUpdate: "atInstall"` (current spelling): a bundle applies instantly right after a fresh native install, and otherwise downloads in the background. A launcher never goes to the background, so the app applies a downloaded bundle itself once it is idle on Home for 2 minutes, or at night. The channel comes from `settings.updateChannel` (`setChannel`). `notifyAppReady()` runs at boot, so a broken bundle rolls back automatically. |
| **Native APK** (plugin, Android code) | `PUT /api/admin/apk?versionCode=N` with the APK body, then `POST /api/admin/command {"command":"install_apk"}`. The app downloads it and installs it with PackageInstaller. Android may show one confirmation dialog. It also installs automatically when a web bundle needs `state.minNativeVersion` > the installed `nativeVersion`. After the update, `MY_PACKAGE_REPLACED` relaunches the home screen. |
| **Settings** (language, wake word, night hours, bridge URL, …) | `PATCH /api/admin/settings`. Polled every 30 s. |
| **Commands** | `POST /api/admin/command`: `reload`, `restart_voice`, `restart_app`, `install_apk`, `show_message {text}`, `speak {text}`, `set_volume {level}`. |
| **Status** | `GET /api/admin/status` (heartbeat every 5 min: versions, RAM, voice state, last error) plus batched logs. |

### Capgo setup (one time, by you)
```bash
npx @capgo/cli@latest login <CAPGO_API_KEY>
npx @capgo/cli@latest app add app.portalhome --name "Portal Home"
npx @capgo/cli@latest channel add production app.portalhome --default
npx @capgo/cli@latest channel set production app.portalhome --self-assign   # setChannel() needs self-assignment
# every web release:
pnpm build
npx @capgo/cli@latest bundle upload app.portalhome --channel production --delta
```
Native-compatibility rule: if a web change needs a new native API, bump `NATIVE_VERSION` in `android/app/build.gradle`,
publish the APK first, then set `minNativeVersion` on the hub.

## Voice (100% on device)
- Engine: [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) **v1.13.8** AAR (arm64-v8a only). v2.x removed espeak-ng
  (PR #4055), which Piper voices need for phonemes: verified on the emulator, where 2.0.3 TTS fails with "no frontend available".
- Models download from the sherpa-onnx GitHub releases on first start (smallest first) into `filesDir/models`, with
  progress shown in the admin screen. The registry is in `src/lib/voice.ts`, so it can change with a Capgo bundle.
  - French (default): `asr-fr-kroko` (sherpa-onnx-streaming-zipformer-fr-kroko-2025-08-06, 57 MB download) and Piper `fr_FR-siwis-medium`.
    `asr-fr-2023` (398 MB download, ~1.3 GB free space needed while installing) is opt-in with `settings.voiceModels.asr`: it does not fit on a Portal Mini.
  - English: KWS `gigaspeech-3.3M` (18 MB), `streaming-zipformer-en-20M`, and Piper `en_US-amy-medium`.
  - Optional: Parakeet TDT 0.6B v3 int8 re-transcription when `highAccuracyStt` is on and ≥ 1.2 GB RAM is free.
- **Wake word, English**: sherpa KeywordSpotter. The phrase is tokenized on the device with the model's SentencePiece
  unigram model (`SpmTokenizer.kt`, which reproduces sherpa's own `keywords.txt` exactly), so `settings.wakeWord` can be changed remotely.
- **Wake word, French**: no French KWS model exists, and the English one does not detect "Bonjour Portail" spoken in French
  (tested with several phonetic spellings, 0/6 detections). So the French streaming zipformer runs **continuously** and its
  text is fuzzy-matched against the phrase and its aliases (word windows, accent/case-insensitive, ≤ 20 % edit distance; `WakeMatcher.kt`).
  On synthetic French speech both French models transcribed "Bonjour portail" correctly at 1–2.5 % real-time on a Mac core
  (expect about 15–30 % of one core on the Portal). A bonus: "Bonjour portail, appelle Marie" works in one breath,
  because the same stream continues into the command.
- After the wake word: the same recognizer, endpoint rules (1.1 s of silence after speech, 4 s with no speech) and a 12 s cap.
  With no ASR model, the app records a WAV and the web layer may send it to the hub (`allowCloudSpeech`).
- TTS: Piper through OfflineTts, streamed to AudioTrack sentence by sentence. Falls back to Android TextToSpeech.
- The microphone is never shared: `pauseVoice()` releases AudioRecord (and waits for it) before WebRTC calls use the mic.
