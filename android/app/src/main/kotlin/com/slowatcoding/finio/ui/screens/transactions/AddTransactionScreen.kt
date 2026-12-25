package com.slowatcoding.finio.ui.screens.transactions

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import com.slowatcoding.finio.core.calc.TemplateFields
import com.slowatcoding.finio.core.calc.activeAccounts
import com.slowatcoding.finio.core.calc.categorySuggester
import com.slowatcoding.finio.core.calc.duplicateOf
import com.slowatcoding.finio.core.calc.findTransferCategory
import com.slowatcoding.finio.core.calc.frequentCategoryIds
import com.slowatcoding.finio.core.calc.frequentLabelIds
import com.slowatcoding.finio.core.calc.isCategoryValidForType
import com.slowatcoding.finio.core.calc.isInvestmentAccount
import com.slowatcoding.finio.core.calc.isPaymentAccount
import com.slowatcoding.finio.core.calc.lastUsedAccounts
import com.slowatcoding.finio.core.calc.miscLast
import com.slowatcoding.finio.core.calc.refundableAmount
import com.slowatcoding.finio.core.calc.refundsFor
import com.slowatcoding.finio.core.calc.templateFieldsOf
import com.slowatcoding.finio.core.data.MISC_CATEGORY_ID
import com.slowatcoding.finio.core.format.toLocalDateTimeInputValue
import com.slowatcoding.finio.core.js.finioZone
import com.slowatcoding.finio.core.js.jsNumberToString
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionSplit
import com.slowatcoding.finio.core.model.TransactionTemplate
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.share.SharedTransactionDraft
import com.slowatcoding.finio.core.share.matchAccountEnding
import com.slowatcoding.finio.core.store.NewTemplate
import com.slowatcoding.finio.core.store.NewTransaction
import com.slowatcoding.finio.core.store.withUndo
import com.slowatcoding.finio.core.util.DELETED_ELSEWHERE
import com.slowatcoding.finio.core.util.MAX_NAME_LENGTH
import com.slowatcoding.finio.core.util.MAX_NOTE_LENGTH
import com.slowatcoding.finio.core.util.cleanText
import com.slowatcoding.finio.core.util.isEditOfDeleted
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
import com.slowatcoding.finio.ui.components.FieldLabel
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.FinioChip
import com.slowatcoding.finio.ui.components.FinioDateTimePicker
import com.slowatcoding.finio.ui.components.FinioIconButton
import com.slowatcoding.finio.ui.components.FinioPopover
import com.slowatcoding.finio.ui.components.FinioScreen
import com.slowatcoding.finio.ui.components.FinioSelect
import com.slowatcoding.finio.ui.components.FinioTextField
import com.slowatcoding.finio.ui.components.FormMaxWidth
import com.slowatcoding.finio.ui.components.HeaderIconButton
import com.slowatcoding.finio.ui.components.HeaderIconSpacer
import com.slowatcoding.finio.ui.components.HeaderIconTone
import com.slowatcoding.finio.ui.components.NumberPad
import com.slowatcoding.finio.ui.components.ScreenTitle
import com.slowatcoding.finio.ui.components.SegmentedPills
import com.slowatcoding.finio.ui.components.SelectOption
import com.slowatcoding.finio.ui.components.bottomEdge
import com.slowatcoding.finio.ui.components.chromeGlass
import com.slowatcoding.finio.ui.components.stopTouches
import com.slowatcoding.finio.ui.components.parseHexColor
import com.slowatcoding.finio.ui.components.toast
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.navigation.FinioNavigator
import com.slowatcoding.finio.ui.navigation.Routes
import com.slowatcoding.finio.ui.screens.labels.LabelPicker
import com.slowatcoding.finio.ui.theme.FinioShapes
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import java.time.LocalDateTime
import kotlin.math.abs
import com.slowatcoding.finio.core.format.todayKey
import kotlinx.coroutines.launch

private data class SplitRow(val categoryId: String = "", val amount: String = "")

private fun blankSplitRows() = listOf(SplitRow(), SplitRow())

private fun splitRowsOf(splits: List<TransactionSplit>?) =
    if (splits.isNullOrEmpty()) blankSplitRows() else splits.map { SplitRow(it.categoryId, jsNumberToString(it.amount)) }

/** Keeps half-typed split rows across a rotation, flattened to category, amount, category, amount… */
private val SplitRowsSaver = listSaver<SnapshotStateList<SplitRow>, String>(
    save = { rows -> rows.flatMap { listOf(it.categoryId, it.amount) } },
    restore = { flat -> flat.chunked(2) { (categoryId, amount) -> SplitRow(categoryId, amount) }.toMutableStateList() },
)

/** The fields a transaction and a template have in common: what the form starts from. */
private class FormSeed(
    val type: TransactionType,
    val amount: Double,
    val accountId: String?,
    val toAccountId: String?,
    val categoryId: String,
    val note: String,
    val merchant: String?,
    val labels: List<String>,
    val splits: List<TransactionSplit>?,
)

