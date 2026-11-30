package app.eidolon.companion

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Foreground service keeping microphone capture, CPU, and Wi-Fi alive while the screen is locked
 * during a WebRTC voice/video call. Strictly uses FOREGROUND_SERVICE_TYPE_MICROPHONE (never
 * phoneCall) to stay fully compliant with Android 14/15 non-dialer restrictions.
 */
class CallForegroundService : Service() {

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!hasRecordAudioPermission(this)) {
            Log.w(TAG, "RECORD_AUDIO permission missing; refusing to start microphone foreground service")
            stopSelf()
            return START_NOT_STICKY
        }

        val characterName = intent?.getStringExtra(EXTRA_CHARACTER_NAME)?.takeIf { it.isNotBlank() } ?: "283 偶像"
        val mode = if (intent?.getStringExtra(EXTRA_CALL_MODE) == "video") "video" else "voice"

        ensureNotificationChannel()
        val notification = buildNotification(characterName, mode)

        try {
            val serviceType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            } else {
                0
            }
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, serviceType)
        } catch (e: SecurityException) {
            Log.e(TAG, "Failed to enter microphone foreground service", e)
            stopSelf()
            return START_NOT_STICKY
        }

        acquireLocks()
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        releaseLocks()
        ProximityScreenController.stopCall(this)
        resetAudioRouting(this)
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        stopSelf()
        super.onTaskRemoved(rootIntent)
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "实时语音与视频通话",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "保持锁屏或后台期间的 SC Line 实时连麦不断线"
            setShowBadge(false)
            setSound(null, null)
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(characterName: String, mode: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            action = Intent.ACTION_MAIN
            addCategory(Intent.CATEGORY_LAUNCHER)
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val pendingIntent = PendingIntent.getActivity(this, 0, openIntent, pendingFlags)

        val modeLabel = if (mode == "video") "视频通话中" else "语音通话中"
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_call)
            .setContentTitle("正在与 $characterName $modeLabel")
            .setContentText("点击返回 SC Line")
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(pendingIntent)
            .build()
    }

    private fun acquireLocks() {
        try {
            if (wakeLock?.isHeld != true) {
                val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager
                wakeLock = powerManager?.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "EidolonCompanion:CallWakeLock",
                )?.apply {
                    setReferenceCounted(false)
                    // 4-hour safety cap so a stuck lock can never drain battery forever
                    acquire(4L * 60L * 60L * 1000L)
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Unable to acquire WakeLock", e)
        }

        try {
            if (wifiLock?.isHeld != true) {
                val wifiManager = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
                val lockMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                } else {
                    @Suppress("DEPRECATION")
                    WifiManager.WIFI_MODE_FULL_HIGH_PERF
                }
                wifiLock = wifiManager?.createWifiLock(lockMode, "EidolonCompanion:CallWifiLock")?.apply {
                    setReferenceCounted(false)
                    acquire()
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Unable to acquire WifiLock", e)
        }
    }

    private fun releaseLocks() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {
        } finally {
            wakeLock = null
        }

        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
        } catch (_: Exception) {
        } finally {
            wifiLock = null
        }
    }

    companion object {
        private const val TAG = "CallForegroundService"
        private const val CHANNEL_ID = "eidolon_call_channel"
        private const val NOTIFICATION_ID = 28301
        const val EXTRA_CHARACTER_NAME = "characterName"
        const val EXTRA_CALL_MODE = "mode"

        fun hasRecordAudioPermission(context: Context): Boolean {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.RECORD_AUDIO,
            ) == PackageManager.PERMISSION_GRANTED
        }

        fun start(context: Context, characterName: String, mode: String): Boolean {
            if (!hasRecordAudioPermission(context)) {
                Log.w(TAG, "Skipping CallForegroundService start because RECORD_AUDIO is not granted")
                return false
            }
            val intent = Intent(context, CallForegroundService::class.java).apply {
                putExtra(EXTRA_CHARACTER_NAME, characterName)
                putExtra(EXTRA_CALL_MODE, mode)
            }
            return try {
                ContextCompat.startForegroundService(context, intent)
                true
            } catch (e: Exception) {
                Log.e(TAG, "Unable to start CallForegroundService", e)
                false
            }
        }

        fun stop(context: Context) {
            try {
                context.stopService(Intent(context, CallForegroundService::class.java))
            } catch (_: Exception) {
            }
        }

        fun resetAudioRouting(context: Context) {
            try {
                val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    audioManager.clearCommunicationDevice()
                } else {
                    @Suppress("DEPRECATION")
                    audioManager.isSpeakerphoneOn = false
                }
                audioManager.mode = AudioManager.MODE_NORMAL
            } catch (e: Exception) {
                Log.w(TAG, "Failed to reset AudioManager routing", e)
            }
        }
    }
}
