package com.slowatcoding.finio.ui.screens.loans

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.compose.runtime.toMutableStateList
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.core.calc.activeAccounts
import com.slowatcoding.finio.core.calc.frequentCategoryIds
import com.slowatcoding.finio.core.calc.isCategoryValidForType
import com.slowatcoding.finio.core.calc.isPaymentAccount
import com.slowatcoding.finio.core.calc.miscLast
import com.slowatcoding.finio.core.data.MISC_CATEGORY_ID
import com.slowatcoding.finio.core.format.formatShortDate
import com.slowatcoding.finio.core.format.localDayKey
import com.slowatcoding.finio.core.format.todayKey
import com.slowatcoding.finio.core.js.iso
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.loan.LoanPrepaymentInput
import com.slowatcoding.finio.core.loan.LoanScheduleInput
import com.slowatcoding.finio.core.loan.buildAmortizationSchedule
import com.slowatcoding.finio.core.loan.calculateEmi
import com.slowatcoding.finio.core.loan.emiCoversInterest
import com.slowatcoding.finio.core.loan.tenureForEmi
import com.slowatcoding.finio.core.model.LoanRateChange
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.store.NewLoan
import com.slowatcoding.finio.core.util.DELETED_ELSEWHERE
import com.slowatcoding.finio.core.util.MAX_NAME_LENGTH
import com.slowatcoding.finio.core.util.isEditOfDeleted
import com.slowatcoding.finio.core.util.cleanText
import com.slowatcoding.finio.core.util.jsTrim
import com.slowatcoding.finio.core.util.stripLeading
import com.slowatcoding.finio.ui.common.BackButton
import com.slowatcoding.finio.ui.common.collectFinanceState
import com.slowatcoding.finio.ui.common.financeStore
import com.slowatcoding.finio.ui.common.rememberMoneyFormatter
import com.slowatcoding.finio.ui.common.rememberUnsavedGuard
import com.slowatcoding.finio.ui.common.undoToast
import com.slowatcoding.finio.ui.components.ButtonSize
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.CategoryPicker
import com.slowatcoding.finio.ui.components.CategoryTileData
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.FinioCard
import com.slowatcoding.finio.ui.components.FinioDatePicker
import com.slowatcoding.finio.ui.components.FinioDivider
import com.slowatcoding.finio.ui.components.FinioIconButton
import com.slowatcoding.finio.ui.components.FinioScreen
import com.slowatcoding.finio.ui.components.FinioSelect
import com.slowatcoding.finio.ui.components.FinioTextField
import com.slowatcoding.finio.ui.components.FormMaxWidth
import com.slowatcoding.finio.ui.components.HeaderIconButton
import com.slowatcoding.finio.ui.components.HeaderIconSpacer
import com.slowatcoding.finio.ui.components.HeaderIconTone
import com.slowatcoding.finio.ui.components.LocalConfirm
import com.slowatcoding.finio.ui.components.NumberPad
import com.slowatcoding.finio.ui.components.ScreenTitle
import com.slowatcoding.finio.ui.components.SelectOption
import com.slowatcoding.finio.ui.components.SwitchField
import com.slowatcoding.finio.ui.components.parseHexColor
import com.slowatcoding.finio.ui.components.toast
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.navigation.FinioNavigator
import com.slowatcoding.finio.ui.screens.budgets.FormField
import com.slowatcoding.finio.ui.screens.budgets.FormPills
import com.slowatcoding.finio.ui.screens.budgets.jsNumberString
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import kotlinx.coroutines.launch
import java.time.LocalDate

/** Loan/EMI in the default set — the sane default for a new loan's category. */
private const val DEFAULT_LOAN_CATEGORY_ID = "cat-27"
private const val DEFAULT_LOAN_CATEGORY_NAME = "Loan / EMI"

private val FLOAT_PREFIX = Regex("""^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?""")
private val INT_PREFIX = Regex("""^[+-]?\d+""")

/** JS `parseFloat(s) || 0`. */
internal fun parseFloatOrZero(s: String): Double =
    FLOAT_PREFIX.find(jsTrim(s))?.value?.toDoubleOrNull()?.takeIf { it.isFinite() } ?: 0.0

private class PastEmis(val count: Int, val total: Double)

