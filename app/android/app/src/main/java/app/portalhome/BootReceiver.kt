package app.portalhome

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import app.portalhome.voice.VoiceService

/**
 * Boot: start the remote-management agent and the always-on voice service (the system starts the HOME activity by itself).
 * After an APK self-update (MY_PACKAGE_REPLACED) the process was killed: relaunch the home screen.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        Log.i("PortalBoot", "received ${intent.action}")
        AgentService.start(ctx) // remote management first: it must survive anything below
        VoiceService.start(ctx)
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED || intent.action == Intent.ACTION_BOOT_COMPLETED) {
            try {
                ctx.startActivity(
                    Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
                )
            } catch (e: Exception) {
                Log.w("PortalBoot", "could not start activity", e)
            }
        }
    }
}
