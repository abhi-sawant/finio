package com.slowatcoding.finio.ui.screens.statements

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.core.calc.activeAccounts
import com.slowatcoding.finio.core.calc.categorySuggester
import com.slowatcoding.finio.core.calc.frequentCategoryIds
import com.slowatcoding.finio.core.calc.isCategoryValidForType
import com.slowatcoding.finio.core.calc.isCleared
import com.slowatcoding.finio.core.calc.isPaymentAccount
import com.slowatcoding.finio.core.calc.miscLast
import com.slowatcoding.finio.core.data.MISC_CATEGORY_ID
import com.slowatcoding.finio.core.format.formatShortDate
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.FinioJson
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.statement.MAX_STATEMENT_BYTES
import com.slowatcoding.finio.core.statement.PositiveIs
import com.slowatcoding.finio.core.statement.StatementColumns
import com.slowatcoding.finio.core.statement.StatementLine
import com.slowatcoding.finio.core.statement.areColumnsUsable
import com.slowatcoding.finio.core.statement.detectColumns
import com.slowatcoding.finio.core.statement.matchExisting
import com.slowatcoding.finio.core.statement.parseStatement
import com.slowatcoding.finio.core.statement.readStatementFile
import com.slowatcoding.finio.core.statement.statementTransaction
import com.slowatcoding.finio.core.util.getErrorMessage
import com.slowatcoding.finio.platform.files.FinioMime
import com.slowatcoding.finio.platform.files.displayName
import com.slowatcoding.finio.platform.files.readBytes
import com.slowatcoding.finio.platform.files.rememberDocumentPicker
import com.slowatcoding.finio.ui.common.BackButton
import com.slowatcoding.finio.ui.common.HideAmountsToggle
import com.slowatcoding.finio.ui.common.MoneyFormatter
import com.slowatcoding.finio.ui.common.SectionLoader
import com.slowatcoding.finio.ui.common.collectFinanceState
import com.slowatcoding.finio.ui.common.financeStore
import com.slowatcoding.finio.ui.common.rememberDerived
import com.slowatcoding.finio.ui.common.rememberMoneyFormatter
import com.slowatcoding.finio.ui.common.rememberUnsavedGuard
import com.slowatcoding.finio.ui.common.undoToast
import com.slowatcoding.finio.ui.components.ButtonSize
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.CategoryPicker
import com.slowatcoding.finio.ui.components.CategoryTileData
import com.slowatcoding.finio.ui.components.FieldLabel
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.FinioCard
import com.slowatcoding.finio.ui.components.FinioCheckbox
import com.slowatcoding.finio.ui.components.FinioDialog
import com.slowatcoding.finio.ui.components.FinioDivider
import com.slowatcoding.finio.ui.components.FinioScreen
import com.slowatcoding.finio.ui.components.FinioSelect
import com.slowatcoding.finio.ui.components.ReadingMaxWidth
import com.slowatcoding.finio.ui.components.ScreenTitle
import com.slowatcoding.finio.ui.components.SelectOption
import com.slowatcoding.finio.ui.components.SwitchField
import com.slowatcoding.finio.ui.components.bottomEdge
import com.slowatcoding.finio.ui.components.chromeGlass
import com.slowatcoding.finio.ui.components.stopTouches
import com.slowatcoding.finio.ui.components.toast
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.navigation.FinioNavigator
import com.slowatcoding.finio.ui.navigation.Routes
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import com.slowatcoding.finio.ui.components.parseHexColor
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable

private class ColumnField(val label: String, val get: (StatementColumns) -> Int, val set: (StatementColumns, Int) -> StatementColumns)

private val COLUMN_FIELDS = listOf(
    ColumnField("Date", { it.date }, { c, i -> c.copy(date = i) }),
    ColumnField("Description", { it.description }, { c, i -> c.copy(description = i) }),
    ColumnField("Money out", { it.debit }, { c, i -> c.copy(debit = i) }),
    ColumnField("Money in", { it.credit }, { c, i -> c.copy(credit = i) }),
    ColumnField("Amount (one column)", { it.amount }, { c, i -> c.copy(amount = i) }),
    ColumnField("Debit or credit", { it.direction }, { c, i -> c.copy(direction = i) }),
)

/** What the user changed about a line; the rest follows from the file and the ledger. */
@Serializable
private data class Choice(val include: Boolean? = null, val categoryId: String? = null)

