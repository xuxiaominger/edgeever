package org.edgeever.reminderwidget

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build

/** Schedules exact (when allowed) alarm ticks; the alarm receiver raises the full-screen notification. */
object EdgeEverReminderScheduler {
  const val ACTION_FIRE = "org.edgeever.reminderwidget.ACTION_REMINDER_FIRE"

  private fun alarmIntent(context: Context): Intent =
    Intent(context, EdgeEverReminderAlarmReceiver::class.java).setAction(ACTION_FIRE)

  private fun immutableFlags(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0

  private fun pendingIntent(context: Context, requestCode: Int, reminder: WidgetReminder?): PendingIntent {
    val intent = alarmIntent(context)
    if (reminder != null) {
      intent.putExtra("reminder_id", reminder.id)
      intent.putExtra("reminder_title", reminder.title)
      intent.putExtra("reminder_body", reminder.body)
      intent.putExtra("reminder_memo_id", reminder.memoId)
      intent.putExtra("reminder_at", reminder.fireAt)
    }
    return PendingIntent.getBroadcast(
      context,
      requestCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or immutableFlags(),
    )
  }

  fun cancelAll(context: Context) {
    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    for (id in ReminderWidgetStore.scheduledIds(context)) {
      val pending = PendingIntent.getBroadcast(
        context,
        id.hashCode(),
        alarmIntent(context),
        PendingIntent.FLAG_NO_CREATE or immutableFlags(),
      )
      if (pending != null) {
        alarmManager.cancel(pending)
        pending.cancel()
      }
    }
    ReminderWidgetStore.saveScheduledIds(context, emptyList())
  }

  fun schedule(context: Context, reminders: List<WidgetReminder>, now: Long = System.currentTimeMillis()) {
    cancelAll(context)
    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarmManager.canScheduleExactAlarms()
    val scheduledIds = mutableListOf<String>()
    for (reminder in reminders) {
      if (reminder.fireAt <= now) continue
      val pending = pendingIntent(context, reminder.id.hashCode(), reminder)
      try {
        if (exact) {
          alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, reminder.fireAt, pending)
        } else {
          alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, reminder.fireAt, pending)
        }
        scheduledIds.add(reminder.id)
      } catch (_: SecurityException) {
        try {
          alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, reminder.fireAt, pending)
          scheduledIds.add(reminder.id)
        } catch (_: Exception) {
        }
      }
    }
    ReminderWidgetStore.saveScheduledIds(context, scheduledIds)
  }
}
