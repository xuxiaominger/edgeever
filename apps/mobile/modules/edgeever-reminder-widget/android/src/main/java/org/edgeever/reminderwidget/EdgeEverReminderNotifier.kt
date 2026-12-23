package org.edgeever.reminderwidget

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat

object EdgeEverReminderNotifier {
  const val CHANNEL_ID = "edgeever-reminder-alert"

  fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(
      CHANNEL_ID,
      "EdgeEver 提醒弹窗",
      NotificationManager.IMPORTANCE_HIGH,
    ).apply {
      description = "任务到点时全屏弹出提醒"
      lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 250, 250, 250)
      setSound(
        RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).build(),
      )
      setBypassDnd(false)
    }
    manager.createNotificationChannel(channel)
  }

  fun show(context: Context, id: String, title: String, body: String, memoId: String, fireAt: Long) {
    ensureChannel(context)
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or
      (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
    val alertIntent = Intent(context, EdgeEverReminderAlertActivity::class.java).apply {
      action = "org.edgeever.reminderwidget.ACTION_ALERT"
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      putExtra("reminder_id", id)
      putExtra("reminder_title", title)
      putExtra("reminder_body", body)
      putExtra("reminder_memo_id", memoId)
      putExtra("reminder_at", fireAt)
    }
    val alertPending = PendingIntent.getActivity(context, id.hashCode(), alertIntent, flags)
    val notification = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setContentIntent(alertPending)
      .setFullScreenIntent(alertPending, true)
      .setAutoCancel(true)
      .setWhen(fireAt)
      .setShowWhen(true)
      .setOnlyAlertOnce(false)
      .build()
    try {
      manager.notify(id.hashCode(), notification)
    } catch (_: SecurityException) {
      // POST_NOTIFICATIONS not granted; the JS side already asks for it with the reminder.
    }
  }
}