private val ColumnsSaver = Saver<StatementColumns?, String>(
    save = { it?.let { c -> FinioJson.encodeToString(StatementColumns.serializer(), c) } ?: "" },
    restore = { if (it.isEmpty()) null else FinioJson.decodeFromString(StatementColumns.serializer(), it) },
)
private val ChoicesSaver = Saver<Map<Int, Choice>, String>(
    save = { FinioJson.encodeToString<Map<Int, Choice>>(it) },
    restore = { FinioJson.decodeFromString<Map<Int, Choice>>(it) },
)

/** What was read from the file, matched with the ledger. The lists run alongside [lines]. */
private class Reading(
    /** What it was made from: until a new one is ready, the old one must not be shown or imported. */
    val source: List<Any?>,
    val lines: List<StatementLine>,
    val unreadable: Int,
    /** The transaction already in Finio for each line, or null. */
    val existing: List<String?>,
    val suggested: List<String>,
)

/**
 * Port of web/src/pages/ImportStatement.tsx — route `/import-statement`: bank statement in,
 * transactions out. Pick a file, check what was read, import.
 *
 * The file itself isn't saveable, so only its address is kept: after a rotation it is read again and
 * the user's choices still apply.
 */
@Composable
fun ImportStatementScreen(nav: FinioNavigator, wantedAccountId: String?) {
    val store = financeStore()
    val state by collectFinanceState()
    val money = rememberMoneyFormatter()
    val colors = FinioTheme.colors
    val context = LocalContext.current
    val transactions = state.transactions
    val categories = state.categories

    val accounts = remember(state.accounts) { activeAccounts(state.accounts).filter { isPaymentAccount(it) } }
    var accountId by rememberSaveable {
        mutableStateOf(accounts.find { it.id == wantedAccountId }?.id ?: accounts.singleOrNull()?.id ?: "")
    }
    val account = accounts.find { it.id == accountId }

    var fileUri by rememberSaveable { mutableStateOf<String?>(null) }
    var fileName by rememberSaveable { mutableStateOf("") }
    var grid by remember { mutableStateOf<List<List<String>>?>(null) }
    var columns by rememberSaveable(stateSaver = ColumnsSaver) { mutableStateOf(null) }
    var showColumns by rememberSaveable { mutableStateOf(false) }
    var choices by rememberSaveable(stateSaver = ChoicesSaver) { mutableStateOf(emptyMap()) }
    var keepBankText by rememberSaveable { mutableStateOf(false) }
    var categorizingRow by rememberSaveable { mutableStateOf<Int?>(null) }
    var picked by remember { mutableStateOf<Uri?>(null) }
    var reading by remember { mutableStateOf(false) }
    var shown by rememberSaveable { mutableIntStateOf(STATEMENT_PAGE_SIZE) }
    val requestLeave = rememberUnsavedGuard(fileUri != null) { nav.back() }

    suspend fun read(uri: Uri) = withContext(Dispatchers.Default) {
        readStatementFile(readBytes(context, uri, MAX_STATEMENT_BYTES.toLong()))
    }

    // A newly picked file. The one already open stays until this one has been read.
    LaunchedEffect(picked) {
        val uri = picked ?: return@LaunchedEffect
        reading = true
        try {
            val read = read(uri)
            val found = detectColumns(read, account?.type == AccountType.Credit)
            val usable = areColumnsUsable(found) && withContext(Dispatchers.Default) { parseStatement(read, found).lines.isNotEmpty() }
            fileName = displayName(context, uri) ?: "Statement"
            grid = read
            columns = found
            choices = emptyMap()
            shown = STATEMENT_PAGE_SIZE
            showColumns = !usable
            fileUri = uri.toString()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            toast.error(getErrorMessage(e, "Couldn't read that file"))
        } finally {
            reading = false
            picked = null
        }
    }
    // Back from a rotation: the same file again, with the columns and choices that were kept.
    LaunchedEffect(Unit) {
        val uri = fileUri ?: return@LaunchedEffect
        if (grid != null) return@LaunchedEffect
        try {
            grid = read(Uri.parse(uri))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            fileUri = null
            toast.error(getErrorMessage(e, "Couldn't read that file"))
        }
    }
    val pickFile = rememberDocumentPicker(FinioMime.STATEMENT_IMPORT) { picked = it }

    val currentGrid = grid
    val currentColumns = columns
    val source = listOf(currentGrid, currentColumns, accountId)
    val read = rememberDerived(currentGrid, currentColumns, accountId, transactions, categories) {
        if (currentGrid == null || currentColumns == null) return@rememberDerived Reading(source, emptyList(), 0, emptyList(), emptyList())
        val parsed = parseStatement(currentGrid, currentColumns)
        val suggest = listOf(TransactionType.Expense, TransactionType.Income).associateWith { type ->
            categorySuggester(transactions, type, categories.filter { isCategoryValidForType(it, type) }.mapTo(HashSet()) { it.id })
        }
        Reading(
            source = source,
            lines = parsed.lines,
            unreadable = parsed.unreadable,
            existing = if (accountId.isEmpty()) parsed.lines.map { null } else matchExisting(parsed.lines, accountId, transactions),
            suggested = parsed.lines.map { suggest.getValue(it.type)(it.name.ifEmpty { it.description }) ?: MISC_CATEGORY_ID },
        )
    }?.takeIf { r -> r.source.indices.all { r.source[it] === source[it] || (it > 0 && r.source[it] == source[it]) } }

    fun changeColumns(next: StatementColumns) {
        columns = next
        choices = emptyMap()
    }

    val lines = read?.lines.orEmpty()
    val existing = read?.existing.orEmpty()
    fun included(i: Int) = choices[lines[i].row]?.include ?: (existing[i] == null)
    fun categoryOf(i: Int) = choices[lines[i].row]?.categoryId ?: read!!.suggested[i]
    val selected = lines.indices.filter(::included)
    // The bank lists these too, so importing ticks them off for "Match statement".
    val toTick = remember(existing, transactions, accountId) {
        val onStatement = existing.filterNotNullTo(HashSet())
        if (onStatement.isEmpty()) emptyList() else transactions.filter { it.id in onStatement && !isCleared(it, accountId) }.map { it.id }
    }

    /** Lines with the same name are nearly always the same thing, so they follow. */
    fun chooseCategory(line: StatementLine, categoryId: String) {
        val same = lines.filter { it.row == line.row || (line.name.isNotEmpty() && it.name == line.name && it.type == line.type) }
        choices = choices + same.associate { it.row to (choices[it.row] ?: Choice()).copy(categoryId = categoryId) }
        categorizingRow = null
        if (same.size > 1) toast.success("Used for all ${same.size} from ${line.name}")
    }

    fun handleImport() {
        if (accountId.isEmpty() || (selected.isEmpty() && toTick.isEmpty())) return
        val target = accountId
        val ids = store.bulkAddTransactions(selected.map { statementTransaction(lines[it], target, categoryOf(it), keepBankText) })
        store.setCleared(toTick, target, true)
        undoToast(
            if (ids.isNotEmpty()) "Imported ${ids.size} transaction${if (ids.size == 1) "" else "s"}"
            else "Ticked ${toTick.size} transaction${if (toTick.size == 1) "" else "s"}",
        ) {
            store.bulkDeleteTransactions(ids)
            store.setCleared(toTick, target, false)
        }
        nav.replace(Routes.Account(target))
    }

    var footerHeight by remember { mutableIntStateOf(0) }
    val open = currentGrid != null && currentColumns != null
    Box(Modifier.fillMaxSize()) {
        FinioScreen(
            maxWidth = ReadingMaxWidth,
            bottomObscured = with(LocalDensity.current) { footerHeight.toDp() },
            header = {
                BackButton(nav, onBack = requestLeave)
                ScreenTitle("Import statement")
                HideAmountsToggle()
            },
        ) {
            Column {
                FieldLabel("Account the statement is for")
                FinioSelect(
                    value = accountId.ifEmpty { null },
                    options = accounts.map { SelectOption(it.id, it.name) },
                    onValueChange = {
                        accountId = it
                        choices = emptyMap()
                    },
                    placeholder = "Select account",
                    label = "Account the statement is for",
                )
                if (accounts.isEmpty()) {
                    Text(
                        "Add the account first, then import its statement.",
                        Modifier.padding(top = 8.dp),
                        style = FinioType.caption,
                        color = colors.mutedForeground,
                    )
                }
            }
            FinioButton(
                if (reading) "Reading…" else if (open) "$fileName · change file" else "Choose file",
                onClick = pickFile,
                modifier = Modifier.fillMaxWidth(),
                variant = if (open) ButtonVariant.Outline else ButtonVariant.Default,
                size = ButtonSize.Lg,
                enabled = account != null && !reading,
                leadingIcon = LucideIcons.FileUp,
            )
            if (currentGrid == null || currentColumns == null) {
                if (fileUri != null) {
                    SectionLoader()
                } else {
                    Text(
                        "Download the statement from your bank as CSV or Excel (.xls or .xlsx). It is read on this device and never " +
                            "uploaded. You check every transaction before anything is added.",
                        style = FinioType.body,
                        color = colors.mutedForeground,
                    )
                }
                return@FinioScreen
            }

            TextAction(if (showColumns) "Hide columns" else "Change columns") { showColumns = !showColumns }
            if (showColumns) ColumnsCard(currentGrid, currentColumns, ::changeColumns)

            if (read == null) {
                SectionLoader()
                return@FinioScreen
            }
            if (lines.isEmpty()) {
                Text(
                    "No transactions found with these columns.",
                    Modifier.fillMaxWidth().padding(vertical = 32.dp),
                    style = FinioType.body,
                    color = colors.mutedForeground,
                    textAlign = TextAlign.Center,
                )
                return@FinioScreen
            }

            FinioCard(Modifier.fillMaxWidth()) {
                fun total(type: TransactionType) = selected.sumOf { if (lines[it].type == type) lines[it].amount else 0.0 }
                val alreadyThere = existing.count { it != null }
                Text("${selected.size} of ${lines.size} to import", style = FinioType.bodyMedium, color = colors.foreground)
                Text(
                    "${money(total(TransactionType.Expense))} out · ${money(total(TransactionType.Income))} in",
                    Modifier.padding(top = 4.dp),
                    style = FinioType.caption,
                    color = colors.mutedForeground,
                )
                if (alreadyThere > 0) {
                    Text(
                        "$alreadyThere already in Finio, so ${if (alreadyThere == 1) "it is" else "they are"} left out.",
                        Modifier.padding(top = 4.dp),
                        style = FinioType.caption,
                        color = colors.mutedForeground,
                    )
                }
                if (read.unreadable > 0) {
                    val one = read.unreadable == 1
                    Text(
                        "${read.unreadable} row${if (one) "" else "s"} had an amount that couldn't be read and ${if (one) "is" else "are"} not listed.",
                        Modifier.padding(top = 4.dp),
                        style = FinioType.caption,
                        color = colors.destructive,
                    )
                }
                Box(Modifier.padding(vertical = 12.dp)) { FinioDivider() }
                SwitchField(
                    title = "Keep the bank's full text",
                    description = "Saved as the note, even when the merchant's name was found in it.",
                    checked = keepBankText,
                    onCheckedChange = { keepBankText = it },
                    interactiveRow = true,
                )
            }

            FinioCard(Modifier.fillMaxWidth(), contentPadding = PaddingValues(0.dp)) {
                for (i in 0 until minOf(shown, lines.size)) {
                    if (i > 0) FinioDivider()
                    val line = lines[i]
                    LineRow(
                        line = line,
                        include = included(i),
                        alreadyThere = existing[i] != null,
                        category = categoryOf(i).let { id -> categories.find { it.id == id }?.name },
                        money = money,
                        onInclude = { choices = choices + (line.row to (choices[line.row] ?: Choice()).copy(include = it)) },
                        onCategory = { categorizingRow = line.row },
                    )
                }
            }
            if (lines.size > shown) {
                FinioButton(
                    "Show ${minOf(STATEMENT_PAGE_SIZE, lines.size - shown)} more",
                    onClick = { shown += STATEMENT_PAGE_SIZE },
                    modifier = Modifier.fillMaxWidth(),
                    variant = ButtonVariant.Outline,
                )
            }
        }

        if (lines.isNotEmpty()) {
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
                FinioButton(
                    when {
                        selected.isNotEmpty() -> "Import ${selected.size} transaction${if (selected.size == 1) "" else "s"}"
                        toTick.isNotEmpty() -> "Tick off ${toTick.size} already in Finio"
                        else -> "Nothing new to import"
                    },
                    onClick = ::handleImport,
                    modifier = Modifier.widthIn(max = 512.dp).fillMaxWidth(),
                    size = ButtonSize.Lg,
                    enabled = selected.isNotEmpty() || toTick.isNotEmpty(),
                )
            }
        }
    }

    val index = categorizingRow?.let { row -> lines.indexOfFirst { it.row == row } } ?: -1
    if (index >= 0) {
        val line = lines[index]
        FinioDialog(onDismissRequest = { categorizingRow = null }, title = line.name.ifEmpty { line.description }) {
            CategoryPicker(
                categories = miscLast(categories.filter { isCategoryValidForType(it, line.type) })
                    .map { CategoryTileData(it.id, it.name, it.icon, parseHexColor(it.color)) },
                selectedId = categoryOf(index),
                onSelect = { chooseCategory(line, it) },
                frequentIds = remember(transactions, line.type) { frequentCategoryIds(transactions, line.type) },
            )
        }
    }
}

