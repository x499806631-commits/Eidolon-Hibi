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
 * - Runtime RECORD_AUDIO / CAMERA / POST_NOTIFICATIONS permission prompts
 * - Foreground microphone service so calls keep running when the screen locks
 * - Earpiece proximity screen-off lock during pure voice calls (auto-released on video/speaker/headset)
 * - AudioManager routing between earpiece / Bluetooth headset / speakerphone
 * - Background WorkManager reach-out notifications + tap-to-open character deep linking
 */
@CapacitorPlugin(
    name = "CallBridge",
    permissions = [
        Permission(alias = "microphone", strings = [Manifest.permission.RECORD_AUDIO]),
        Permission(alias = "camera", strings = [Manifest.permission.CAMERA]),
        Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS]),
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
    fun ensureNotificationPermission(call: PluginCall) {
        if (ReachOutNotifier.hasNotificationPermission(context)) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            requestPermissionForAlias("notifications", call, "notificationPermissionCallback")
        } else {
            call.resolve(JSObject().put("granted", true))
        }
    }

    @PermissionCallback
    private fun notificationPermissionCallback(call: PluginCall) {
        val granted = ReachOutNotifier.hasNotificationPermission(context)
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun startCallService(call: PluginCall) {
        val characterName = call.getString("characterName")?.takeIf { it.isNotBlank() } ?: "283 偶像"
        val mode = if (call.getString("mode") == "video") "video" else "voice"
        val speaker = if (call.hasOption("speakerOn")) call.getBoolean("speakerOn") else null
        val started = CallForegroundService.start(context, characterName, mode)
        ProximityScreenController.onCallStateChanged(context, active = true, callMode = mode, speaker = speaker)
        call.resolve(JSObject().put("started", started))
    }

    @PluginMethod
    fun stopCallService(call: PluginCall) {
        ProximityScreenController.stopCall(context)
        CallForegroundService.stop(context)
        CallForegroundService.resetAudioRouting(context)
        call.resolve()
    }

    @PluginMethod
    fun setSpeakerphone(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) ?: false
        val applied = applySpeakerphoneRouting(enabled)
        ProximityScreenController.onSpeakerphoneChanged(context, applied)
        val result = JSObject()
            .put("enabled", applied)
            .put("speakerOn", applied)
        call.resolve(result)
    }

    @PluginMethod
    fun syncReachOutConfig(call: PluginCall) {
        val serverUrl = call.getString("serverUrl") ?: ""
        val token = call.getString("token") ?: ""
        val enabled = call.getBoolean("enabled", true) ?: true
        val charactersJson = call.getString("charactersJson")
        val seedNotifiedJson = call.getString("seedNotifiedJson")

        if (serverUrl.isBlank() || token.isBlank()) {
            ReachOutStore.clearAuth(context)
        } else {
            ReachOutStore.saveConfig(
                context = context,
                serverUrl = serverUrl,
                token = token,
                enabled = enabled,
                charactersJson = charactersJson,
                seedNotifiedJson = seedNotifiedJson,
            )
        }
        call.resolve()
    }

    @PluginMethod
    fun triggerReachOutCheck(call: PluginCall) {
        ReachOutStore.enqueueImmediateCheck(context)
        call.resolve()
    }

    @PluginMethod
    fun sendTestNotification(call: PluginCall) {
        val characterId = call.getString("characterId")
        val characterName = call.getString("characterName")?.takeIf { it.isNotBlank() } ?: "櫻木真乃"
        val messageText = call.getString("messageText")?.takeIf { it.isNotBlank() }
            ?: "プロデューサーさん、聞こえますか？（收到这条通知说明锁屏提醒已正常生效）"
        val avatarUrl = call.getString("avatarUrl")

        Thread {
            val sent = ReachOutNotifier.show(
                context = context.applicationContext,
                characterId = characterId,
                characterName = characterName,
                messageText = messageText,
                avatarUrl = avatarUrl,
                isTest = true,
            )
            call.resolve(JSObject().put("sent", sent))
        }.start()
    }

    @PluginMethod
    fun consumeLaunchCharacter(call: PluginCall) {
        val targetId = MainActivity.consumePendingCharacterId()
        val result = JSObject()
        if (targetId != null) {
            result.put("characterId", targetId)
        } else {
            result.put("characterId", JSObject.NULL)
        }
        call.resolve(result)
    }

    override fun handleOnDestroy() {
        ProximityScreenController.stopCall(context)
        CallForegroundService.stop(context)
        CallForegroundService.resetAudioRouting(context)
        super.handleOnDestroy()
    }

    private fun maybeRequestNotificationPermissionNonBlocking() {
        if (requestedNotificationOnce || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        if (ReachOutNotifier.hasNotificationPermission(context)) return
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
