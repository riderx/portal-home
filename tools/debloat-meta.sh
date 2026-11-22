#!/usr/bin/env bash
# Remove Meta software from a Portal (tested on Portal Mini "omni", Android 10, 2026-11-22). Needs USB ADB.
# Reversible: see UNDO at the bottom. Packages Meta force-restores at boot are listed but left alone.
set -uo pipefail
export ANDROID_SERIAL=${ANDROID_SERIAL:-$(adb devices | awk 'NR==2{print $1}')}

# Disabled (stay disabled across reboots)
DISABLE="com.facebook.alohaapps.launcher com.facebook.alohaservices.abilitymanager
com.facebook.aloha.app.messenger com.facebook.aloha.app.whatsapp
com.facebook.alohaservices.player2 com.facebook.alohaapps.bugreporter com.facebook.alohaapps.superframe
com.facebook.aloha.app.portalfeed com.facebook.aloha.app.ttsservice com.facebook.aloha.fbttsservice
com.facebook.aloha.app.cameraeditor com.facebook.aloha.app.storytime com.facebook.alohaapps.contacts
com.facebook.aloha.analytics com.facebook.aloha.websafety com.facebook.aloha.wifidiagnostic
com.facebook.aloha.otaui com.facebook.aloha.alohaotasetup com.facebook.alohasdk.pushnotification
com.facebook.alohaservices.abilities.pages com.facebook.aloha.cnshealthmonitor com.facebook.alohaappmanager
com.facebook.aloha.platformmobileconfig com.facebook.portal.dummybp com.facebook.portal.dummymk com.android.traceur"

# Uninstalled for user 0 (Meta re-enables these if merely disabled; uninstall sticks)
UNINSTALL="com.facebook.alohaapps.controlcenter com.facebook.alohaapps.personaluser com.facebook.appverifier
com.facebook.services com.facebook.system"

# Force-restored by Meta at boot (system-level allowlist) — cannot be removed without root:
# com.facebook.aloha.system.services com.facebook.alohaservices.alohausers com.facebook.portal.sdk
# com.facebook.alohasdk.location com.facebook.aloha.dpc com.facebook.aloha.deviceidentity com.facebook.aloha.disv2
# com.facebook.aloha.state com.facebook.alohasdk.platformsecurestate com.facebook.alohaservices.presence
# KEEP (needed): com.facebook.portal.webview (system WebView), com.facebook.portal.aiservice (Smart Camera "Scaas":
# the only frame producer for virtual camera 0; disabled = black frames / getUserMedia hangs), com.facebook.aloha.system.device (hardware),
# com.facebook.aloha.system.nativelibs, com.facebook.alohasdk.virtualcameramanager (camera), com.facebook.alohaapps.settings (rescue UI)

adb shell settings put global package_verifier_enable 0
for p in $DISABLE; do printf "%-48s " "$p"; adb shell pm disable-user --user 0 "$p" 2>&1 | head -1; done
for p in $UNINSTALL; do printf "%-48s " "$p"; adb shell pm uninstall -k --user 0 "$p" 2>&1 | head -1; done
adb shell cmd package set-home-activity app.portalhome/.MainActivity

# UNDO:
#   for p in $UNINSTALL; do adb shell cmd package install-existing $p; done
#   for p in $DISABLE;   do adb shell pm enable $p; done
#   adb shell cmd package set-home-activity com.facebook.alohaapps.launcher/com.facebook.aloha.app.home.touch.HomeActivity