@Composable
private fun ColumnsCard(grid: List<List<String>>, columns: StatementColumns, onChange: (StatementColumns) -> Unit) {
    val names = remember(grid, columns.headerRow) {
        val titles = grid.getOrNull(columns.headerRow).orEmpty()
        val sample = grid.getOrNull(columns.headerRow + 1).orEmpty()
        List(grid.maxOfOrNull { it.size } ?: 0) { i ->
            titles.getOrNull(i).orEmpty().ifEmpty { sample.getOrNull(i).orEmpty() }.ifEmpty { "Column ${i + 1}" }
        }
    }
    val options = remember(names) { listOf(SelectOption(-1, "Not in the file")) + names.mapIndexed { i, name -> SelectOption(i, name) } }
    FinioCard(Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (!areColumnsUsable(columns)) {
                Text(
                    "Tell Finio which column is which. It needs the date, the description and an amount.",
                    style = FinioType.body,
                    color = FinioTheme.colors.foreground,
                )
            }
            COLUMN_FIELDS.chunked(2).forEach { pair ->
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    pair.forEach { field ->
                        Column(Modifier.weight(1f)) {
                            FieldLabel(field.label)
                            FinioSelect(
                                value = field.get(columns).coerceAtLeast(-1),
                                options = options,
                                onValueChange = { onChange(field.set(columns, it)) },
                                label = field.label,
                            )
                        }
                    }
                }
            }
            if (columns.debit < 0 && columns.credit < 0 && columns.amount >= 0) {
                SwitchField(
                    title = "A plain amount is money in",
                    description = "Turn this on if payments and income came out swapped.",
                    checked = columns.positiveIs == PositiveIs.In,
                    onCheckedChange = { onChange(columns.copy(positiveIs = if (it) PositiveIs.In else PositiveIs.Out)) },
                    interactiveRow = true,
                )
            }
        }
    }
}

