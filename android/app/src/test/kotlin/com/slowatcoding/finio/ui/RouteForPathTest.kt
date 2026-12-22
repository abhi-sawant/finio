package com.slowatcoding.finio.ui

import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.share.PaymentAlert
import com.slowatcoding.finio.ui.navigation.Routes
import com.slowatcoding.finio.ui.navigation.routeForLaunch
import com.slowatcoding.finio.ui.navigation.routeForPath
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RouteForPathTest {
    @Test
    fun mapsEveryWebPathToItsRoute() {
        assertEquals(Routes.Dashboard, routeForPath("/"))
        assertEquals(Routes.Budgets, routeForPath("/budgets"))
        assertEquals(Routes.Budgets, routeForPath("/budgets/"))
        assertEquals(Routes.Accounts, routeForPath("/accounts"))
        assertEquals(Routes.Recurring, routeForPath("/recurring"))
        assertEquals(Routes.SettingsCategory("backup"), routeForPath("/settings/backup"))
        assertEquals(Routes.EditTransaction("t1"), routeForPath("/edit-transaction/t1"))
        assertEquals(Routes.EditLoan("l1"), routeForPath("/edit-loan/l1"))
        assertEquals(Routes.LoanSchedule("l1"), routeForPath("/loan-schedule/l1"))
        assertEquals(Routes.YearInReview, routeForPath("/year-in-review"))
    }

    @Test
    fun statementsBillsAndRefunds() {
        assertEquals(Routes.MatchStatement("a1"), routeForPath("/account/a1/statement"))
        assertEquals(Routes.Dashboard, routeForPath("/account/a1/other"))
        assertEquals(Routes.ImportStatement(), routeForPath("/import-statement"))
        assertEquals(Routes.ImportStatement("a1"), routeForPath("/import-statement?account=a1"))
        assertEquals(Routes.BillCalendar, routeForPath("/bills"))
        assertEquals(Routes.PaymentInbox, routeForPath("/payment-inbox"))
        val refund = routeForPath("/add-transaction?refundOf=t1") as Routes.AddTransaction
        assertEquals("t1", refund.refundOf)
        assertNull(refund.draft())
    }

    @Test
    fun aPaymentAlertFillsInTheForm() {
        val route = Routes.AddTransaction.from(
            PaymentAlert("p1", "Bank", "com.bank", "text", TransactionType.Income, 450.5, "Asha", "1234", "2026-10-03", "2026-10-03T06:00:00.000Z"),
        )
        val draft = route.draft()!!
        assertEquals(TransactionType.Income, draft.type)
        assertEquals("450.5", draft.amount)
        assertEquals("2026-10-03", draft.date)
        assertEquals("1234", draft.accountEnding)
        assertEquals("Asha", route.merchant)
        assertEquals("p1", route.alert)
    }

    @Test
    fun unknownPathsFallBackToTheDashboard() {
        assertEquals(Routes.Dashboard, routeForPath("/nope"))
        assertEquals(Routes.Dashboard, routeForPath("/budgets/extra/segments"))
    }

    @Test
    fun emailLessAuthRoutesRedirectLikeTheWeb() {
        assertEquals(Routes.Register, routeForPath("/verify-otp"))
        assertEquals(Routes.ForgotPassword, routeForPath("/reset-password"))
    }

    @Test
    fun templates() {
        assertEquals(Routes.Templates, routeForPath("/templates"))
        assertEquals(Routes.AddTemplate(), routeForPath("/add-template"))
        assertEquals(Routes.AddTemplate(from = "tx1"), routeForPath("/add-template?from=tx1"))
        assertEquals(Routes.Account("acc-1"), routeForPath("/account/acc-1"))
        assertEquals(Routes.EditTemplate("t1"), routeForPath("/edit-template/t1"))
        val use = routeForPath("/add-transaction?template=t1") as Routes.AddTransaction
        assertEquals("t1", use.template)
        assertNull(use.draft())
    }

    @Test
    fun addTransactionCarriesTheShortcutDraft() {
        assertEquals(Routes.AddTransaction(), routeForPath("/add-transaction"))
        assertNull(Routes.AddTransaction().draft())
        val income = routeForPath("/add-transaction?type=income") as Routes.AddTransaction
        assertEquals(TransactionType.Income, income.draft()!!.type)
    }

    /**
     * A cold-start deep link arrives as the intent's raw data string. The shortcut / notification
     * form (`path=%2Fmanage-categories`) and a hand-typed plain one must land on the same screen,
     * and an encoded Add Transaction link keeps its query.
     */
    @Test
    fun encodedAndPlainDeepLinksLandOnTheSameRoute() {
        val view = "android.intent.action.VIEW"
        fun land(uri: String) = com.slowatcoding.finio.platform.share.parseLaunch(view, uri)
            ?.let { routeForLaunch(it) }
        assertEquals(Routes.ManageCategories, land("finio://open?path=%2Fmanage-categories"))
        assertEquals(Routes.ManageCategories, land("finio://open?path=/manage-categories"))
        assertEquals(Routes.SettingsCategory("backup"), land("finio://open?path=%2Fsettings%2Fbackup"))
        val expense = land("finio://open?path=%2Fadd-transaction%3Ftype%3Dexpense")
        assertEquals(expense, land("finio://open?path=/add-transaction?type=expense"))
        assertEquals(TransactionType.Expense.wire, (expense as Routes.AddTransaction).type)
        assertNull(land("finio://elsewhere?path=%2Fbudgets"))
    }
}
