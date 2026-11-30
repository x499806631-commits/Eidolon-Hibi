package app.eidolon.companion

import android.content.Context
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Lightweight background worker polling `/api/conversations/latest` with the mirrored Bearer token
 * to deliver lock-screen notifications when an idol sends a new `unseen_reach_out`.
 */
class ReachOutCheckWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val cfg = ReachOutStore.readConfig(applicationContext)
        if (!cfg.enabled || cfg.serverUrl.isBlank() || cfg.token.isBlank()) {
            return@withContext Result.success()
        }

        val (status, body) = httpGetJson("${cfg.serverUrl}/api/conversations/latest", cfg.token)
        if (status == 401) {
            Log.w(TAG, "Bearer token rejected (401); pausing background reach-out worker")
            ReachOutStore.clearAuth(applicationContext)
            return@withContext Result.success()
        }
        if (status !in 200..299 || body == null) {
            // Home PC may be offline or switching Wi-Fi/VPN; skip quietly until next scheduled run.
            return@withContext Result.success()
        }

        try {
            val latest = JSONArray(body)
            var refreshedChars = false
            for (i in 0 until latest.length()) {
                val item = latest.optJSONObject(i) ?: continue
                if (!item.optBoolean("unseen_reach_out", false)) continue

                val charId = item.optString("character_id", "").trim()
                val last = item.optJSONObject("last_message") ?: continue
                val createdAt = last.optString("created_at", "").trim()
                if (charId.isBlank() || createdAt.isBlank()) continue
                if (ReachOutStore.hasNotified(applicationContext, charId, createdAt)) continue

                var meta = ReachOutStore.getCharacterMeta(applicationContext, charId)
                if (meta == null && !refreshedChars) {
                    refreshedChars = true
                    refreshCharactersCache(cfg.serverUrl, cfg.token)
                    meta = ReachOutStore.getCharacterMeta(applicationContext, charId)
                }

                val displayName = meta?.name ?: charId
                val avatarUrl = meta?.avatarUrl
                val preview = formatPreview(last)

                val posted = ReachOutNotifier.show(
                    context = applicationContext,
                    characterId = charId,
                    characterName = displayName,
                    messageText = preview,
                    avatarUrl = avatarUrl,
                )
                if (posted) {
                    ReachOutStore.markNotified(applicationContext, charId, createdAt)
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Failed to parse latest conversations for reach-out check", e)
        }

        Result.success()
    }

    private fun refreshCharactersCache(serverUrl: String, token: String) {
        val (status, body) = httpGetJson("$serverUrl/api/characters", token)
        if (status !in 200..299 || body == null) return
        try {
            val list = JSONArray(body)
            val map = JSONObject()
            for (i in 0 until list.length()) {
                val c = list.optJSONObject(i) ?: continue
                val id = c.optString("id", "").trim()
                val name = c.optString("name", "").trim()
                if (id.isBlank() || name.isBlank()) continue
                val rawAvatar = c.optString("avatar_url", "").trim()
                val resolvedAvatar = resolveAvatarUrl(rawAvatar, serverUrl)
                val entry = JSONObject().put("name", name)
                if (!resolvedAvatar.isNullOrBlank()) {
                    entry.put("avatarUrl", resolvedAvatar)
                }
                map.put(id, entry)
            }
            ReachOutStore.saveCharactersMap(applicationContext, map)
        } catch (_: Exception) {
        }
    }

    private fun resolveAvatarUrl(raw: String, serverUrl: String): String? {
        if (raw.isBlank()) return null
        if (raw.startsWith("/")) return "$serverUrl$raw"
        return raw
    }

    private fun formatPreview(last: JSONObject): String {
        val hasPhoto = last.optBoolean("photo", false)
        val zh = last.optString("zh", "").trim()
        val ja = last.optString("ja", "").trim()
        val text = last.optString("text", "").trim()
        val body = when {
            zh.isNotBlank() -> zh
            ja.isNotBlank() -> ja
            text.isNotBlank() -> text
            else -> "给你发来了一条新消息"
        }
        return if (hasPhoto) "[发来一张照片] $body" else body
    }

    private fun httpGetJson(urlString: String, token: String): Pair<Int, String?> {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlString).openConnection() as? HttpURLConnection)?.apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Accept", "application/json")
            }
            if (conn == null) return Pair(-1, null)
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }
            Pair(code, text)
        } catch (_: Exception) {
            Pair(-1, null)
        } finally {
            conn?.disconnect()
        }
    }

    companion object {
        private const val TAG = "ReachOutCheckWorker"
    }
}
