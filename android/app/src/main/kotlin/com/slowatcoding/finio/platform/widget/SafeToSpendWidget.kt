package com.slowatcoding.finio.platform.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.view.View
import android.widget.RemoteViews
import com.slowatcoding.finio.FinioApp
import com.slowatcoding.finio.R
import com.slowatcoding.finio.platform.notify.NotificationRunner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Home-screen widget: what is safe to spend today, and a button that adds a transaction. Redrawn when
 * the data changes while Finio runs, and hourly otherwise (`updatePeriodMillis`), which is what moves it
 * on to the next day.
 */
class SafeToSpendWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val container = (context.applicationContext as? FinioApp)?.container ?: return
        val result = goAsync()
        container.scope.launch(Dispatchers.Default) {
            try {
                // A broadcast may only run for ten seconds.
                withTimeoutOrNull(8_000) { draw(context, manager, ids, container.widgetContent()) }
            } finally {
                result.finish()
            }
        }
    }

    companion object {
        private const val REQUEST_OPEN = 7101
        private const val REQUEST_ADD = 7102

        suspend fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context) ?: return
            val ids = manager.getAppWidgetIds(ComponentName(context, SafeToSpendWidget::class.java))
            if (ids.isEmpty()) return
            val container = (context.applicationContext as? FinioApp)?.container ?: return
            draw(context, manager, ids, container.widgetContent())
        }

        private fun draw(context: Context, manager: AppWidgetManager, ids: IntArray, content: WidgetContent) {
            val views = RemoteViews(context.packageName, R.layout.widget_safe_to_spend).apply {
                setTextViewText(R.id.widget_label, content.label)
                setTextViewText(R.id.widget_figure, content.figure)
                setViewVisibility(R.id.widget_figure, if (content.figure.isEmpty()) View.GONE else View.VISIBLE)
                setTextViewText(R.id.widget_caption, content.caption)
                setOnClickPendingIntent(R.id.widget_root, NotificationRunner.contentIntent(context, "/", REQUEST_OPEN))
                setOnClickPendingIntent(R.id.widget_add, NotificationRunner.contentIntent(context, "/add-transaction", REQUEST_ADD))
            }
            manager.updateAppWidget(ids, views)
        }
    }
}
