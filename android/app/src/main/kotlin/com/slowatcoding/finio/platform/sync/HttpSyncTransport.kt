package com.slowatcoding.finio.platform.sync

import com.slowatcoding.finio.core.model.FinioJson
import com.slowatcoding.finio.core.sync.KeyUpload
import com.slowatcoding.finio.core.sync.PullPage
import com.slowatcoding.finio.core.sync.PushAnswer
import com.slowatcoding.finio.core.sync.PushBody
import com.slowatcoding.finio.core.sync.ServerState
import com.slowatcoding.finio.core.sync.SyncHttpException
import com.slowatcoding.finio.core.sync.SyncTransport
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

// The sync routes (spec/sync.md section 7). Apart from [FinioApi] because sync treats answers
// differently: a 2xx it cannot read is a failure (never `{}`), and every request has 30 s in all.

/**
 * A refused request throws [SyncHttpException]. One with no answer, or with a 2xx that is not what
 * the route promises (a captive portal's page, say), throws [IOException]: it never passes for data.
 */
class HttpSyncTransport(
    baseUrl: String,
    /** The signed-in account's token, or null. */
    private val token: () -> String?,
    /** The server rejected this token. */
    private val onUnauthorized: (String) -> Unit,
    private val client: OkHttpClient = syncClient(),
) : SyncTransport {
    private val baseUrl = baseUrl.trimEnd('/')

    /** True, false (no such route), or null when there was no usable answer. */
    suspend fun capabilities(): Boolean? = try {
        val (status, text) = send("GET", "/capabilities", null, bearer = null)
        when {
            status == 404 -> false
            status !in 200..299 -> null
            else -> if (((Json.parseToJsonElement(text) as? JsonObject)?.get("sync") as? JsonPrimitive)?.content == "1") true else null
        }
    } catch (_: IOException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }

    /** Drops the requests in the air: turning sync off must not wait out a hung network. */
    fun cancelAll() = client.dispatcher.cancelAll()

    override suspend fun getState(): ServerState? = try {
        call("GET", "/sync", null, ServerState.serializer())
    } catch (e: SyncHttpException) {
        if (e.status == 404) null else throw e
    }

    override suspend fun putState(body: KeyUpload): ServerState =
        call("PUT", "/sync", FinioJson.encodeToString(KeyUpload.serializer(), body), ServerState.serializer())

    override suspend fun deleteState() {
        answer("DELETE", "/sync", null)
    }

    override suspend fun pull(since: Long, from: Long, limit: Int): PullPage =
        call("GET", "/sync/rows?since=$since&from=$from&limit=$limit", null, PullPage.serializer())

    override suspend fun push(body: PushBody): PushAnswer =
        call("POST", "/sync/rows", FinioJson.encodeToString(PushBody.serializer(), body), PushAnswer.serializer())

    private suspend fun <T> call(method: String, path: String, body: String?, serializer: KSerializer<T>): T {
        val text = answer(method, path, body)
        return try {
            FinioJson.decodeFromString(serializer, text)
        } catch (e: IllegalArgumentException) {
            throw IOException("Not an answer from Finio", e)
        }
    }

    private suspend fun answer(method: String, path: String, body: String?): String {
        val used = token()
        if (used.isNullOrEmpty()) throw SyncHttpException(401)
        val (status, text) = send(method, path, body, used)
        if (status in 200..299) return text
        if (status == 401) onUnauthorized(used)
        val message = runCatching {
            ((Json.parseToJsonElement(text) as? JsonObject)?.get("error") as? JsonPrimitive)?.takeIf { it.isString }?.content
        }.getOrNull()
        throw SyncHttpException(status, message)
    }

    private suspend fun send(method: String, path: String, body: String?, bearer: String?): Pair<Int, String> {
        val builder = Request.Builder().url("$baseUrl$path").header("Content-Type", "application/json")
        if (bearer != null) builder.header("Authorization", "Bearer $bearer")
        builder.method(method, body?.toRequestBody(JSON_MEDIA))
        val call = client.newCall(builder.build())
        return suspendCancellableCoroutine { continuation ->
            continuation.invokeOnCancellation { call.cancel() }
            call.enqueue(
                object : Callback {
                    override fun onFailure(call: Call, e: IOException) = continuation.resumeWithException(e)

                    override fun onResponse(call: Call, response: Response) {
                        // The body is read here, on OkHttp's thread; it can fail like the request can.
                        try {
                            continuation.resume(response.use { it.code to it.body.string() })
                        } catch (e: IOException) {
                            continuation.resumeWithException(e)
                        }
                    }
                },
            )
        }
    }

    companion object {
        private val JSON_MEDIA = "application/json".toMediaType()

        fun syncClient(): OkHttpClient = OkHttpClient.Builder().callTimeout(30, TimeUnit.SECONDS).build()
    }
}
