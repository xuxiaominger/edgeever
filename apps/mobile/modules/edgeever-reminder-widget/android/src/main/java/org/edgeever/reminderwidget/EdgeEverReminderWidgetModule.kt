package org.edgeever.reminderwidget

import android.app.AlarmManager
import android.app.NotificationManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class EdgeEverReminderWidgetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("EdgeEverReminderWidget")

    Function("sync") { payloadJson: String ->
      val context = appContext.reactContext?.applicationContext ?: return@Function false
      try {
        ReminderWidgetStore.savePayload(context, payloadJson)
        EdgeEverReminderScheduler.schedule(context, ReminderWidgetStore.readReminders(context))
        EdgeEverTaskWidgetProvider.updateAll(context)
        true
      } catch (_: Exception) {
        false
      }
    }

    Function("getPermissionState") {
      val context = appContext.reactContext?.applicationContext
        ?: return@Function emptyMap<String, Boolean>()
      val notifications = context.getSystemService(NotificationManager::class.java)
      val alarms = context.getSystemService(AlarmManager::class.java)
      mapOf(
        "fullScreenAllowed" to (Build.VERSION.SDK_INT < 34 || notifications?.canUseFullScreenIntent() == true),
        "exactAlarmAllowed" to (Build.VERSION.SDK_INT < 31 || alarms?.canScheduleExactAlarms() == true),
      )
    }

    Function("openFullScreenIntentSettings") {
      val context = appContext.reactContext?.applicationContext ?: return@Function false
      try {
        if (Build.VERSION.SDK_INT >= 34) {
          val intent = Intent(
            Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
            Uri.parse("package:" + context.packageName),
          ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(intent)
          true
        } else {
          false
        }
      } catch (_: Exception) {
        false
      }
    }

    Function("openExactAlarmSettings") {
      val context = appContext.reactContext?.applicationContext ?: return@Function false
      try {
        if (Build.VERSION.SDK_INT >= 31) {
          val intent = Intent(
            Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
            Uri.parse("package:" + context.packageName),
          ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(intent)
          true
        } else {
          false
        }
      } catch (_: Exception) {
        false
      }
    }
  }
}
