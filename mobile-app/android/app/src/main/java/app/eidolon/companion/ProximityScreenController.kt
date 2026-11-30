package app.eidolon.companion

import android.content.Context
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.PowerManager
import android.util.Log

/**
 * Manages Android's system-level PROXIMITY_SCREEN_OFF_WAKE_LOCK during voice calls.
 *
 * Strictly holds the proximity lock ONLY when ALL four conditions hold:
 *   callActive && mode == "voice" && !speakerOn && !hasExternalHeadset
 *
 * Switching to Spine video mode, turning on speakerphone, connecting Bluetooth/wired headphones,
 * or ending the call releases the lock immediately so the screen wakes up and never blanks
 * unexpectedly while looking at the stand or tapping controls.
 */
object ProximityScreenController {
    private const val TAG = "ProximityScreenCtrl"
    private const val MAX_LOCK_MS = 4L * 60L * 60L * 1000L

    private val lock = Any()
    private var appContext: Context? = null
    private var callActive = false
    private var mode = "voice"
    private var speakerOn = false
    private var proximityWakeLock: PowerManager.WakeLock? = null
    private var audioCallback: AudioDeviceCallback? = null

    fun onCallStateChanged(context: Context, active: Boolean, callMode: String? = null, speaker: Boolean? = null) {
        synchronized(lock) {
            appContext = context.applicationContext
            callActive = active
            if (callMode != null) {
                mode = if (callMode == "video") "video" else "voice"
            }
            if (speaker != null) {
                speakerOn = speaker
            }
            if (callActive) {
                registerAudioCallbackLocked(context.applicationContext)
                reconcileLocked(context.applicationContext)
            } else {
                unregisterAudioCallbackLocked(context.applicationContext)
                releaseWakeLockLocked()
            }
        }
    }

    fun onSpeakerphoneChanged(context: Context, speaker: Boolean) {
        synchronized(lock) {
            appContext = context.applicationContext
            speakerOn = speaker
            if (callActive) {
                reconcileLocked(context.applicationContext)
            } else {
                releaseWakeLockLocked()
            }
        }
    }

    fun stopCall(context: Context) {
        synchronized(lock) {
            callActive = false
            speakerOn = false
            unregisterAudioCallbackLocked(context.applicationContext)
            releaseWakeLockLocked()
        }
    }

    private fun reconcileLocked(context: Context) {
        val shouldHold = callActive && mode == "voice" && !speakerOn && !hasExternalHeadset(context)
        if (shouldHold) {
            acquireWakeLockLocked(context)
        } else {
            releaseWakeLockLocked()
        }
    }

    private fun hasExternalHeadset(context: Context): Boolean {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
        return try {
            val devices = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            devices.any { info ->
                when (info.type) {
                    AudioDeviceInfo.TYPE_WIRED_HEADSET,
                    AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
                    AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
                    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
                    AudioDeviceInfo.TYPE_USB_HEADSET,
                    AudioDeviceInfo.TYPE_USB_DEVICE -> true
                    else -> Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                        (info.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                            info.type == AudioDeviceInfo.TYPE_BLE_SPEAKER)
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Unable to inspect external audio devices", e)
            false
        }
    }

    private fun acquireWakeLockLocked(context: Context) {
        if (proximityWakeLock?.isHeld == true) return
        val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
        try {
            if (!powerManager.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {
                return
            }
            val wl = proximityWakeLock ?: powerManager.newWakeLock(
                PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK,
                "EidolonCompanion:ProximityScreenOff",
            ).apply {
                setReferenceCounted(false)
            }
            proximityWakeLock = wl
            if (!wl.isHeld) {
                wl.acquire(MAX_LOCK_MS)
            }
        } catch (e: Exception) {
            Log.w(TAG, "Unable to acquire PROXIMITY_SCREEN_OFF_WAKE_LOCK", e)
        }
    }

    private fun releaseWakeLockLocked() {
        val wl = proximityWakeLock ?: return
        try {
            if (wl.isHeld) {
                wl.release()
            }
        } catch (e: Exception) {
            Log.w(TAG, "Unable to release PROXIMITY_SCREEN_OFF_WAKE_LOCK", e)
        }
    }

    private fun registerAudioCallbackLocked(context: Context) {
        if (audioCallback != null) return
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        val cb = object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
                synchronized(lock) {
                    val ctx = appContext ?: return
                    if (callActive) reconcileLocked(ctx)
                }
            }

            override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
                synchronized(lock) {
                    val ctx = appContext ?: return
                    if (callActive) reconcileLocked(ctx)
                }
            }
        }
        try {
            audioManager.registerAudioDeviceCallback(cb, null)
            audioCallback = cb
        } catch (e: Exception) {
            Log.w(TAG, "Unable to register AudioDeviceCallback", e)
        }
    }

    private fun unregisterAudioCallbackLocked(context: Context) {
        val cb = audioCallback ?: return
        audioCallback = null
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        try {
            audioManager.unregisterAudioDeviceCallback(cb)
        } catch (_: Exception) {
        }
    }
}
