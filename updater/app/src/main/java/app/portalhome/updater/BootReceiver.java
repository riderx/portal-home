package app.portalhome.updater;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Boot / own update: start the updater agent. (The main app is the HOME screen: Android starts it by itself.) */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent intent) { AgentService.start(c); }
}
