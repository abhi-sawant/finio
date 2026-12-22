package com.slowatcoding.finio.ui.common

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.slowatcoding.finio.core.calc.LedgerView
import com.slowatcoding.finio.core.calc.ledgerView
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.di.appContainer
import java.time.LocalDate

/** The current day, updated at midnight and whenever the app comes back (web `useToday`). */
@Composable
fun rememberToday(): LocalDate {
    val today by appContainer().today.collectAsStateWithLifecycle()
    return today
}

/**
 * The accounts and transactions a screen should show figures from, as opposed to the raw store
 * lists (which editing still uses). Rebuilt when the day changes. Port of `useLedger`.
 */
@Composable
fun rememberLedger(): LedgerView {
    val state by collectFinanceState()
    val today = rememberToday()
    return remember(state.accounts, state.transactions, state.debtEntries, today) {
        ledgerView(state.accounts, state.transactions, state.debtEntries, nowInstant())
    }
}