private fun Transaction.seed() = FormSeed(type, amount, accountId, toAccountId, categoryId, note, merchant, labels, splits)

private fun TemplateFields.seed() = FormSeed(type, amount, accountId, toAccountId, categoryId, note, merchant, labels, splits)

private fun TransactionTemplate.seed() = FormSeed(type, amount, accountId, toAccountId, categoryId, note, merchant, labels, splits)

/**
 * Fixed and recurring deposits are funded and paid out by the deposit flow, never by hand. An
 * investment takes transfers only: money goes in and out of it, but nothing is bought from it.
 */
private fun Account.takesNewMoney(forType: TransactionType) =
    archivedAt.isNullOrEmpty() && (isPaymentAccount(this) || (forType == TransactionType.Transfer && isInvestmentAccount(this)))

/** A template can outlive the account it was saved on: leave a closed one for the user to pick. */
private fun TransactionTemplate.openAccountsOnly(accounts: List<Account>): FormSeed {
    fun open(id: String?) = id?.takeIf { accounts.any { a -> a.id == it && a.takesNewMoney(type) } }
    return FormSeed(type, amount, open(accountId), open(toAccountId), categoryId, note, merchant, labels, splits)
}

/**
 * Port of web/src/pages/AddTransaction.tsx — routes `/add-transaction`, `/share-target` and
 * `/edit-transaction/:id` (same page, like the web). With [asTemplate] it edits a saved template
 * instead (`/add-template`, `/edit-template/:id`): the same fields plus a name, and no date.
 *
 * Every field is saveable: rotating the phone recreates the screen, and must not wipe the form.
 *
 * @param transactionId non-null on `/edit-transaction/:id` (already EditGuard-ed by the shell).
 * @param usedTemplateId fills in a new transaction from a template ("Use" on the Templates page).
 * @param templateId non-null on `/edit-template/:id`.
 * @param templateSourceId `/add-template?from=`: starts the template from this transaction.
 * @param draft share-sheet / shortcut draft; seeds a blank form only, never an edit.
 * @param refundOfId `/add-transaction?refundOf=`: records money back for that expense.
 */
