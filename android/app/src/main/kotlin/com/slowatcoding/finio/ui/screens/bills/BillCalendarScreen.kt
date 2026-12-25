package com.slowatcoding.finio.ui.screens.bills

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.slowatcoding.finio.core.calc.BillCalendarInput
import com.slowatcoding.finio.core.calc.BillDay
import com.slowatcoding.finio.core.calc.BillEvent
import com.slowatcoding.finio.core.calc.BillKind
import com.slowatcoding.finio.core.calc.BillState
import com.slowatcoding.finio.core.calc.buildBillCalendar
import com.slowatcoding.finio.core.format.formatShortDate
import com.slowatcoding.finio.core.js.finioZone
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.period.normalizeWeekStartsOn
import com.slowatcoding.finio.ui.common.BackButton
import com.slowatcoding.finio.ui.common.HideAmountsToggle
import com.slowatcoding.finio.ui.common.MoneyFormatter
import com.slowatcoding.finio.ui.common.SectionLoader
import com.slowatcoding.finio.ui.common.collectFinanceState
import com.slowatcoding.finio.ui.common.rememberDerived
import com.slowatcoding.finio.ui.common.rememberMoneyFormatter
import com.slowatcoding.finio.ui.common.rememberTrackerMode
import com.slowatcoding.finio.ui.components.FinioCard
import com.slowatcoding.finio.ui.components.FinioDivider
import com.slowatcoding.finio.ui.components.FinioScreen
import com.slowatcoding.finio.ui.components.ReadingMaxWidth
import com.slowatcoding.finio.ui.components.ScreenTitle
import com.slowatcoding.finio.ui.navigation.FinioNavigator
import com.slowatcoding.finio.ui.screens.analytics.MonthStepper
import com.slowatcoding.finio.ui.theme.FinioShapes
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType

private val WEEKDAYS = listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")

private fun BillKind.label(): String = when (this) {
    BillKind.Card -> "Card bill"
    BillKind.Emi -> "EMI"
    BillKind.Bill -> "Bill"
    BillKind.Income -> "Income"
    BillKind.Transfer -> "Transfer"
    BillKind.Maturity -> "Deposit matures"
}

private fun BillKind.isMoneyIn() = this == BillKind.Income || this == BillKind.Maturity

/** Money leaving, money arriving, and money only changing places. */
@Composable
private fun BillKind.dot(): Color {
    val colors = FinioTheme.colors
    return when (this) {
        BillKind.Card -> colors.destructive
        BillKind.Emi, BillKind.Bill -> colors.primary
        BillKind.Income, BillKind.Maturity -> colors.positive
        BillKind.Transfer -> colors.mutedForeground
    }
}

private fun caption(event: BillEvent): String {
    val kind = event.kind.label()
    return when {
        event.state == BillState.Overdue -> "$kind · overdue"
        event.estimate -> "$kind · so far, statement still open"
        event.state == BillState.Due -> kind
        else -> "$kind · ${if (event.kind.isMoneyIn()) "received" else "paid"}"
    }
}

