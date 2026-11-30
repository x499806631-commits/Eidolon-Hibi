package app.eidolon.companion

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.net.HttpURLConnection
import java.net.URL

/**
 * Renders high-priority lock-screen / status-bar notifications when an idol sends a proactive
 * reach-out message or outing photo. Tapping a notification opens SC Line straight into that
 * character's chat room.
 */
object ReachOutNotifier {
    private const val TAG = "ReachOutNotifier"
    const val CHANNEL_ID = "sc_line_reach_out_channel"
    const val EXTRA_OPEN_CHARACTER_ID = "openCharacterId"
    private const val TEST_NOTIFICATION_ID = 28399

    fun hasNotificationPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS,
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "偶像主动搭话消息",
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = "锁屏或后台时提醒 283 偶像主动发来的消息与照片"
            setShowBadge(true)
            enableVibration(true)
            lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
        }
        manager.createNotificationChannel(channel)
    }

    fun show(
        context: Context,
        characterId: String?,
        characterName: String,
        messageText: String,
        avatarUrl: String? = null,
        isTest: Boolean = false,
    ): Boolean {
        if (!hasNotificationPermission(context)) {
            Log.w(TAG, "POST_NOTIFICATIONS not granted; skipping reach-out alert")
            return false
        }
        ensureChannel(context)

        val openIntent = Intent(context, MainActivity::class.java).apply {
            action = Intent.ACTION_MAIN
            addCategory(Intent.CATEGORY_LAUNCHER)
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            if (!characterId.isNullOrBlank()) {
                putExtra(EXTRA_OPEN_CHARACTER_ID, characterId)
            }
        }

        val notifId = if (isTest || characterId.isNullOrBlank()) {
            TEST_NOTIFICATION_ID
        } else {
            28400 + (characterId.hashCode() and 0x7FFF)
        }

        val pendingIntent = PendingIntent.getActivity(
            context,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val avatarBitmap = if (!avatarUrl.isNullOrBlank()) loadCircularAvatar(avatarUrl) else null

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_message)
            .setContentTitle(characterName)
            .setContentText(messageText)
            .setStyle(NotificationCompat.BigTextStyle().bigText(messageText))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setContentIntent(pendingIntent)

        if (avatarBitmap != null) {
            builder.setLargeIcon(avatarBitmap)
        }

        return try {
            NotificationManagerCompat.from(context).notify(notifId, builder.build())
            true
        } catch (e: SecurityException) {
            Log.w(TAG, "Notification blocked by SecurityException", e)
            false
        }
    }

    private fun loadCircularAvatar(rawUrl: String): Bitmap? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(rawUrl).openConnection() as? HttpURLConnection)?.apply {
                connectTimeout = 4000
                readTimeout = 4000
                instanceFollowRedirects = true
            }
            if (conn == null || conn.responseCode !in 200..299) return null
            val decoded = conn.inputStream.use { BitmapFactory.decodeStream(it) } ?: return null
            val size = 128
            val scaled = Bitmap.createScaledBitmap(decoded, size, size, true)
            if (scaled !== decoded) decoded.recycle()
            val output = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(output)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            val radius = size / 2f
            canvas.drawCircle(radius, radius, radius, paint)
            paint.xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_IN)
            canvas.drawBitmap(scaled, Rect(0, 0, size, size), Rect(0, 0, size, size), paint)
            scaled.recycle()
            output
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }
}
