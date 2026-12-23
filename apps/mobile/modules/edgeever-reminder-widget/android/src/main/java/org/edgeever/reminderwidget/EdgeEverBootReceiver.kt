package org.edgeever.reminderwidget

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class EdgeEverBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
    val reminders = ReminderWidgetStore.readReminders(context)
    if (reminders.isNotEmpty()) EdgeEverReminderScheduler.schedule(context, reminders)
    EdgeEverTaskWidgetProvider.updateAll(context)
  }
}