@Composable
private fun LineRow(
    line: StatementLine,
    include: Boolean,
    alreadyThere: Boolean,
    category: String?,
    money: MoneyFormatter,
    onInclude: (Boolean) -> Unit,
    onCategory: () -> Unit,
) {
    val colors = FinioTheme.colors
    val title = line.name.ifEmpty { line.description }.ifEmpty { "Transaction" }
    Row(
        Modifier.fillMaxWidth().alpha(if (include) 1f else 0.6f).padding(start = 4.dp, end = 12.dp, top = 8.dp, bottom = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        FinioCheckbox(include, onInclude, Modifier.semantics { contentDescription = "Import $title" })
        Column(Modifier.weight(1f)) {
            Text(title, style = FinioType.bodyMedium, color = colors.foreground, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                formatShortDate(line.date) + if (alreadyThere) " · already in Finio" else "",
                style = FinioType.caption,
                color = colors.mutedForeground,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (include) {
                Box(
                    Modifier
                        .heightIn(min = 40.dp)
                        .clickable(role = Role.Button, onClick = onCategory)
                        .semantics { contentDescription = "Category for $title: ${category ?: "none"}" },
                    contentAlignment = Alignment.CenterStart,
                ) {
                    Text(category ?: "Choose a category", style = FinioType.label, color = colors.primary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        val income = line.type == TransactionType.Income
        Text(
            (if (income) "+" else "-") + money(line.amount),
            style = FinioType.rowValue,
            color = if (income) colors.positive else colors.foreground,
        )
    }
}
