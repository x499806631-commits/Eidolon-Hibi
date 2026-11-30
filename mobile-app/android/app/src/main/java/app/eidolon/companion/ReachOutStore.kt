package app.eidolon.companion

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * SharedPreferences-backed bridge between the WebView frontend and native Android WorkManager.
 * Mirrors connection credentials, character display metadata, and notified reach-out timestamps
 * so background checks can run even when the WebView is suspended or closed.
 */
object ReachOutStore {
    private const val TAG = "ReachOutStore"
    private const val PREFS_NAME = "sc_line_bg_store"
    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_TOKEN = "token"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_CHARACTERS_JSON = "characters_json"
    private const val KEY_NOTIFIED_JSON = "notified_json"

    private const val PERIODIC_WORK_NAME = "sc_line_reach_out_periodic"
    private const val IMMEDIATE_WORK_NAME = "sc_line_reach_out_immediate"

    data class Config(
        val serverUrl: String,
        val token: String,
        val enabled: Boolean,
    )

    data class CharacterMeta(
        val name: String,
        val avatarUrl: String?,
    )

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun readConfig(context: Context): Config {
        val p = prefs(context)
        return Config(
            serverUrl = (p.getString(KEY_SERVER_URL, "") ?: "").trim().trimEnd('/'),
            token = (p.getString(KEY_TOKEN, "") ?: "").trim(),
            enabled = p.getBoolean(KEY_ENABLED, true),
        )
    }

    fun saveConfig(
        context: Context,
        serverUrl: String,
        token: String,
        enabled: Boolean,
        charactersJson: String?,
        seedNotifiedJson: String?,
    ) {
        val cleanUrl = serverUrl.trim().trimEnd('/')
        val cleanToken = token.trim()
        val p = prefs(context)
        val editor = p.edit()
            .putString(KEY_SERVER_URL, cleanUrl)
            .putString(KEY_TOKEN, cleanToken)
            .putBoolean(KEY_ENABLED, enabled)

        if (!charactersJson.isNullOrBlank()) {
            editor.putString(KEY_CHARACTERS_JSON, charactersJson)
        }

        // Merge any baseline-known reach-out timestamps from the frontend so existing unseen items
        // already visible in the app do not trigger duplicate lock-screen alerts on first sync.
        if (!seedNotifiedJson.isNullOrBlank()) {
            val merged = readNotifiedMap(context)
            try {
                val incoming = JSONObject(seedNotifiedJson)
                val keys = incoming.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    val ts = incoming.optString(key, "")
                    if (ts.isNotBlank()) {
                        merged.put(key, ts)
                    }
                }
                editor.putString(KEY_NOTIFIED_JSON, merged.toString())
            } catch (e: Exception) {
                Log.w(TAG, "Ignoring malformed seedNotifiedJson", e)
            }
        }

        editor.apply()
        scheduleOrCancelWorker(context)
    }

    fun clearAuth(context: Context) {
        prefs(context).edit()
            .remove(KEY_SERVER_URL)
            .remove(KEY_TOKEN)
            .remove(KEY_NOTIFIED_JSON)
            .apply()
        cancelWorkers(context)
    }

    fun saveCharactersMap(context: Context, map: JSONObject) {
        prefs(context).edit().putString(KEY_CHARACTERS_JSON, map.toString()).apply()
    }

    fun getCharacterMeta(context: Context, characterId: String): CharacterMeta? {
        val raw = prefs(context).getString(KEY_CHARACTERS_JSON, null) ?: return null
        return try {
            val root = JSONObject(raw)
            val obj = root.optJSONObject(characterId) ?: return null
            val name = obj.optString("name", "").trim()
            if (name.isBlank()) return null
            val avatar = obj.optString("avatarUrl", "").trim().ifBlank { null }
            CharacterMeta(name = name, avatarUrl = avatar)
        } catch (_: Exception) {
            null
        }
    }

    fun hasNotified(context: Context, characterId: String, createdAt: String): Boolean {
        val map = readNotifiedMap(context)
        return map.optString(characterId, "") == createdAt
    }

    fun markNotified(context: Context, characterId: String, createdAt: String) {
        val map = readNotifiedMap(context)
        map.put(characterId, createdAt)
        prefs(context).edit().putString(KEY_NOTIFIED_JSON, map.toString()).apply()
    }

    private fun readNotifiedMap(context: Context): JSONObject {
        val raw = prefs(context).getString(KEY_NOTIFIED_JSON, null) ?: return JSONObject()
        return try {
            JSONObject(raw)
        } catch (_: Exception) {
            JSONObject()
        }
    }

    fun scheduleOrCancelWorker(context: Context) {
        val cfg = readConfig(context)
        if (!cfg.enabled || cfg.serverUrl.isBlank() || cfg.token.isBlank()) {
            cancelWorkers(context)
            return
        }
        try {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val request = PeriodicWorkRequestBuilder<ReachOutCheckWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
                PERIODIC_WORK_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                request,
            )
        } catch (e: Exception) {
            Log.w(TAG, "Unable to schedule periodic reach-out worker", e)
        }
    }

    fun enqueueImmediateCheck(context: Context) {
        val cfg = readConfig(context)
        if (!cfg.enabled || cfg.serverUrl.isBlank() || cfg.token.isBlank()) return
        try {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val request = OneTimeWorkRequestBuilder<ReachOutCheckWorker>()
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                IMMEDIATE_WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                request,
            )
        } catch (e: Exception) {
            Log.w(TAG, "Unable to enqueue immediate reach-out check", e)
        }
    }

    fun cancelWorkers(context: Context) {
        try {
            val wm = WorkManager.getInstance(context.applicationContext)
            wm.cancelUniqueWork(PERIODIC_WORK_NAME)
            wm.cancelUniqueWork(IMMEDIATE_WORK_NAME)
        } catch (_: Exception) {
        }
    }
}
