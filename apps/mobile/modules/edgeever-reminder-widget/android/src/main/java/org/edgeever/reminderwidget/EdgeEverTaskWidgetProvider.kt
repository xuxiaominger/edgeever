package org.edgeever.reminderwidget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.view.View
import android.widget.RemoteViews

/** Home-screen Inbox card: up to 10 unfinished note tasks, soonest reminder/due first. */
class EdgeEverTaskWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    for (appWidgetId in appWidgetIds) updateWidget(context, appWidgetManager, appWidgetId)
  }

  companion object {
    private fun pendingFlags(): Int =
      PendingIntent.FLAG_UPDATE_CURRENT or
        (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)

    fun updateAll(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, EdgeEverTaskWidgetProvider::class.java))
      for (id in ids) updateWidget(context, manager, id)
    }

    fun updateWidget(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int) {
      val views = RemoteViews(context.packageName, R.layout.edgeever_task_widget)
      val tasks = ReminderWidgetStore.readTasks(context)
      views.removeAllViews(R.id.edgeever_widget_rows)
      if (tasks.isEmpty()) {
        val empty = RemoteViews(context.packageName, R.layout.edgeever_task_widget_row)
        empty.setViewVisibility(R.id.edgeever_widget_row_checkbox, View.GONE)
        empty.setTextColor(R.id.edgeever_widget_row_text, context.getColor(R.color.edgeever_widget_muted))
        empty.setTextViewText(R.id.edgeever_widget_row_text, "暂无未完成任务")
        views.addView(R.id.edgeever_widget_rows, empty)
      } else {
        for (task in tasks.take(10)) {
          val row = RemoteViews(context.packageName, R.layout.edgeever_task_widget_row)
          // The Inbox card shows titles only; reminder/due ordering still comes from task.at.
          row.setTextViewText(R.id.edgeever_widget_row_text, task.title)
          views.addView(R.id.edgeever_widget_rows, row)
        }
      }
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      if (launch != null) {
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val openApp = PendingIntent.getActivity(context, 0, launch, pendingFlags())
        views.setOnClickPendingIntent(R.id.edgeever_task_widget_root, openApp)
        views.setOnClickPendingIntent(R.id.edgeever_widget_add, openApp)
      }
      appWidgetManager.updateAppWidget(appWidgetId, views)
    }
  }
}