@Composable
fun AddTransactionScreen(
    nav: FinioNavigator,
    transactionId: String?,
    draft: SharedTransactionDraft?,
    usedTemplateId: String? = null,
    asTemplate: Boolean = false,
    templateId: String? = null,
    templateSourceId: String? = null,
    refundOfId: String? = null,
) {
    val store = financeStore()
    val state by collectFinanceState()
    val money = rememberMoneyFormatter()
    val colors = FinioTheme.colors
    val accounts = state.accounts
    val categories = state.categories
    val labels = state.labels

    // Snapshotted once: deleting the row from here must not flip the form into "add" mode.
    val existing = remember(transactionId) { transactionId?.let { id -> store.current.transactions.find { it.id == id } } }

    val editingTemplate = remember(templateId) { templateId?.let { id -> store.current.templates.find { it.id == id } } }
    val templateSource = remember(templateSourceId) { templateSourceId?.let { id -> store.current.transactions.find { it.id == id } } }
    val edited = existing != null || editingTemplate != null
    val refunded = remember(refundOfId) {
        refundOfId?.let { id -> store.current.transactions.find { it.id == id && it.type == TransactionType.Expense } }
    }
    val seed = remember(existing, editingTemplate, templateSource, usedTemplateId, refunded) {
        existing?.seed() ?: editingTemplate?.seed() ?: templateSource?.let { templateFieldsOf(it).seed() }
            ?: refunded?.let { r ->
                FormSeed(
                    type = TransactionType.Income,
                    amount = refundableAmount(store.current.transactions, r.id, r.amount),
                    accountId = r.accountId.takeIf { store.current.accounts.any { a -> a.id == it && a.takesNewMoney(TransactionType.Income) } },
                    toAccountId = null,
                    categoryId = "",
                    note = r.note,
                    merchant = r.merchant,
                    labels = r.labels,
                    splits = null,
                )
            }
            ?: store.current.templates.find { it.id == usedTemplateId }?.openAccountsOnly(store.current.accounts)
    }

    /** The OS-provided draft only ever seeds a blank form. */
    val shared = if (existing != null) null else draft

    /** The account the last entry of this type used, so nobody has to change it every time. */
    fun lastUsed(forType: TransactionType) = lastUsedAccounts(
        store.current.transactions,
        forType,
        store.current.accounts.filter { it.takesNewMoney(forType) }.mapTo(HashSet()) { it.id },
    )

    var name by rememberSaveable {
        mutableStateOf(editingTemplate?.name ?: templateSource?.let { it.merchant ?: it.note.take(MAX_NAME_LENGTH) } ?: "")
    }
    var type by rememberSaveable { mutableStateOf(seed?.type ?: shared?.type ?: TransactionType.Expense) }
    var amount by rememberSaveable { mutableStateOf(seed?.let { jsNumberToString(it.amount) } ?: shared?.amount ?: "") }
    var accountId by rememberSaveable {
        mutableStateOf(seed?.accountId
            ?: matchAccountEnding(shared?.accountEnding, activeAccounts(store.current.accounts))?.id
            ?: lastUsed(seed?.type ?: shared?.type ?: TransactionType.Expense)?.accountId
            ?: store.current.accounts.firstOrNull { it.takesNewMoney(TransactionType.Expense) }?.id ?: "")
    }
    var toAccountId by rememberSaveable { mutableStateOf(seed?.toAccountId ?: "") }

    // Until the user picks an account, changing the type moves on to that type's last-used one.
    var accountPicked by rememberSaveable { mutableStateOf(seed?.accountId != null || shared?.accountEnding != null) }
    // What the same merchant or note was filed under last time, per type.
    val suggesters = remember(state.transactions, categories) { HashMap<TransactionType, (String) -> String?>() }
    fun suggestCategory(forType: TransactionType, forMerchant: String, forNote: String): String {
        if (forType == TransactionType.Transfer) return ""
        val suggest = suggesters.getOrPut(forType) {
            categorySuggester(
                state.transactions,
                forType,
                categories.filter { isCategoryValidForType(it, forType) }.mapTo(HashSet()) { it.id },
            )
        }
        return suggest(forMerchant) ?: suggest(forNote) ?: ""
    }
    // Until the user picks a category, it follows the merchant and note.
    var categoryPicked by rememberSaveable { mutableStateOf(!seed?.categoryId.isNullOrEmpty()) }
    var categoryId by rememberSaveable {
        mutableStateOf(
            seed?.categoryId?.ifEmpty { null }
                ?: if (shared != null && seed == null) suggestCategory(shared.type, "", shared.note) else "",
        )
    }
    var refundOf by rememberSaveable { mutableStateOf(existing?.refundOf ?: refunded?.id ?: "") }
    var refundPickerOpen by rememberSaveable { mutableStateOf(false) }
    // An expense deleted since then leaves ordinary income behind.
    val refundedExpense = if (asTemplate || type != TransactionType.Income || refundOf.isEmpty()) null else {
        state.transactions.find { it.id == refundOf && it.type == TransactionType.Expense }
    }
    var date by rememberSaveable {
        mutableStateOf(
            LocalDateTime.parse(
                existing?.let { toLocalDateTimeInputValue(it.date) }
                    ?: shared?.date?.takeIf { it != todayKey() }?.let { "${it}T12:00" }
                    ?: toLocalDateTimeInputValue(nowInstant()),
            ),
        )
    }
    var note by rememberSaveable { mutableStateOf(seed?.note ?: shared?.note ?: "") }
    var merchant by rememberSaveable { mutableStateOf(seed?.merchant ?: "") }
    var selectedLabels by rememberSaveable { mutableStateOf(seed?.labels ?: emptyList()) }

    var splitMode by rememberSaveable { mutableStateOf(!seed?.splits.isNullOrEmpty()) }
    val splitRows = rememberSaveable(saver = SplitRowsSaver) { splitRowsOf(seed?.splits).toMutableStateList() }
    var templatesOpen by remember { mutableStateOf(false) }

    /** Fill the form in from a template. The date stays as it is. */
    val applyTemplate = { saved: TransactionTemplate ->
        val t = saved.openAccountsOnly(store.current.accounts)
        type = t.type
        amount = jsNumberToString(t.amount)
        t.accountId?.let {
            accountId = it
            accountPicked = true
        }
        toAccountId = t.toAccountId ?: ""
        categoryId = t.categoryId
        categoryPicked = true
        merchant = t.merchant ?: ""
        note = t.note
        selectedLabels = t.labels
        splitMode = !t.splits.isNullOrEmpty()
        splitRows.clear()
        splitRows.addAll(splitRowsOf(t.splits))
        templatesOpen = false
    }

    val goBack: () -> Unit = { if (!nav.back()) nav.replace(Routes.Dashboard) }

    val handleNoteChange = { value: String ->
        note = value
        if (!categoryPicked) categoryId = suggestCategory(type, merchant, value)
    }
    val handleMerchantChange = { value: String ->
        merchant = value
        if (!categoryPicked) categoryId = suggestCategory(type, value, note)
    }

    val handleTypeChange = { next: TransactionType ->
        if (next != type) {
            type = next
            if (!accountPicked) {
                val last = lastUsed(next)
                if (last != null) accountId = last.accountId
                if (next == TransactionType.Transfer) toAccountId = last?.toAccountId ?: ""
            }
            // An investment can be picked for a transfer only.
            val inUse = setOfNotNull(existing?.accountId, editingTemplate?.accountId)
            if (accountId !in inUse && accounts.none { it.id == accountId && it.takesNewMoney(next) }) {
                accountId = lastUsed(next)?.accountId ?: accounts.firstOrNull { it.takesNewMoney(next) }?.id ?: ""
            }
            // Clear anything the new type can't take.
            val isValid = { id: String -> categories.find { it.id == id }?.let { isCategoryValidForType(it, next) } == true }
            if (!categoryPicked) categoryId = suggestCategory(next, merchant, note)
            else if (categoryId.isNotEmpty() && !isValid(categoryId)) categoryId = ""
            for (i in splitRows.indices) {
                val r = splitRows[i]
                if (r.categoryId.isNotEmpty() && !isValid(r.categoryId)) splitRows[i] = r.copy(categoryId = "")
            }
        }
    }

    val noteSuggestions = remember(state.transactions) { distinctValues(state.transactions) { it.note } }
    val merchantSuggestions = remember(state.transactions) { distinctValues(state.transactions) { it.merchant } }

    // Archived accounts and FD/RD deposits are hidden, but keep one that what is being edited already sits on.
    val selectableAccounts = remember(accounts, existing, editingTemplate, type) {
        val inUse = setOfNotNull(existing?.accountId, existing?.toAccountId, editingTemplate?.accountId, editingTemplate?.toAccountId)
        accounts.filter { it.id in inUse || it.takesNewMoney(type) }
    }

    val filteredCategories = remember(categories, type) { miscLast(categories.filter { isCategoryValidForType(it, type) }) }

    val useSplits = type == TransactionType.Expense && splitMode
    val splitTotal = splitRows.sumOf { parseFloatJs(it.amount).takeUnless(Double::isNaN) ?: 0.0 }
    val splitRemaining = roundMoney((parseFloatJs(amount).takeUnless(Double::isNaN) ?: 0.0) - splitTotal)

    fun splitRowIssue(): String? {
        if (splitRows.any { it.categoryId.isEmpty() }) return "Pick a category for every split row"
        if (splitRows.any { it.amount.isBlank() || parseFloatJs(it.amount).isNaN() }) return "Enter an amount for every split row"
        if (splitRows.any { parseFloatJs(it.amount) <= 0 }) return "Split amounts must be greater than zero"
        return null
    }
    val hasNonPositiveSplit = splitRows.any { it.amount.trim().isNotEmpty() && parseFloatJs(it.amount) <= 0 }

    val handleRemoveSplitRow = { idx: Int ->
        if (splitRows.size <= 2) {
            // Down to one row is just an unsplit category — fold back to the plain picker.
            val keep = splitRows.getOrNull(if (idx == 0) 1 else 0)
            categoryId = keep?.categoryId ?: ""
            splitRows.clear()
            splitRows.addAll(blankSplitRows())
            splitMode = false
        } else {
            splitRows.removeAt(idx)
        }
    }

    val toggleSplitMode = {
        if (splitMode) {
            splitRows.firstOrNull { it.categoryId.isNotEmpty() }?.let { categoryId = it.categoryId }
            splitMode = false
        } else {
            if (splitRows.none { it.categoryId.isNotEmpty() || it.amount.isNotEmpty() }) {
                splitRows.clear()
                splitRows.addAll(listOf(SplitRow(categoryId, ""), SplitRow()))
            }
            splitMode = true
        }
    }

    val frequentCategories = remember(state.transactions, type) { frequentCategoryIds(state.transactions, type) }
    val frequentLabels = remember(state.transactions) { frequentLabelIds(state.transactions) }

    // Type and account on a new entry are choices the form made itself, so on their own they are not
    // something to lose.
    fun entered(): String = listOf(
        name, amount, categoryId, date, note, merchant, selectedLabels, splitMode, splitRows.toList(), refundOf,
        if (edited) listOf(type, accountId, toAccountId) else null,
    ).toString()
    var untouched by rememberSaveable { mutableStateOf(entered()) }
    val dirty = entered() != untouched
    val requestLeave = rememberUnsavedGuard(dirty, goBack)

    val scrollState = rememberScrollState()
    val scope = rememberCoroutineScope()
    val focusManager = LocalFocusManager.current
    val submitting = remember { booleanArrayOf(false) }

    /** Clear the form for the next entry. The type, account and date stay as they are. */
    fun startNextEntry() {
        amount = ""
        categoryId = ""
        categoryPicked = false
        refundOf = ""
        merchant = ""
        note = ""
        selectedLabels = emptyList()
        splitMode = false
        splitRows.clear()
        splitRows.addAll(blankSplitRows())
        accountPicked = true
        untouched = entered()
        submitting[0] = false
        focusManager.clearFocus(force = true)
        scope.launch { scrollState.scrollTo(0) }
    }

    fun handleSubmit(addAnother: Boolean = false) {
        if (submitting[0]) return
        // The form keeps the row as it was opened, so ask the store whether it is still there.
        val editedId = if (asTemplate) templateId else transactionId
        val row: Any? = if (asTemplate) store.current.templates.find { it.id == editedId } else store.current.transactions.find { it.id == editedId }
        if (isEditOfDeleted(editedId, row)) {
            toast.error(DELETED_ELSEWHERE)
            goBack()
            return
        }
        val parsedAmount = parseFloatJs(amount)
        if (parsedAmount.isNaN() || parsedAmount <= 0) {
            toast.error("Enter an amount")
            return
        }
        if (accountId.isEmpty()) {
            toast.error("Select an account")
            return
        }
        if (type == TransactionType.Transfer) {
            if (toAccountId.isEmpty()) {
                toast.error("Select a destination account")
                return
            }
            if (toAccountId == accountId) {
                toast.error("Source and destination must differ")
                return
            }
        } else if (useSplits) {
            val issue = splitRowIssue()
            if (issue != null) {
                toast.error(issue)
                return
            }
            if (abs(splitRemaining) > 0.01) {
                toast.error(
                    if (splitRemaining > 0) "${money(splitRemaining)} left to allocate" else "${money(-splitRemaining)} over the total",
                )
                return
            }
        } else if (refundedExpense == null && (categoryId.isEmpty() || filteredCategories.none { it.id == categoryId })) {
            toast.error("Select a category")
            return
        }

        val templateName = cleanText(name, MAX_NAME_LENGTH)
            .ifEmpty { cleanText(merchant, MAX_NAME_LENGTH) }
            .ifEmpty { cleanText(note, MAX_NAME_LENGTH) }
        if (asTemplate && templateName.isEmpty()) {
            toast.error("Name the template")
            return
        }

        submitting[0] = true
        val transferCategory = findTransferCategory(categories)
        val finalCategoryId = when {
            type == TransactionType.Transfer -> transferCategory?.id ?: categoryId
            useSplits -> ""
            refundedExpense != null -> categoryId.ifEmpty { MISC_CATEGORY_ID }
            else -> categoryId
        }
        val isoDate = date.atZone(finioZone).toInstant().toIso()
        val cleanNote = cleanText(note, MAX_NOTE_LENGTH)
        val cleanMerchant = cleanText(merchant, MAX_NAME_LENGTH).ifEmpty { null }
        val splits = if (useSplits) splitRows.map { TransactionSplit(it.categoryId, roundMoney(parseFloatJs(it.amount))) } else null
        val to = if (type == TransactionType.Transfer) toAccountId else null

        if (asTemplate) {
            if (editingTemplate != null) {
                store.updateTemplate(editingTemplate.id) {
                    it.copy(
                        name = templateName, type = type, amount = parsedAmount, accountId = accountId, toAccountId = to,
                        categoryId = finalCategoryId, note = cleanNote, merchant = cleanMerchant, labels = selectedLabels, splits = splits,
                    )
                }
                toast.success("Template updated")
            } else {
                store.addTemplate(
                    NewTemplate(
                        name = templateName, type = type, amount = parsedAmount, accountId = accountId, toAccountId = to,
                        categoryId = finalCategoryId, note = cleanNote, merchant = cleanMerchant, labels = selectedLabels, splits = splits,
                    ),
                )
                toast.success("Template saved")
            }
        } else if (existing != null) {
            store.updateTransaction(existing.id) {
                it.copy(
                    type = type, amount = parsedAmount, accountId = accountId, toAccountId = to,
                    categoryId = finalCategoryId, date = isoDate, note = cleanNote, merchant = cleanMerchant, labels = selectedLabels, splits = splits,
                    refundOf = refundedExpense?.id,
                )
            }
            toast.success("Transaction updated")
        } else {
            store.addTransaction(
                NewTransaction(
                    type = type, amount = parsedAmount, accountId = accountId, toAccountId = to,
                    categoryId = finalCategoryId, date = isoDate, note = cleanNote, merchant = cleanMerchant, labels = selectedLabels, splits = splits,
                    refundOf = refundedExpense?.id,
                ),
            )
            toast.success("Transaction added")
            if (addAnother) {
                startNextEntry()
                return
            }
        }
        goBack()
    }

    fun handleDuplicate() {
        val tx = existing ?: return
        val newId = store.addTransaction(duplicateOf(tx, nowInstant()))
        undoToast("Copy added for today") { store.deleteTransaction(newId) }
        goBack()
    }

    val handleDelete: () -> Unit = {
        editingTemplate?.let { template ->
            val undo = store.withUndo { deleteTemplate(template.id) }
            goBack()
            undo?.let { undoToast("Template deleted", onUndo = it) }
        }
        // Cheap and fully reversible, so undo beats a confirm prompt here (as on the web).
        existing?.let { tx ->
            val removed = store.deleteTransaction(tx.id)
            if (removed != null) {
                goBack()
                undoToast("Transaction deleted") { store.restoreTransaction(removed) }
            }
        }
    }

    var footerHeight by remember { mutableIntStateOf(0) }
    Box(Modifier.fillMaxSize().imePadding()) {
        FinioScreen(
            scrollState = scrollState,
            maxWidth = FormMaxWidth,
            bottomObscured = with(LocalDensity.current) { footerHeight.toDp() },
            header = {
                BackButton(nav, onBack = requestLeave)
                ScreenTitle(
                    when {
                        editingTemplate != null -> "Edit template"
                        asTemplate -> "Add template"
                        existing != null -> "Edit transaction"
                        else -> "Add transaction"
                    },
                )
                if (existing != null || editingTemplate != null) {
                    HeaderIconButton(LucideIcons.Trash2, "Delete", onClick = handleDelete, tone = HeaderIconTone.Destructive)
                } else {
                    HeaderIconSpacer()
                }
            },
        ) {
            if (asTemplate) {
                Column {
                    FieldLabel("Template name")
                    FinioTextField(
                        label = "Template name",
                        value = name,
                        onValueChange = { name = stripLeading(it).take(MAX_NAME_LENGTH) },
                        placeholder = "e.g. Morning coffee",
                    )
                }
            }

            // Type selector — one lavender selected state for every type.
            SegmentedPills(
                options = listOf(TransactionType.Expense to "Expense", TransactionType.Income to "Income", TransactionType.Transfer to "Transfer"),
                selected = type,
                onSelect = handleTypeChange,
            )

            Column {
                if (!asTemplate && existing == null && state.templates.isNotEmpty()) {
                    Row(
                        Modifier.fillMaxWidth().padding(bottom = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        FieldLabel("Amount", bottomGap = 0.dp)
                        Box {
                            FinioChip("Use template", selected = false, onClick = { templatesOpen = true }, leadingIcon = LucideIcons.LayoutTemplate)
                            if (templatesOpen) {
                                FinioPopover(onDismissRequest = { templatesOpen = false }) {
                                    TemplateList(
                                        onPick = applyTemplate,
                                        onManage = {
                                            templatesOpen = false
                                            nav.navigate(Routes.Templates)
                                        },
                                    )
                                }
                            }
                        }
                    }
                } else {
                    FieldLabel("Amount")
                }
                NumberPad(value = amount, onValueChange = { amount = it })
            }

            Column {
                FieldLabel(if (type == TransactionType.Transfer) "From account" else "Account")
                FinioSelect(
                    label = if (type == TransactionType.Transfer) "From account" else "Account",
                    value = accountId.ifEmpty { null },
                    options = accountOptions(selectableAccounts),
                    onValueChange = {
                        accountId = it
                        accountPicked = true
                    },
                    placeholder = "Select account",
                )
                if (selectableAccounts.isEmpty()) {
                    Text(
                        buildAnnotatedString {
                            append("You need an account before you can record a transaction. ")
                            withLink(
                                LinkAnnotation.Clickable(
                                    "add-account",
                                    TextLinkStyles(SpanStyle(fontWeight = FontWeight.Medium, textDecoration = TextDecoration.Underline)),
                                ) { nav.navigate(Routes.AddAccount) },
                            ) { append("Add an account") }
                        },
                        Modifier
                            .padding(top = 8.dp)
                            .fillMaxWidth()
                            .clip(FinioShapes.md)
                            .background(colors.warningBand)
                            .padding(12.dp),
                        style = FinioType.caption,
                        color = colors.warningBandForeground,
                    )
                }
            }

            if (type == TransactionType.Transfer) {
                Column {
                    FieldLabel("To account")
                    FinioSelect(
                        label = "To account",
                        value = toAccountId.ifEmpty { null },
                        options = accountOptions(selectableAccounts.filter { it.id != accountId }),
                        onValueChange = { toAccountId = it },
                        placeholder = "Select account",
                    )
                }
            }

            // A refund goes back to the category the money was spent under.
            if (refundedExpense != null) {
                RefundOfCard(
                    expense = refundedExpense,
                    left = refundableAmount(state.transactions, refundedExpense.id, refundedExpense.amount, existing?.id),
                    amount = parseFloatJs(amount).takeUnless(Double::isNaN) ?: 0.0,
                    money = money,
                    onRemove = { refundOf = "" },
                )
            }

            if (type != TransactionType.Transfer && refundedExpense == null) {
                Column {
                    Row(
                        Modifier.fillMaxWidth().padding(bottom = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        FieldLabel("Category", bottomGap = 0.dp)
                        if (type == TransactionType.Expense) {
                            FinioChip("Split", selected = splitMode, onClick = toggleSplitMode, leadingIcon = LucideIcons.Split)
                        } else if (!asTemplate) {
                            FinioChip("This is a refund", selected = false, onClick = { refundPickerOpen = true }, leadingIcon = LucideIcons.Undo2)
                        }
                    }

                    if (splitMode) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            splitRows.forEachIndexed { idx, row ->
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    FinioSelect(
                                        value = row.categoryId.ifEmpty { null },
                                        options = filteredCategories.map { SelectOption(it.id, it.name) },
                                        onValueChange = { v -> splitRows[idx] = splitRows[idx].copy(categoryId = v) },
                                        modifier = Modifier.weight(1f),
                                        placeholder = "Category",
                                    )
                                    FinioTextField(
                                        value = row.amount,
                                        onValueChange = { v ->
                                            if (v.all { it.isDigit() || it == '.' }) splitRows[idx] = splitRows[idx].copy(amount = v)
                                        },
                                        modifier = Modifier.width(96.dp),
                                        placeholder = "Amount",
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                    )
                                    FinioIconButton(
                                        LucideIcons.X,
                                        "Remove split",
                                        onClick = { handleRemoveSplitRow(idx) },
                                        size = ButtonSize.IconSm,
                                        tint = colors.mutedForeground,
                                    )
                                }
                            }
                            Row(
                                Modifier.clip(FinioShapes.sm).clickable(role = Role.Button) { splitRows.add(SplitRow()) },
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(LucideIcons.Plus, null, Modifier.size(14.dp), tint = colors.primary)
                                Text("Add split", style = FinioType.label, color = colors.primary)
                            }
                            val allocated = abs(splitRemaining) < 0.01
                            Text(
                                when {
                                    hasNonPositiveSplit -> "Split amounts must be greater than zero"
                                    allocated -> "Fully allocated"
                                    splitRemaining > 0 -> "${money(splitRemaining)} left to allocate"
                                    else -> "${money(-splitRemaining)} over the total"
                                },
                                style = FinioType.caption,
                                color = if (allocated && !hasNonPositiveSplit) colors.mutedForeground else colors.destructive,
                            )
                        }
                    } else {
                        key(type) {
                            CategoryPicker(
                                categories = filteredCategories.map { CategoryTileData(it.id, it.name, it.icon, parseHexColor(it.color)) },
                                selectedId = categoryId.ifEmpty { null },
                                onSelect = {
                                    categoryId = it
                                    categoryPicked = true
                                },
                                frequentIds = frequentCategories,
                            )
                        }
                        if (!categoryPicked && categoryId.isNotEmpty()) {
                            Text(
                                "Chosen from last time. Tap another category to change it.",
                                Modifier.padding(top = 6.dp),
                                style = FinioType.caption,
                                color = colors.mutedForeground,
                            )
                        }
                    }
                }
            }

            if (!asTemplate) {
                Column {
                    FieldLabel("Date & time")
                    FinioDateTimePicker(value = date, onValueChange = { date = it }, label = "Date & time")
                }
            }

            SuggestingField("Merchant", "Who was it with...", merchant, merchantSuggestions, onChange = handleMerchantChange)

            Column {
                FieldLabel("Note")
                val noteInteraction = remember { MutableInteractionSource() }
                val noteFocused by noteInteraction.collectIsFocusedAsState()
                // The web's <datalist>: earlier notes that contain what has been typed.
                val query = note.trim().lowercase()
                val matches = if (noteFocused && query.isNotEmpty()) {
                    noteSuggestions.filter { it.lowercase().contains(query) && it != note }.take(5)
                } else {
                    emptyList()
                }
                WithSuggestionsAbove(matches, onPick = handleNoteChange) {
                    FinioTextField(
                        label = "Note",
                        value = note,
                        onValueChange = { v -> if (withinLength(v, MAX_NOTE_LENGTH)) handleNoteChange(v) },
                        placeholder = "Add a note...",
                        interactionSource = noteInteraction,
                    )
                }
            }

            if (labels.isNotEmpty()) {
                Column {
                    FieldLabel("Labels")
                    LabelPicker(
                        labels = labels,
                        selectedIds = selectedLabels,
                        onToggle = { id -> selectedLabels = if (id in selectedLabels) selectedLabels - id else selectedLabels + id },
                        frequentIds = frequentLabels,
                    )
                }
            }

            // Both work from the saved transaction, so not while there are changes to save.
            if (existing != null) {
                if (existing.type == TransactionType.Expense) {
                    RefundsCard(
                        refunds = remember(state.transactions) { refundsFor(state.transactions, existing.id) },
                        left = refundableAmount(state.transactions, existing.id, existing.amount),
                        money = money,
                        enabled = !dirty,
                        onOpen = { nav.navigate(Routes.EditTransaction(it)) },
                        onRecord = { nav.navigate(Routes.AddTransaction(refundOf = existing.id)) },
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FinioButton(
                        "Duplicate", ::handleDuplicate, Modifier.weight(1f),
                        variant = ButtonVariant.Secondary, enabled = !dirty, leadingIcon = LucideIcons.Copy,
                    )
                    FinioButton(
                        "Save as template", { nav.navigate(Routes.AddTemplate(from = existing.id)) }, Modifier.weight(1f),
                        variant = ButtonVariant.Secondary, enabled = !dirty, leadingIcon = LucideIcons.BookmarkPlus,
                    )
                }
            }
        }

        if (refundPickerOpen) {
            RefundPicker(
                transactions = state.transactions,
                refundId = existing?.id,
                refundDate = date.atZone(finioZone).toInstant(),
                merchant = merchant,
                note = note,
                money = money,
                onPick = {
                    refundOf = it.id
                    refundPickerOpen = false
                },
                onDismissRequest = { refundPickerOpen = false },
            )
        }

        // Fixed glass submit bar.
        Box(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .onSizeChanged { footerHeight = it.height }
                .stopTouches()
                .background(colors.chromeGlass)
                .drawBehind { drawLine(colors.glassBorder, Offset(0f, 0.5.dp.toPx()), Offset(size.width, 0.5.dp.toPx()), 1.dp.toPx()) }
                .windowInsetsPadding(bottomEdge())
                .padding(12.dp),
            contentAlignment = Alignment.Center,
        ) {
            Row(Modifier.widthIn(max = 512.dp).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val adding = !asTemplate && existing == null
                // Two labels share the bar when adding: tighter sides, so neither is cut off.
                val padding = if (adding) PaddingValues(horizontal = 8.dp) else null
                if (adding) {
                    FinioButton(
                        onClick = { handleSubmit(addAnother = true) },
                        modifier = Modifier.weight(1.2f),
                        variant = ButtonVariant.Secondary,
                        size = ButtonSize.Lg,
                        contentPadding = padding,
                    ) { SubmitLabel("Save and add another") }
                }
                FinioButton(
                    onClick = { handleSubmit() },
                    modifier = Modifier.weight(1f),
                    size = ButtonSize.Lg,
                    contentPadding = padding,
                ) {
                    SubmitLabel(
                        when {
                            editingTemplate != null -> "Update template"
                            asTemplate -> "Save template"
                            existing != null -> "Update transaction"
                            else -> "Add transaction"
                        },
                    )
                }
            }
        }
    }
}

