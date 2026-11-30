package app.eidolon.companion

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Re-registers the periodic WorkManager reach-out check after device reboot or APK upgrade
 * whenever the user has an active paired session with notifications enabled.
 */
class BootCompletedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED || action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            ReachOutStore.scheduleOrCancelWorker(context.applicationContext)
        }
    }
}
