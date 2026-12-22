package com.slowatcoding.finio.platform.alerts

import com.slowatcoding.finio.core.share.PaymentAlert
import com.slowatcoding.finio.core.share.addAlert
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.Serializable

@Serializable
data class PersistedPaymentAlerts(
    /** Collecting is off until the user turns it on here *and* grants Android's notification access. */
    val enabled: Boolean = false,
    val alerts: List<PaymentAlert> = emptyList(),
)

/**
 * The payment inbox: payments spotted in notifications, waiting for the user. In a file of its own and
 * never in `Settings` or the finance store, so none of it reaches a backup.
 */
class PaymentAlertStore(private val persist: (PersistedPaymentAlerts) -> Unit) {
    private val _state = MutableStateFlow(PersistedPaymentAlerts())
    val state: StateFlow<PersistedPaymentAlerts> = _state.asStateFlow()

    fun hydrate(stored: PersistedPaymentAlerts?) {
        if (stored != null) _state.value = stored
    }

    fun setEnabled(enabled: Boolean) = change { it.copy(enabled = enabled) }

    /** Files [alert], unless it is one the inbox already has. */
    fun add(alert: PaymentAlert) = change { it.copy(alerts = addAlert(it.alerts, alert)) }

    fun remove(id: String) = change { s -> s.copy(alerts = s.alerts.filter { it.id != id }) }

    /** Puts back what [remove] or [clear] took, newest first. */
    fun restore(alerts: List<PaymentAlert>) = change { s ->
        val here = s.alerts.mapTo(HashSet()) { it.id }
        s.copy(alerts = (s.alerts + alerts.filter { it.id !in here }).sortedByDescending { it.receivedAt })
    }

    fun clear() = change { it.copy(alerts = emptyList()) }

    private fun change(transform: (PersistedPaymentAlerts) -> PersistedPaymentAlerts) {
        val before = _state.value
        _state.update(transform)
        if (_state.value != before) persist(_state.value)
    }
}