/** A submit button's label: steps its size down until it fits on one line. */
@Composable
private fun SubmitLabel(text: String) {
    BasicText(
        text,
        style = LocalTextStyle.current.copy(color = LocalContentColor.current, textAlign = TextAlign.Center),
        maxLines = 1,
        autoSize = TextAutoSize.StepBased(minFontSize = 10.sp, maxFontSize = LocalTextStyle.current.fontSize, stepSize = 0.5.sp),
    )
}

/** Distinct, trimmed, non-empty values of one transaction field, newest first — feeds a field's suggestions. */
private fun distinctValues(transactions: List<Transaction>, pick: (Transaction) -> String?): List<String> {
    val seen = LinkedHashSet<String>()
    for (t in transactions) {
        val v = pick(t)?.trim()
        if (!v.isNullOrEmpty()) seen += v
    }
    return seen.toList()
}

/** A short optional text field (Merchant / For) with the same suggestions-as-you-type as Note. */
@Composable
private fun SuggestingField(
    label: String,
    placeholder: String,
    value: String,
    suggestions: List<String>,
    onChange: (String) -> Unit,
) {
    Column {
        FieldLabel(label)
        val interaction = remember { MutableInteractionSource() }
        val focused by interaction.collectIsFocusedAsState()
        val query = value.trim().lowercase()
        val matches = if (focused && query.isNotEmpty()) {
            suggestions.filter { it.lowercase().contains(query) && it != value }.take(5)
        } else {
            emptyList()
        }
        WithSuggestionsAbove(matches, onPick = onChange) {
            FinioTextField(
                label = label,
                value = value,
                onValueChange = { v -> if (withinLength(v, MAX_NAME_LENGTH)) onChange(v) },
                placeholder = placeholder,
                interactionSource = interaction,
            )
        }
    }
}

