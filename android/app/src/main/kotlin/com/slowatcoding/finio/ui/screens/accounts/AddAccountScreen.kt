package com.slowatcoding.finio.ui.screens.accounts

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.core.calc.INVESTMENT_KINDS
import com.slowatcoding.finio.core.calc.INVESTMENT_KIND_LABEL
import com.slowatcoding.finio.core.calc.activeAccounts
import com.slowatcoding.finio.core.calc.isLiquidAccount
import com.slowatcoding.finio.core.calc.isPaymentAccount
import com.slowatcoding.finio.core.data.COLOR_PALETTE
import com.slowatcoding.finio.core.deposit.isDepositAccount
import com.slowatcoding.finio.core.format.formatInputAmount
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.InvestmentKind
import com.slowatcoding.finio.core.model.InvestmentTerms
import com.slowatcoding.finio.core.model.InvestmentValuation
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.store.DepositUpdate
import com.slowatcoding.finio.core.store.NewAccount
import com.slowatcoding.finio.core.store.NewDeposit
import com.slowatcoding.finio.core.util.DELETED_ELSEWHERE
import com.slowatcoding.finio.core.util.MAX_NAME_LENGTH
import com.slowatcoding.finio.core.util.isEditOfDeleted
import com.slowatcoding.finio.core.util.cleanText
import com.slowatcoding.finio.core.util.stripLeading
import com.slowatcoding.finio.ui.common.BackButton
import com.slowatcoding.finio.ui.common.collectFinanceState
import com.slowatcoding.finio.ui.common.financeStore
import com.slowatcoding.finio.ui.common.rememberLedger
import com.slowatcoding.finio.ui.common.rememberMoneyFormatter
import com.slowatcoding.finio.ui.common.rememberTrackerMode
import com.slowatcoding.finio.ui.common.rememberUnsavedGuard
import com.slowatcoding.finio.ui.common.undoToast
import com.slowatcoding.finio.ui.components.ButtonSize
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.FinioButton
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
import com.slowatcoding.finio.ui.components.toast
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.navigation.FinioNavigator
import com.slowatcoding.finio.ui.theme.FinioShapes
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import com.slowatcoding.finio.ui.theme.cssShadow
import kotlin.math.max
import kotlinx.coroutines.launch

private data class AccountTypeOption(val value: AccountType, val label: String, val icon: String, val vector: ImageVector)

/** AddAccount.tsx `accountTypes` (FD's stored icon key stays 'vault'; it draws LockKeyhole). */
private val accountTypes: List<AccountTypeOption>
    get() = listOf(
        AccountTypeOption(AccountType.Savings, "Savings", "piggy-bank", LucideIcons.PiggyBank),
        AccountTypeOption(AccountType.Cash, "Cash", "banknote", LucideIcons.Banknote),
        AccountTypeOption(AccountType.Credit, "Credit card", "credit-card", LucideIcons.CreditCard),
        AccountTypeOption(AccountType.Fd, "Fixed deposit", "vault", LucideIcons.LockKeyhole),
        AccountTypeOption(AccountType.Rd, "Recurring deposit", "calendar-clock", LucideIcons.CalendarClock),
        AccountTypeOption(AccountType.Investment, "Investment", "trending-up", LucideIcons.TrendingUp),
    )

/**
 * Port of web/src/pages/AddAccount.tsx — routes `/add-account` and `/edit-account/:id`.
 * @param accountId non-null on `/edit-account/:id` (EditGuard-ed by the shell).
 */
