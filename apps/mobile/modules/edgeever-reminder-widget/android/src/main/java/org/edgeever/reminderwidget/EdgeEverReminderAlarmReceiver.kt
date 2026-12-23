package org.edgeever.reminderwidget

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class EdgeEverReminderAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != EdgeEverReminderScheduler.ACTION_FIRE) return
    val id = intent.getStringExtra("reminder_id") ?: return
    val title = intent.getStringExtra("reminder_title")?.takeIf { it.isNotBlank() } ?: "任务提醒"
    val body = intent.getStringExtra("reminder_body") ?: ""
    val memoId = intent.getStringExtra("reminder_memo_id") ?: ""
    val fireAt = intent.getLongExtra("reminder_at", System.currentTimeMillis())
    EdgeEverReminderNotifier.show(context, id, title, body, memoId, fireAt)
  }
}