/**
 * The `<datalist>` stand-in: up to five earlier entries floating *above* [field], tap to use one.
 *
 * Focusing a field only scrolls it to just above the keyboard and the Add button, so a list
 * below it would open off-screen. Above, it lands over the fields already on screen. It takes
 * no layout space, so nothing below it moves while the user types.
 */
@Composable
private fun WithSuggestionsAbove(
    matches: List<String>,
    onPick: (String) -> Unit,
    field: @Composable () -> Unit,
) {
    Box {
        field()
        if (matches.isNotEmpty()) {
            NoteSuggestions(
                matches,
                onPick,
                Modifier
                    .zIndex(1f)
                    .layout { measurable, constraints ->
                        val p = measurable.measure(constraints)
                        layout(p.width, 0) { p.place(0, -p.height) }
                    },
            )
        }
    }
}

@Composable
private fun NoteSuggestions(matches: List<String>, onPick: (String) -> Unit, modifier: Modifier = Modifier) {
    val colors = FinioTheme.colors
    Column(
        modifier
            .padding(bottom = 4.dp)
            .fillMaxWidth()
            .clip(FinioShapes.md)
            .background(colors.popover)
            .border(1.dp, colors.border, FinioShapes.md)
            .padding(4.dp),
    ) {
        matches.forEach { m ->
            Text(
                m,
                Modifier
                    .fillMaxWidth()
                    .clip(FinioShapes.sm)
                    .clickable { onPick(m) }
                    .padding(horizontal = 8.dp, vertical = 8.dp),
                style = FinioType.body,
                color = colors.popoverForeground,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