@Composable
fun AddAccountScreen(nav: FinioNavigator, accountId: String?) {
    val store = financeStore()
    val state by collectFinanceState()
    val money = rememberMoneyFormatter()
    val confirm = LocalConfirm.current
    val scope = rememberCoroutineScope()
    val colors = FinioTheme.colors

    // Balances here are as of today; the stored ones also include transactions dated ahead.
    val accounts = rememberLedger().accounts
    val trackerMode = rememberTrackerMode()
    // Live, so a reconcile adjustment posted from here is reflected; frozen once deleted.
    val existing = accountId?.let { id -> accounts.find { it.id == id } }
    // The account as first opened seeds the form (the web's useState initialisers).
    val initial = remember { accountId?.let { id -> accounts.find { it.id == id } } }

    val owedOn = { balance: Double -> jsNumberString(max(-balance, 0.0)) }
    var name by rememberSaveable { mutableStateOf(initial?.name ?: "") }
    var type by rememberSaveable { mutableStateOf(initial?.type ?: AccountType.Savings) }
    var balance by rememberSaveable {
        mutableStateOf(if (initial == null || initial.type == AccountType.Credit) "0" else jsNumberString(initial.balance))
    }
    var due by rememberSaveable { mutableStateOf(if (initial?.type == AccountType.Credit) owedOn(initial.balance) else "0") }
    // `balance`/`due` hold only what was typed; until then the form follows the store.
    var balanceDirty by rememberSaveable { mutableStateOf(false) }
    val followStore = existing != null && !balanceDirty && existing.type == type
    val shownBalance = if (followStore && type != AccountType.Credit) jsNumberString(existing!!.balance) else balance
    val shownDue = if (followStore && type == AccountType.Credit) owedOn(existing!!.balance) else due
    // Accounts no longer pick a colour (the tint comes from the type); keep the stored one.
    val color = initial?.color ?: COLOR_PALETTE[0]
    var creditLimit by rememberSaveable { mutableStateOf(initial?.creditLimit?.let(::jsNumberString) ?: "0") }
    var statementCloseDay by rememberSaveable { mutableStateOf(initial?.statementCloseDay?.toString() ?: "") }
    var paymentDueDays by rememberSaveable { mutableStateOf(initial?.paymentDueDays?.toString() ?: "") }
    var minimumDuePercent by rememberSaveable { mutableStateOf(initial?.minimumDuePercent?.let(::jsNumberString) ?: "") }
    var kind by rememberSaveable { mutableStateOf(initial?.investment?.kind ?: InvestmentKind.MutualFund) }
    var worthToday by rememberSaveable { mutableStateOf("0") }
    var investmentFieldIsWorth by rememberSaveable { mutableStateOf(false) }
    var showReconcile by rememberSaveable { mutableStateOf(false) }
    var nameError by rememberSaveable { mutableStateOf<String?>(null) }
    var creditFieldIsDue by rememberSaveable { mutableStateOf(true) }
    val nameFocus = remember { FocusRequester() }
    val showNameError = { message: String ->
        nameError = message
        runCatching { nameFocus.requestFocus() }
        Unit
    }

    // Spendable accounts only; an existing deposit keeps showing its linked account even if closed.
    val linkableAccounts = remember(accounts, initial) {
        accounts.filter { isLiquidAccount(it) && (it.archivedAt.isNullOrEmpty() || it.id == initial?.deposit?.linkedAccountId) }
    }
    var depositForm by rememberSaveable(stateSaver = DepositFormSaver) {
        mutableStateOf(
            depositFormFromAccount(initial, activeAccounts(store.current.accounts).filter { isLiquidAccount(it) }.firstOrNull()?.id ?: ""),
        )
    }

    // The type alone is one tap, not something to lose. An untyped balance follows the store.
    val entered = listOf(
        name, creditLimit, statementCloseDay, paymentDueDays, minimumDuePercent,
        if (balanceDirty) listOf(balance, due) else null, depositForm, worthToday, if (initial != null) kind else null,
    ).toString()
    val untouched = rememberSaveable { entered }
    val requestLeave = rememberUnsavedGuard(entered != untouched) { nav.back() }

    val isDepositType = type == AccountType.Fd || type == AccountType.Rd
    val depositTerms = if (isDepositType) depositTermsFromForm(type, depositForm) else null
    var submitting by remember { mutableStateOf(false) }

    val isDuplicateName = {
        val key = name.trim().lowercase()
        accounts.any { it.id != existing?.id && it.archivedAt.isNullOrEmpty() && it.name.trim().lowercase() == key }
    }
    // Converting between a deposit and a regular account would orphan its terms or its history.
    val typeOptions = when {
        initial == null -> accountTypes
        isDepositAccount(initial) -> accountTypes.filter { it.value == initial.type }
        else -> accountTypes.filter { !isDepositAccount(it.value) }
    }

    val submitDeposit = submit@{
        val terms = depositTerms ?: return@submit
        submitting = true
        if (existing != null) {
            store.updateDeposit(
                existing.id,
                DepositUpdate(
                    name = cleanText(name, MAX_NAME_LENGTH),
                    color = color,
                    interestRate = terms.interestRate,
                    compounding = terms.compounding,
                    maturityDate = terms.maturityDate,
                ),
            )
            toast.success("Account updated")
            nav.back()
            return@submit
        }
        store.addDeposit(
            NewDeposit(
                type = type,
                name = cleanText(name, MAX_NAME_LENGTH),
                color = color,
                terms = terms,
                deductPast = depositForm.deductPast,
            ),
        )
        if (type == AccountType.Rd && depositForm.deductPast) {
            val posted = store.processRecurring()
            if (posted.isNotEmpty()) {
                val ids = posted.map { it.id }
                undoToast("Posted ${posted.size} past installment${if (posted.size == 1) "" else "s"}") {
                    store.bulkDeleteTransactions(ids)
                }
            }
        }
        toast.success("Account added")
        nav.back()
    }

    val handleSubmit = submit@{
        if (submitting) return@submit
        if (isEditOfDeleted(accountId, existing)) {
            toast.error(DELETED_ELSEWHERE)
            nav.back()
            return@submit
        }
        if (name.isBlank()) {
            showNameError("Enter a name")
            return@submit
        }
        if (isDuplicateName()) {
            showNameError("An account with this name already exists")
            return@submit
        }
        if (isDepositType) {
            if (depositTerms == null) {
                toast.error(
                    if (type == AccountType.Fd) {
                        "Enter the amount, rate, linked account, and a maturity date after the start date"
                    } else {
                        "Enter the installment, rate, linked account, and tenure in months"
                    },
                )
                return@submit
            }
            submitDeposit()
            return@submit
        }
        submitting = true

        val isCredit = type == AccountType.Credit
        val worth = jsParseFloat(worthToday) ?: 0.0
        val data = NewAccount(
            name = cleanText(name, MAX_NAME_LENGTH),
            type = type,
            // Untouched balance on an existing account is written back exactly as stored.
            balance = when {
                followStore && existing != null -> existing.balance
                isCredit -> 0.0 - (jsParseFloat(shownDue) ?: 0.0)
                else -> jsParseFloat(shownBalance) ?: 0.0
            },
            color = color,
            icon = existing?.icon ?: accountTypes.find { it.value == type }?.icon ?: "landmark",
            creditLimit = if (isCredit) jsParseFloat(creditLimit)?.takeIf { it != 0.0 } else null,
            statementCloseDay = if (isCredit && statementCloseDay.isNotBlank()) jsParseInt(statementCloseDay)?.coerceIn(1, 28) else null,
            paymentDueDays = if (isCredit && paymentDueDays.isNotBlank()) jsParseInt(paymentDueDays)?.let { max(0, it) } else null,
            minimumDuePercent = if (isCredit && minimumDuePercent.isNotBlank()) jsParseFloat(minimumDuePercent)?.let { max(0.0, it) } else null,
            investment = if (type == AccountType.Investment) {
                InvestmentTerms(
                    kind = kind,
                    valuations = existing?.investment?.valuations
                        ?: if (worth > 0) listOf(InvestmentValuation(date = nowInstant().toIso(), value = worth)) else emptyList(),
                )
            } else null,
        )

        if (existing != null) {
            store.updateAccount(existing.id) {
                it.copy(
                    name = data.name,
                    type = data.type,
                    // The store keeps the balance with upcoming transactions in it, so put them back in.
                    balance = roundMoney(data.balance + (it.balance - existing.balance)),
                    color = data.color,
                    icon = data.icon,
                    creditLimit = data.creditLimit,
                    statementCloseDay = data.statementCloseDay,
                    paymentDueDays = data.paymentDueDays,
                    minimumDuePercent = data.minimumDuePercent,
                    investment = data.investment,
                )
            }
            toast.success("Account updated")
        } else {
            store.addAccount(data)
            toast.success("Account added")
        }
        nav.back()
    }

    val handleDelete: () -> Unit = {
        existing?.let { target ->
            scope.launch { if (confirmAndDeleteAccount(store, confirm, target)) nav.back() }
        }
    }

    FinioScreen(maxWidth = FormMaxWidth, header = {
        BackButton(nav, onBack = requestLeave)
        ScreenTitle(if (accountId != null) "Edit account" else "Add account")
        if (initial != null) {
            HeaderIconButton(LucideIcons.Trash2, "Delete", onClick = handleDelete, tone = HeaderIconTone.Destructive)
        } else {
            HeaderIconSpacer()
        }
    }) {
        // Name
        Column {
            FieldLabel("Account name")
            FinioTextField(
                label = "Account name",
                value = name,
                onValueChange = {
                    name = stripLeading(it).take(MAX_NAME_LENGTH)
                    nameError = null
                },
                modifier = Modifier.focusRequester(nameFocus),
                placeholder = "e.g., HDFC Savings",
                isError = nameError != null,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
            )
            nameError?.let {
                Text(it, Modifier.padding(top = 6.dp), style = FinioType.label, color = colors.destructive)
            }
        }

        // Type
        Column {
            FieldLabel("Account type")
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                typeOptions.chunked(3).forEach { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        row.forEach { t ->
                            TypeTile(t, selected = type == t.value, onClick = { type = t.value }, modifier = Modifier.weight(1f))
                        }
                        repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
            }
        }

        // Deposit terms replace the balance — the deposit is funded by real transfers.
        when {
            isDepositType -> DepositFields(
                type = type,
                values = depositForm,
                onChange = { depositForm = it },
                linkableAccounts = linkableAccounts,
                locked = initial != null,
                money = money,
            )
            type == AccountType.Investment -> InvestmentFields(
                kind = kind,
                onKindChange = { kind = it },
                worthSelected = investmentFieldIsWorth,
                onSelect = { investmentFieldIsWorth = it },
                invested = shownBalance,
                onInvestedChange = {
                    balanceDirty = true
                    balance = it
                },
                worth = if (existing?.type == AccountType.Investment) null else worthToday,
                onWorthChange = { worthToday = it },
            )
            trackerMode -> Unit
            type == AccountType.Credit -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                AmountFieldToggle(
                    first = "Current due" to shownDue,
                    second = "Credit limit" to creditLimit,
                    firstSelected = creditFieldIsDue,
                    onSelectFirst = { creditFieldIsDue = it },
                )
                if (creditFieldIsDue) {
                    NumberPad(shownDue, {
                        balanceDirty = true
                        due = it
                    })
                } else {
                    NumberPad(creditLimit, { creditLimit = it })
                }
            }
            else -> Column {
                FieldLabel("Current balance")
                NumberPad(shownBalance, {
                    balanceDirty = true
                    balance = it
                })
            }
        }

        // Statement cycle — optional, unlocks the Dashboard payment-due card.
        if (type == AccountType.Credit && !trackerMode) {
            Column {
                FieldLabel("Statement cycle (optional)")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CycleField("Closes on", statementCloseDay, { statementCloseDay = it }, "e.g. 5", KeyboardType.Number, Modifier.weight(1f))
                    CycleField("Due after (days)", paymentDueDays, { paymentDueDays = it }, "e.g. 20", KeyboardType.Number, Modifier.weight(1f))
                    CycleField("Min due %", minimumDuePercent, { minimumDuePercent = it }, "5", KeyboardType.Decimal, Modifier.weight(1f))
                }
                Text(
                    "Set a close day and due offset to see a \"payment due\" reminder on the Dashboard.",
                    Modifier.padding(top = 6.dp),
                    style = FinioType.caption,
                    color = colors.mutedForeground,
                )
            }
        }

        FinioButton(
            if (initial != null) "Update account" else "Add account",
            onClick = handleSubmit,
            modifier = Modifier.fillMaxWidth(),
            size = ButtonSize.Lg,
        )

        if (existing != null && isPaymentAccount(existing) && !trackerMode) {
            FinioButton(
                "Reconcile balance",
                onClick = { showReconcile = true },
                modifier = Modifier.fillMaxWidth(),
                variant = ButtonVariant.Outline,
                size = ButtonSize.Lg,
                leadingIcon = LucideIcons.Scale,
            )
        }
    }

    if (showReconcile && existing != null) {
        ReconcileAccountDialog(existing, onDismissRequest = { showReconcile = false })
    }
}

