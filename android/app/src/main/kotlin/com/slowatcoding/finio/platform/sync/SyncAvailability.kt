package com.slowatcoding.finio.platform.sync

import com.slowatcoding.finio.platform.storage.JsonFileStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer

/**
 * Whether the server has sync (`GET /capabilities`, spec/sync-ui.md section 1). A yes or no is
 * remembered per server address; no answer keeps the last one. Outside `Settings`.
 */
class SyncAvailability(
    private val file: JsonFileStore,
    private val server: String,
    private val ask: suspend () -> Boolean?,
) {
    private val serializer = MapSerializer(String.serializer(), Boolean.serializer())
    private val _state = MutableStateFlow<Boolean?>(null)

    /** Null until a server has ever answered. */
    val state: StateFlow<Boolean?> = _state.asStateFlow()

    fun hydrate() {
        _state.value = file.read(serializer)?.get(server)
    }

    /** Asks again and returns what is known now. */
    suspend fun refresh(): Boolean? {
        val answer = ask() ?: return _state.value
        _state.value = answer
        withContext(Dispatchers.IO) {
            runCatching { file.write(serializer, file.read(serializer).orEmpty() + (server to answer)) }
        }
        return answer
    }
}
