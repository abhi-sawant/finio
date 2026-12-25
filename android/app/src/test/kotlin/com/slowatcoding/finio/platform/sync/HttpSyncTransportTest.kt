package com.slowatcoding.finio.platform.sync

import com.slowatcoding.finio.core.sync.PushBody
import com.slowatcoding.finio.core.sync.SyncHttpException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class HttpSyncTransportTest {
    private var status = 200
    private var answer = "{}"
    private var failure: IOException? = null
    private val requests = mutableListOf<Request>()
    private val expired = mutableListOf<String>()

    private val client = OkHttpClient.Builder().addInterceptor { chain ->
        requests += chain.request()
        failure?.let { throw it }
        Response.Builder()
            .request(chain.request())
            .protocol(Protocol.HTTP_1_1)
            .code(status)
            .message("x")
            .body(answer.toResponseBody("application/json".toMediaType()))
            .build()
    }.build()

    private val transport = HttpSyncTransport("http://localhost/finio-api/", { "token" }, { expired += it }, client)

    private fun refused(block: suspend () -> Unit) = assertThrows(SyncHttpException::class.java) { runBlocking { block() } }

    @Test
    fun readsTheState() = runBlocking {
        answer = """{"seq":5,"purgedSeq":0,"minSchema":1,"bytesUsed":10,"keyId":"k","wrappedKey":"w","salt":"s","iterations":600000,"version":2,"new":1}"""
        assertEquals(2, transport.getState()!!.version)
        assertEquals("http://localhost/finio-api/sync", requests.last().url.toString())
        assertEquals("Bearer token", requests.last().header("Authorization"))
    }

    @Test
    fun noSyncSetUpIsNull() = runBlocking {
        status = 404
        answer = """{"error":"Sync is not set up."}"""
        assertNull(transport.getState())
    }

    @Test
    fun aRefusalCarriesItsStatusAndMessage() {
        status = 409
        answer = """{"error":"Changed elsewhere."}"""
        val error = refused { transport.pull(0, 0, 500) }
        assertEquals(409, error.status)
        assertEquals("Changed elsewhere.", error.serverMessage)
        assertEquals(emptyList<String>(), expired)
    }

    @Test
    fun a401MarksTheTokenItUsed() {
        status = 401
        answer = "not json"
        assertEquals(401, refused { transport.getState() }.status)
        assertEquals(listOf("token"), expired)
    }

    @Test
    fun aSuccessThatIsNotWhatTheRoutePromisesIsAFailure() {
        for (body in listOf("<html>Sign in to the Wi-Fi</html>", "{}", "")) {
            answer = body
            assertThrows(IOException::class.java) { runBlocking { transport.pull(0, 0, 500) } }
        }
    }

    @Test
    fun noAnswerStaysAnIoError() {
        failure = IOException("down")
        assertThrows(IOException::class.java) { runBlocking { transport.getState() } }
    }

    @Test
    fun cancelAllDropsTheRequestInTheAir() = runBlocking {
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val slow = OkHttpClient.Builder().addInterceptor { chain ->
            entered.countDown()
            release.await(10, TimeUnit.SECONDS)
            chain.proceed(chain.request())
        }.build()
        // Nothing listens on port 9: only the cancel decides the outcome.
        val hung = HttpSyncTransport("http://127.0.0.1:9", { "token" }, {}, slow)
        val request = async(Dispatchers.IO) { runCatching { hung.getState() }.exceptionOrNull() }
        assertTrue(entered.await(10, TimeUnit.SECONDS))
        hung.cancelAll()
        release.countDown()
        val error = request.await()
        assertTrue(error is IOException)
        assertEquals("Canceled", error!!.message)
    }

    @Test
    fun leavesOutAnAbsentMinSchema() = runBlocking {
        answer = """{"accepted":[],"conflicts":[],"head":0}"""
        transport.push(PushBody(keyId = "k", schema = 1, rows = emptyList()))
        val sent = Buffer().also { requests.last().body!!.writeTo(it) }.readUtf8()
        assertEquals("""{"keyId":"k","schema":1,"rows":[]}""", sent)
    }

    @Test
    fun capabilitiesIsYesNoOrUnknown() = runBlocking {
        answer = """{"sync":1}"""
        assertEquals(true, transport.capabilities())
        assertNull(requests.last().header("Authorization"))
        status = 404
        assertEquals(false, transport.capabilities())
        status = 500
        assertNull(transport.capabilities())
        status = 200
        answer = "<html>"
        assertNull(transport.capabilities())
        failure = IOException("down")
        assertNull(transport.capabilities())
    }
}