/** Port of web/src/pages/BillCalendar.tsx — route `/bills`: one month of dues, a day at a time. */
@Composable
fun BillCalendarScreen(nav: FinioNavigator) {
    val state by collectFinanceState()
    val money = rememberMoneyFormatter()
    val trackerMode = rememberTrackerMode()
    val colors = FinioTheme.colors
    val weekStartsOn = normalizeWeekStartsOn(state.settings.weekStartsOn)
    var monthOffset by rememberSaveable { mutableIntStateOf(0) }
    var selected by rememberSaveable { mutableStateOf<String?>(null) }

    val calendar = rememberDerived(
        state.accounts, state.transactions, state.recurring, state.loans, state.loanPrepayments, state.categories,
        monthOffset, weekStartsOn, trackerMode,
    ) {
        buildBillCalendar(
            BillCalendarInput(
                accounts = state.accounts,
                transactions = state.transactions,
                recurring = state.recurring,
                loans = state.loans,
                loanPrepayments = state.loanPrepayments,
                categories = state.categories,
                now = nowInstant(),
                monthOffset = monthOffset,
                weekStartsOn = weekStartsOn,
                includeCards = !trackerMode,
            ),
        )
    }
    val go = { delta: Int ->
        monthOffset += delta
        selected = null
    }

    FinioScreen(maxWidth = ReadingMaxWidth, header = {
        BackButton(nav)
        ScreenTitle("Bill calendar")
        HideAmountsToggle()
    }) {
        if (calendar == null) {
            SectionLoader()
            return@FinioScreen
        }
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            MonthStepper(
                label = calendar.label,
                minLabelWidth = 144.dp,
                canPrev = true,
                canNext = true,
                onPrev = { go(-1) },
                onNext = { go(1) },
                buttonSize = 44.dp,
                iconSize = 16.dp,
                labelStyle = FinioType.title.copy(fontSize = 18.sp, lineHeight = 28.sp, fontWeight = FontWeight.Bold),
            )
            if (monthOffset != 0) TextAction("Back to this month") { go(-monthOffset) }
        }

        FinioCard(Modifier.fillMaxWidth(), contentPadding = PaddingValues(12.dp)) {
            Column(
                Modifier.widthIn(max = 448.dp).fillMaxWidth().align(Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Row(Modifier.clearAndSetSemantics { }, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    repeat(7) { i ->
                        Text(
                            WEEKDAYS[(i + weekStartsOn) % 7],
                            Modifier.weight(1f),
                            style = FinioType.label,
                            color = colors.mutedForeground,
                            textAlign = TextAlign.Center,
                            maxLines = 1,
                        )
                    }
                }
                calendar.weeks.forEach { week ->
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        week.forEach { day ->
                            DayCell(day, selected == day.key, Modifier.weight(1f)) { selected = if (selected == day.key) null else day.key }
                        }
                    }
                }
            }
            Box(Modifier.padding(top = 12.dp)) { FinioDivider() }
            Row(Modifier.fillMaxWidth().padding(top = 12.dp)) {
                Total("Still to pay", money(calendar.toPay), colors.foreground, Modifier.weight(1f))
                Total("Still to come in", money(calendar.toReceive), colors.positive, Modifier.weight(1f))
            }
        }

        if (selected != null) TextAction("Show the whole month") { selected = null }

        val shown = if (selected == null) calendar.events else calendar.events.filter { it.day == selected }
        shown.groupBy { it.day }.forEach { (day, events) ->
            Column {
                Text(
                    formatShortDate(day),
                    Modifier.padding(start = 8.dp, bottom = 6.dp).semantics { heading() },
                    style = FinioType.label,
                    color = colors.mutedForeground,
                )
                FinioCard(Modifier.fillMaxWidth(), contentPadding = PaddingValues(0.dp)) {
                    events.forEachIndexed { i, event ->
                        if (i > 0) FinioDivider()
                        EventRow(event, money) { nav.navigateToPath(event.url) }
                    }
                }
            }
        }
        if (calendar.events.isEmpty()) {
            Text(
                "Nothing due in ${calendar.label}. Recurring rules, loans, deposits and cards with a statement cycle show up here.",
                Modifier.fillMaxWidth().padding(vertical = 32.dp),
                style = FinioType.body,
                color = colors.mutedForeground,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
private fun TextAction(text: String, onClick: () -> Unit) {
    Box(Modifier.heightIn(min = 44.dp).clickable(role = Role.Button, onClick = onClick), contentAlignment = Alignment.Center) {
        Text(text, style = FinioType.label, color = FinioTheme.colors.primary)
    }
}

@Composable
private fun Total(label: String, value: String, color: Color, modifier: Modifier) {
    Column(modifier.semantics(mergeDescendants = true) { }, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(label, style = FinioType.label, color = FinioTheme.colors.mutedForeground)
        Text(value, style = FinioType.rowValue, color = color)
    }
}

@Composable
private fun DayCell(day: BillDay, isSelected: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val colors = FinioTheme.colors
    if (!day.inMonth) {
        Box(modifier.height(44.dp))
        return
    }
    val shape = FinioShapes.md
    val hasEvents = day.events.isNotEmpty()
    Column(
        modifier
            .height(44.dp)
            .clip(shape)
            .then(
                when {
                    isSelected -> Modifier.background(FinioTheme.brushes.gradPrimary)
                    hasEvents -> Modifier.background(colors.muted)
                    else -> Modifier
                },
            )
            .then(if (day.isToday) Modifier.border(2.dp, colors.primary, shape) else Modifier)
            .then(
                if (hasEvents) {
                    Modifier
                        .clickable(role = Role.Button, onClick = onClick)
                        .clearAndSetSemantics {
                            contentDescription = "${formatShortDate(day.key)}, ${day.events.size} item${if (day.events.size == 1) "" else "s"}"
                            selected = isSelected
                        }
                } else Modifier,
            ),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
    ) {
        Text(
            day.date.atZone(finioZone).dayOfMonth.toString(),
            style = FinioType.label,
            color = when {
                isSelected -> FinioTheme.colors.onPrimaryFill
                hasEvents -> colors.foreground
                else -> colors.mutedForeground
            },
        )
        Row(Modifier.height(6.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            day.events.take(3).forEach { e ->
                Box(
                    Modifier
                        .size(6.dp)
                        .alpha(if (e.state == BillState.Done) 0.4f else 1f)
                        .background(if (isSelected) FinioTheme.colors.onPrimaryFill else e.kind.dot(), CircleShape),
                )
            }
        }
    }
}

@Composable
private fun EventRow(event: BillEvent, money: MoneyFormatter, onClick: () -> Unit) {
    val colors = FinioTheme.colors
    val overdue = event.state == BillState.Overdue
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).padding(12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).background(event.kind.dot(), CircleShape))
        Column(Modifier.weight(1f)) {
            Text(event.title, style = FinioType.bodyMedium, color = colors.foreground, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                caption(event),
                style = if (overdue) FinioType.label else FinioType.caption,
                color = if (overdue) colors.destructive else colors.mutedForeground,
            )
        }
        Text(
            money(event.amount),
            Modifier.alpha(if (event.state == BillState.Done) 0.6f else 1f),
            style = FinioType.rowValue,
            color = when {
                event.kind.isMoneyIn() -> colors.positive
                event.kind == BillKind.Transfer -> colors.mutedForeground
                else -> colors.foreground
            },
        )
    }
}