/** One rate change as typed. */
private data class RateRow(val date: LocalDate? = null, val rate: String = "", val emi: String = "") {
    val isComplete get() = date != null && (FLOAT_PREFIX.find(jsTrim(rate))?.value?.toDoubleOrNull() ?: -1.0) >= 0
}

/** Keeps half-typed rate changes across a rotation, flattened to date, rate, EMI, date… */
private val RateRowsSaver = listSaver<SnapshotStateList<RateRow>, String>(
    save = { rows -> rows.flatMap { listOf(it.date?.toString() ?: "", it.rate, it.emi) } },
    restore = { flat ->
        flat.chunked(3) { (date, rate, emi) -> RateRow(date.ifEmpty { null }?.let(LocalDate::parse), rate, emi) }.toMutableStateList()
    },
)

/** The finished rows, oldest first, or null when there are none. */
private fun rateChangesFrom(rows: List<RateRow>): List<LoanRateChange>? = rows
    .filter { it.isComplete }
    .sortedBy { it.date }
    .map { row -> LoanRateChange(row.date!!.isoAtLocalMidnight(), parseFloatOrZero(row.rate), parseFloatOrZero(row.emi).takeIf { it > 0 }) }
    .ifEmpty { null }

/** A decimal field's filter: digits and one point. */
private fun decimalOnly(v: String) = v.filter { it.isDigit() || it == '.' }

/** JS `parseInt(s, 10) || 0`. */
private fun parseIntOrZero(s: String): Int = INT_PREFIX.find(jsTrim(s))?.value?.toIntOrNull() ?: 0

/**
 * Port of web/src/pages/AddLoan.tsx — routes `/add-loan` and `/edit-loan/:id`: name, principal on
 * the NumberPad, rate and tenure with a live EMI estimate (or the bank's own EMI), first EMI date,
 * paying account, category tiles and a floating rate's changes. "I already have it" asks for today's
 * outstanding, the EMI and the next date instead, and works out the months left. A new loan whose first EMI is already past offers "Log past EMIs as
 * transactions" → `addLoan(logPastEmis = true)` then `processRecurring()` with an Undo toast.
 *
 * @param loanId non-null on `/edit-loan/:id` (EditGuard-ed by the shell).
 */