@Composable
private fun TypeTile(option: AccountTypeOption, selected: Boolean, onClick: () -> Unit, modifier: Modifier) {
    val colors = FinioTheme.colors
    val shape = FinioShapes.md
    val content = if (selected) FinioTheme.colors.onPrimaryFill else colors.foreground
    Column(
        modifier
            .semantics { this.selected = selected }
            .cssShadow(shape, if (selected) FinioTheme.shadows.glowPrimary else emptyList())
            .clip(shape)
            .then(
                if (selected) Modifier.background(FinioTheme.brushes.gradPrimary)
                else Modifier.background(colors.glassStrong).border(1.dp, colors.glassBorder, shape),
            )
            .clickable(remember { MutableInteractionSource() }, indication = null, role = Role.Button, onClick = onClick)
            .padding(12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(option.vector, null, Modifier.padding(bottom = 4.dp).size(20.dp), tint = content)
        Text(option.label, style = FinioType.caption, color = content, textAlign = TextAlign.Center, maxLines = 2)
    }
}

/** What the investment is, what was put in and, on a new account, what it is worth (InvestmentFields.tsx). */
@Composable
private fun InvestmentFields(
    kind: InvestmentKind,
    onKindChange: (InvestmentKind) -> Unit,
    worthSelected: Boolean,
    onSelect: (Boolean) -> Unit,
    invested: String,
    onInvestedChange: (String) -> Unit,
    /** Null hides the field. */
    worth: String?,
    onWorthChange: (String) -> Unit,
) {
    Column {
        FieldLabel("Kind")
        FinioSelect(
            value = kind,
            options = INVESTMENT_KINDS.map { SelectOption(it, INVESTMENT_KIND_LABEL.getValue(it)) },
            onValueChange = onKindChange,
            label = "Kind",
        )
    }
    if (worth == null) {
        Column {
            FieldLabel("Money put in")
            NumberPad(invested, onInvestedChange)
        }
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        AmountFieldToggle(
            first = "Money put in" to invested,
            second = "Worth today" to worth,
            firstSelected = !worthSelected,
            onSelectFirst = { onSelect(!it) },
        )
        if (worthSelected) NumberPad(worth, onWorthChange) else NumberPad(invested, onInvestedChange)
        Text(
            "Leave \"Worth today\" at 0 to use the money put in. To add an SIP later, record a transfer into this account.",
            style = FinioType.caption,
            color = FinioTheme.colors.mutedForeground,
        )
    }
}

/** Two amounts sharing one pad, as a pill switch (`bg-muted grid grid-cols-2 rounded-full p-1`). */
@Composable
private fun AmountFieldToggle(
    first: Pair<String, String>,
    second: Pair<String, String>,
    firstSelected: Boolean,
    onSelectFirst: (Boolean) -> Unit,
) {
    val colors = FinioTheme.colors
    Row(
        Modifier
            .fillMaxWidth()
            .clip(FinioShapes.full)
            .background(colors.muted)
            .padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        listOf(true to first, false to second).forEach { (isFirst, field) ->
            val (label, value) = field
            val active = firstSelected == isFirst
            Column(
                Modifier
                    .weight(1f)
                    .semantics { selected = active }
                    .cssShadow(FinioShapes.full, if (active) FinioTheme.shadows.glowPrimary else emptyList())
                    .clip(FinioShapes.full)
                    .then(if (active) Modifier.background(FinioTheme.brushes.gradPrimary) else Modifier)
                    .clickable(remember { MutableInteractionSource() }, indication = null, role = Role.Button) { onSelectFirst(isFirst) }
                    .padding(horizontal = 8.dp, vertical = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                val ink = if (active) FinioTheme.colors.onPrimaryFill else colors.mutedForeground
                Text(label, style = FinioType.label, color = ink)
                Text(formatInputAmount(value).ifEmpty { "0" }, style = FinioType.rowValue, color = ink)
            }
        }
    }
}

@Composable
private fun CycleField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    keyboard: KeyboardType,
    modifier: Modifier,
) {
    Column(modifier) {
        Text(label, Modifier.padding(bottom = 4.dp), style = FinioType.caption, color = FinioTheme.colors.mutedForeground, maxLines = 1)
        FinioTextField(
            value,
            onValueChange,
            label = label,
            placeholder = placeholder,
            keyboardOptions = KeyboardOptions(keyboardType = keyboard),
        )
    }
}
