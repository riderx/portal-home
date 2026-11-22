# Portal Home

A new life for an abandoned Meta Portal (Portal Mini, Android 10). It replaces Meta's launcher with a grandparent-friendly home screen that does:
- a family photo frame,
- real Telegram video calls,
- an offline wake-word voice assistant powered by Claude,
- reminders.

After a one-time USB setup, the Portal is fully remote-managed.

| Folder | What |
|---|---|
| `bootstrap/` | Tiny native agent + launcher (`app.portalhome`). Installed once over USB, with all permissions granted. Polls the hub for remote commands: APK install/update, shell exec, settings, activities. |
| `app/` | The full Capacitor app (web UI live-updated with Capgo, plus a native voice plugin using sherpa-onnx). Installed remotely over the bootstrap. *(work in progress)* |
| `backend/` | Cloudflare Worker "hub": D1, R2, the Claude assistant, photo captions, family page, admin API. |
| `bridge/` | Python service that runs grandpa's Telegram account and bridges real Telegram calls to the Portal via WebRTC. *(work in progress)* |
| `docs/CONTRACT.md` | Architecture and every API. |
| `tools/portal-exec.sh` | Run a shell command on the Portal remotely: `tools/portal-exec.sh 'getprop ro.product.model'`. |

Secrets live in `.secrets/` (git-ignored): tokens, plus the APK signing keystore. **Losing the keystore means updates need USB again.**

## Device facts (Portal Mini, read on 2026-11-22)
Android 10 (API 29), Qualcomm QCS605, 2.8 GB RAM (~1 GB free), 1.6 GB free disk, 800×1280 native display (landscape UI 1280×800, 160 dpi). Its WebView is `com.facebook.portal.webview` 14.0.4.

## Undo (with USB + ADB)
```bash
adb shell pm enable com.facebook.alohaapps.launcher
adb shell pm enable com.facebook.alohaservices.abilitymanager
adb shell cmd package set-home-activity com.facebook.alohaapps.launcher/com.facebook.aloha.app.home.touch.HomeActivity
adb uninstall app.portalhome
```
