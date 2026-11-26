package app.eidolon.companion

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.util.Log
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * Native Capacitor bridge backing `src/lib/nativeCallBridge.ts`:
 * - Runtime RECORD_AUDIO / CAMERA permission prompts (+ optional Android 13+ notification prompt)
 * - Foreground microphone service so calls keep running when the screen locks
 * - AudioManager routing between earpiece / Bluetooth headset / speakerphone
 */
@CapacitorPlugin(
    name = "CallBridge",
    permissions = [
        Permission(alias = "microphone", strings = [Manifest.permission.RECORD_AUDIO]),
        Permission(alias = "camera", strings = [Manifest.permission.CAMERA]),
    ],
)
class CallBridgePlugin : Plugin() {

    private var requestedNotificationOnce = false

    @PluginMethod
    fun ensureAudioPermission(call: PluginCall) {
        if (CallForegroundService.hasRecordAudioPermission(context)) {
            maybeRequestNotificationPermissionNonBlocking()
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias("microphone", call, "audioPermissionCallback")
    }

    @PermissionCallback
    private fun audioPermissionCallback(call: PluginCall) {
        val granted = CallForegroundService.hasRecordAudioPermission(context)
        if (granted) {
            maybeRequestNotificationPermissionNonBlocking()
        }
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun ensureCameraPermission(call: PluginCall) {
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CAMERA,
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias("camera", call, "cameraPermissionCallback")
    }

    @PermissionCallback
    private fun cameraPermissionCallback(call: PluginCall) {
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CAMERA,
        ) == PackageManager.PERMISSION_GRANTED
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun startCallService(call: PluginCall) {
        val characterName = call.getString("characterName")?.takeIf { it.isNotBlank() } ?: "283 偶像"
        val mode = if (call.getString("mode") == "video") "video" else "voice"
        val started = CallForegroundService.start(context, characterName, mode)
        call.resolve(JSObject().put("started", started))
    }

    @PluginMethod
    fun stopCallService(call: PluginCall) {
        CallForegroundService.stop(context)
        CallForegroundService.resetAudioRouting(context)
        call.resolve()
    }

    @PluginMethod
    fun setSpeakerphone(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) ?: false
        val applied = applySpeakerphoneRouting(enabled)
        val result = JSObject()
            .put("enabled", applied)
            .put("speakerOn", applied)
        call.resolve(result)
    }

    override fun handleOnDestroy() {
        CallForegroundService.stop(context)
        CallForegroundService.resetAudioRouting(context)
        super.handleOnDestroy()
    }

    private fun maybeRequestNotificationPermissionNonBlocking() {
        if (requestedNotificationOnce || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS,
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) return
        val hostActivity = activity ?: return
        requestedNotificationOnce = true
        try {
            ActivityCompat.requestPermissions(
                hostActivity,
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQ_NOTIFICATIONS,
            )
        } catch (e: Exception) {
            Log.w(TAG, "Optional POST_NOTIFICATIONS prompt skipped", e)
        }
    }

    private fun applySpeakerphoneRouting(enableSpeaker: Boolean): Boolean {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            ?: return enableSpeaker

        return try {
            audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val devices = audioManager.availableCommunicationDevices
                if (enableSpeaker) {
                    val speaker = devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
                    if (speaker != null) {
                        val ok = audioManager.setCommunicationDevice(speaker)
                        if (ok) return true
                    }
                    // Fallback if setCommunicationDevice returned false on an OEM ROM
                    @Suppress("DEPRECATION")
                    audioManager.isSpeakerphoneOn = true
                    true
                } else {
                    // Prefer connected Bluetooth or wired headset, otherwise built-in earpiece
                    val preferredOrder = listOf(
                        AudioDeviceInfo.TYPE_BLE_HEADSET,
                        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
                        AudioDeviceInfo.TYPE_USB_HEADSET,
                        AudioDeviceInfo.TYPE_WIRED_HEADSET,
                        AudioDeviceInfo.TYPE_BUILTIN_EARPIECE,
                    )
                    val target = preferredOrder.firstNotNullOfOrNull { targetType ->
                        devices.firstOrNull { it.type == targetType }
                    }
                    if (target != null) {
                        audioManager.setCommunicationDevice(target)
                    } else {
                        audioManager.clearCommunicationDevice()
                    }
                    false
                }
            } else {
                @Suppress("DEPRECATION")
                audioManager.isSpeakerphoneOn = enableSpeaker
                enableSpeaker
            }
        } catch (e: Exception) {
            Log.w(TAG, "Failed to update speakerphone routing to $enableSpeaker", e)
            enableSpeaker
        }
    }

    companion object {
        private const val TAG = "CallBridgePlugin"
        private const val REQ_NOTIFICATIONS = 28310
    }
}