@Composable
fun AddLoanScreen(nav: FinioNavigator, loanId: String?) {
    val store = financeStore()
    val state by collectFinanceState()
    val money = rememberMoneyFormatter()
    val confirm = LocalConfirm.current
    val scope = rememberCoroutineScope()
    val colors = FinioTheme.colors

    val categories = state.categories
    val existing = loanId?.let { id -> state.loans.find { it.id == id } }
    val openAccounts = remember(state.accounts) { activeAccounts(state.accounts).filter { isPaymentAccount(it) } }
    val expenseCategories = remember(categories) {
        miscLast(categories.filter { isCategoryValidForType(it, TransactionType.Expense) })
    }

    var name by rememberSaveable { mutableStateOf(existing?.name ?: "") }
    var principal by rememberSaveable { mutableStateOf(existing?.principal?.let(::jsNumberString) ?: "0") }
    var interestRate by rememberSaveable { mutableStateOf(existing?.interestRate?.let(::jsNumberString) ?: "") }
    var tenureMonths by rememberSaveable { mutableStateOf(existing?.tenureMonths?.toString() ?: "") }
    var emi by rememberSaveable { mutableStateOf(existing?.emi?.let(::jsNumberString) ?: "") }
    /** "I already have this loan": entered from today's outstanding instead of from the start. */
    var running by rememberSaveable { mutableStateOf(false) }
    val rateRows = rememberSaveable(saver = RateRowsSaver) {
        existing?.rateChanges.orEmpty()
            .map { RateRow(LocalDate.parse(localDayKey(it.date)), jsNumberString(it.interestRate), it.emi?.let(::jsNumberString) ?: "") }
            .toMutableStateList()
    }
    val frequentCategories = remember(state.transactions) { frequentCategoryIds(state.transactions, TransactionType.Expense) }
    var startDate by rememberSaveable { mutableStateOf(existing?.startDate?.let { LocalDate.parse(localDayKey(it)) }) }
    var accountId by rememberSaveable { mutableStateOf(existing?.accountId ?: openAccounts.firstOrNull()?.id ?: "") }
    var categoryId by rememberSaveable {
        mutableStateOf(
            existing?.categoryId
                ?: categories.find { it.id == DEFAULT_LOAN_CATEGORY_ID }?.id
                ?: categories.find { it.name == DEFAULT_LOAN_CATEGORY_NAME }?.id
                ?: MISC_CATEGORY_ID,
        )
    }
    var logPastEmis by rememberSaveable { mutableStateOf(false) }
    val entered = listOf(name, principal, interestRate, tenureMonths, emi, startDate, accountId, categoryId, rateRows.toList()).toString()
    val untouched = rememberSaveable { entered }
    val requestLeave = rememberUnsavedGuard(entered != untouched) { nav.back() }
    var submitting by remember { mutableStateOf(false) }

    val parsedPrincipal = parseFloatOrZero(principal)
    val parsedRate = parseFloatOrZero(interestRate)
    val parsedTenure = parseIntOrZero(tenureMonths)
    val parsedEmi = parseFloatOrZero(emi)
    // A loan already running is entered as what is left of it: today's outstanding and the bank's EMI
    // say how many months remain.
    val tenure = if (running) tenureForEmi(parsedPrincipal, parsedRate, parsedEmi) ?: 0 else parsedTenure
    val formulaEmi = calculateEmi(parsedPrincipal, parsedRate, tenure)
    val rateChanges = rateChangesFrom(rateRows)
    val terms = LoanScheduleInput(
        principal = parsedPrincipal,
        interestRate = parsedRate,
        tenureMonths = tenure,
        startDate = startDate?.isoAtLocalMidnight() ?: "",
        prepayments = state.loanPrepayments.filter { it.loanId == loanId }.map { LoanPrepaymentInput(it.amount, it.date) },
        // Null when it is the formula's, so clearing it while editing removes it.
        emi = parsedEmi.takeIf { it > 0 && it != formulaEmi },
        rateChanges = rateChanges,
    )
    val schedule = remember(terms) {
        if (terms.principal > 0 && terms.tenureMonths > 0 && terms.startDate.isNotEmpty()) buildAmortizationSchedule(terms) else emptyList()
    }
    val previewEmi = terms.emi ?: formulaEmi

    // A new loan whose first EMI date is already behind us: by default those EMIs were paid
    // outside Finio; the switch posts them as real expenses instead (same choice FD/RD offer).
    val pastEmis = remember(loanId, schedule) {
        if (loanId != null) return@remember null
        val now = nowInstant()
        schedule.filter { !iso(it.date).isAfter(now) }.takeIf { it.isNotEmpty() }
            ?.let { due -> PastEmis(due.size, roundMoney(due.sumOf { it.emi })) }
    }
    val accountName = openAccounts.find { it.id == accountId }?.name ?: "the account"

    fun handleSubmit() {
        if (submitting) return
        if (isEditOfDeleted(loanId, existing)) {
            toast.error(DELETED_ELSEWHERE)
            nav.back()
            return
        }
        if (jsTrim(name).isEmpty()) {
            toast.error("Enter a loan name")
            return
        }
        if (parsedPrincipal <= 0) {
            toast.error(if (running) "Enter what you still owe" else "Enter the loan amount")
            return
        }
        if (running && parsedEmi <= 0) {
            toast.error("Enter the EMI you pay")
            return
        }
        if (running && tenure <= 0) {
            toast.error("That EMI doesn't cover the interest. Check the amounts.")
            return
        }
        if (tenure <= 0) {
            toast.error("Enter the tenure in months")
            return
        }
        val day = startDate ?: run {
            toast.error(if (running) "Select the next EMI date" else "Select a start date")
            return
        }
        if (running && day.toString() < todayKey()) {
            toast.error("The next EMI date must be today or later")
            return
        }
        if (!rateRows.all { it.isComplete }) {
            toast.error("Finish or remove the incomplete rate change")
            return
        }
        if (!emiCoversInterest(terms)) {
            toast.error(
                if (rateChanges != null) "After a rate change the EMI doesn't cover the interest. Enter the new EMI."
                else "That EMI doesn't cover the interest. Check the amounts.",
            )
            return
        }
        if (accountId.isEmpty()) {
            toast.error("Select an account")
            return
        }
        if (categoryId.isEmpty()) {
            toast.error("Select a category")
            return
        }
        submitting = true

        val data = NewLoan(
            name = cleanText(name, MAX_NAME_LENGTH),
            principal = parsedPrincipal,
            interestRate = parsedRate,
            tenureMonths = tenure,
            startDate = day.isoAtLocalMidnight(),
            accountId = accountId,
            categoryId = categoryId,
            emi = terms.emi,
            rateChanges = rateChanges,
        )
        if (existing != null) {
            store.updateLoan(existing.id) {
                it.copy(
                    name = data.name, principal = data.principal, interestRate = data.interestRate,
                    tenureMonths = data.tenureMonths, startDate = data.startDate, accountId = data.accountId,
                    categoryId = data.categoryId, emi = data.emi, rateChanges = data.rateChanges,
                )
            }
            toast.success("Loan updated")
        } else {
            val logPast = pastEmis != null && logPastEmis
            store.addLoan(data, logPastEmis = logPast)
            val posted = if (logPast) store.processRecurring() else emptyList()
            if (posted.isNotEmpty()) {
                val ids = posted.map { it.id }
                undoToast("Loan added · posted ${posted.size} past EMI${if (posted.size == 1) "" else "s"}") {
                    store.bulkDeleteTransactions(ids)
                }
            } else {
                toast.success("Loan added")
            }
        }
        nav.back()
    }

    fun handleDelete() {
        val loan = existing ?: return
        scope.launch {
            val ok = confirm.confirm("Delete \"${loan.name}\"?", DELETE_LOAN_DESCRIPTION, confirmLabel = "Delete")
            if (ok) {
                store.deleteLoan(loan.id)
                nav.back()
            }
        }
    }

    FinioScreen(maxWidth = FormMaxWidth, header = {
        BackButton(nav, onBack = requestLeave)
        ScreenTitle(if (loanId != null) "Edit loan" else "Add loan")
        if (existing != null) {
            HeaderIconButton(LucideIcons.Trash2, "Delete loan", onClick = ::handleDelete, tone = HeaderIconTone.Destructive)
        } else {
            HeaderIconSpacer()
        }
    }) {
        if (loanId == null) {
            FormPills(
                options = listOf(false to "New loan", true to "I already have it"),
                selected = running,
                onSelect = { running = it },
            )
        }

        FinioCard(Modifier.fillMaxWidth()) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                if (running) {
                    Text(
                        "Copy these from your latest loan statement. Finio tracks the loan from today, so EMIs you already paid aren’t added.",
                        style = FinioType.caption,
                        color = colors.mutedForeground,
                    )
                }
                FormField("Loan name") {
                    FinioTextField(
                        name,
                        { name = stripLeading(it).take(MAX_NAME_LENGTH) },
                        Modifier.fillMaxWidth(),
                        placeholder = "e.g., Home Loan — HDFC",
                    )
                }
                FormField(if (running) "Outstanding today" else "Principal") { NumberPad(principal, { principal = it }) }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    FormField("Interest rate (% p.a.)", Modifier.weight(1f)) {
                        FinioTextField(
                            interestRate,
                            { interestRate = decimalOnly(it) },
                            Modifier.fillMaxWidth(),
                            placeholder = "e.g. 8.5",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        )
                    }
                    if (running) {
                        FormField("EMI you pay", Modifier.weight(1f)) {
                            FinioTextField(
                                emi,
                                { emi = decimalOnly(it) },
                                Modifier.fillMaxWidth(),
                                placeholder = "e.g. 8342",
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            )
                        }
                    } else {
                        FormField("Tenure (months)", Modifier.weight(1f)) {
                            FinioTextField(
                                tenureMonths,
                                { v -> tenureMonths = v.filter { it.isDigit() }.take(4) },
                                Modifier.fillMaxWidth(),
                                placeholder = "e.g. 240",
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            )
                        }
                    }
                }
                if (!running) {
                    FormField("Your bank’s EMI (optional)") {
                        FinioTextField(
                            emi,
                            { emi = decimalOnly(it) },
                            Modifier.fillMaxWidth(),
                            placeholder = if (formulaEmi > 0) jsNumberString(formulaEmi) else "If it differs from the estimate",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        )
                    }
                }
                if (previewEmi > 0) {
                    Column {
                        FinioDivider()
                        Row(
                            Modifier.fillMaxWidth().padding(top = 12.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.Bottom,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(if (terms.emi != null) "EMI" else "Estimated EMI", style = FinioType.label, color = colors.mutedForeground)
                                schedule.lastOrNull()?.let { last ->
                                    Text(
                                        "${schedule.size} EMI${if (schedule.size == 1) "" else "s"} · ends ${formatShortDate(last.date)}",
                                        style = FinioType.caption,
                                        color = colors.mutedForeground,
                                    )
                                }
                            }
                            Text(
                                buildAnnotatedString {
                                    append(money(previewEmi))
                                    withStyle(FinioType.label.toSpanStyle().copy(color = colors.mutedForeground)) { append("/month") }
                                },
                                style = FinioType.money,
                                color = colors.foreground,
                            )
                        }
                    }
                }
            }
        }

        FinioCard(Modifier.fillMaxWidth()) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                FormField(if (running) "Next EMI date" else "First EMI date") {
                    FinioDatePicker(
                        startDate,
                        { startDate = it },
                        Modifier.fillMaxWidth(),
                        placeholder = "Pick a date",
                        minDate = if (running) LocalDate.parse(todayKey()) else null,
                    )
                }
                FormField("Pay EMI from") {
                    if (openAccounts.isEmpty()) {
                        Text("Add an account first.", style = FinioType.caption, color = colors.destructive)
                    } else {
                        FinioSelect(
                            accountId.ifEmpty { null },
                            openAccounts.map { SelectOption(it.id, it.name) },
                            { accountId = it },
                            Modifier.fillMaxWidth(),
                            placeholder = "Choose account",
                            title = "Pay EMI from",
                        )
                    }
                }
                FormField("Category") {
                    CategoryPicker(
                        categories = expenseCategories.map { CategoryTileData(it.id, it.name, it.icon, parseHexColor(it.color)) },
                        selectedId = categoryId,
                        onSelect = { categoryId = it },
                        frequentIds = frequentCategories,
                    )
                }
            }
        }

        FinioCard(Modifier.fillMaxWidth()) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Column {
                    Text("Interest rate changes", style = FinioType.bodyMedium, color = colors.foreground)
                    Text(
                        "For a floating-rate loan. The EMI stays the same and the loan gets longer or shorter, unless you enter the new EMI.",
                        style = FinioType.caption,
                        color = colors.mutedForeground,
                    )
                }
                rateRows.forEachIndexed { i, row ->
                    FinioDivider()
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        FinioDatePicker(row.date, { rateRows[i] = rateRows[i].copy(date = it) }, Modifier.weight(1f), placeholder = "From date")
                        FinioIconButton(
                            LucideIcons.Trash2,
                            "Remove rate change ${i + 1}",
                            onClick = { rateRows.removeAt(i) },
                            size = ButtonSize.IconLg,
                            tint = colors.destructive,
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FinioTextField(
                            row.rate,
                            { rateRows[i] = rateRows[i].copy(rate = decimalOnly(it)) },
                            Modifier.weight(1f),
                            label = "New rate (% p.a.)",
                            placeholder = "New rate %",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        )
                        FinioTextField(
                            row.emi,
                            { rateRows[i] = rateRows[i].copy(emi = decimalOnly(it)) },
                            Modifier.weight(1f),
                            label = "New EMI (optional)",
                            placeholder = "Same EMI",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        )
                    }
                }
                FinioButton(
                    "Add a rate change",
                    onClick = { rateRows.add(RateRow()) },
                    variant = ButtonVariant.Secondary,
                    size = ButtonSize.Sm,
                    leadingIcon = LucideIcons.Plus,
                )
            }
        }

        val past = pastEmis
        if (past != null) {
            FinioCard(Modifier.fillMaxWidth()) {
                val count = "${past.count} EMI${if (past.count == 1) "" else "s"} (${money(past.total)})"
                SwitchField(
                    title = "Log past EMIs as transactions",
                    description = if (logPastEmis) "$count will be posted from $accountName and show in its history."
                    else "$count already paid count towards the loan; $accountName is left untouched.",
                    checked = logPastEmis,
                    onCheckedChange = { logPastEmis = it },
                )
            }
        }

        FinioButton(
            if (loanId != null) "Update loan" else "Add loan",
            ::handleSubmit,
            Modifier.fillMaxWidth(),
            size = ButtonSize.Lg,
        )
    }
}

