package org.edgeever.reminderwidget

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class WidgetTask(
  val id: String,
  val title: String,
  val noteTitle: String,
  val memoId: String,
  val at: Long,
)

data class WidgetReminder(
  val id: String,
  val title: String,
  val body: String,
  val memoId: String,
  val fireAt: Long,
)

/** SharedPreferences is the single bridge between JS (Expo module) and the AppWidget/Alarm receivers. */
object ReminderWidgetStore {
  private const val PREFS = "edgeever_reminder_widget"
  private const val KEY_PAYLOAD = "payload"
  private const val KEY_REMINDER_IDS = "reminder_ids"

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun savePayload(context: Context, payloadJson: String) {
    prefs(context).edit().putString(KEY_PAYLOAD, payloadJson).apply()
  }

  fun payload(context: Context): JSONObject? {
    val raw = prefs(context).getString(KEY_PAYLOAD, null) ?: return null
    return try {
      JSONObject(raw)
    } catch (_: Exception) {
      null
    }
  }

  fun saveScheduledIds(context: Context, ids: List<String>) {
    prefs(context).edit().putString(KEY_REMINDER_IDS, JSONArray(ids).toString()).apply()
  }

  fun scheduledIds(context: Context): List<String> {
    val raw = prefs(context).getString(KEY_REMINDER_IDS, null) ?: return emptyList()
    return try {
      val array = JSONArray(raw)
      (0 until array.length()).mapNotNull { index -> array.optString(index).takeIf { it.isNotEmpty() } }
    } catch (_: Exception) {
      emptyList()
    }
  }

  fun readTasks(context: Context): List<WidgetTask> {
    val array = payload(context)?.optJSONArray("tasks") ?: return emptyList()
    val tasks = mutableListOf<WidgetTask>()
    for (index in 0 until array.length()) {
      val item = array.optJSONObject(index) ?: continue
      val title = item.optString("title").trim()
      if (title.isEmpty()) continue
      tasks.add(
        WidgetTask(
          id = item.optString("id"),
          title = title,
          noteTitle = item.optString("noteTitle"),
          memoId = item.optString("memoId"),
          at = item.optLong("at", 0L),
        )
      )
    }
    return tasks
  }

  fun readReminders(context: Context): List<WidgetReminder> {
    val array = payload(context)?.optJSONArray("reminders") ?: return emptyList()
    val reminders = mutableListOf<WidgetReminder>()
    for (index in 0 until array.length()) {
      val item = array.optJSONObject(index) ?: continue
      val id = item.optString("id")
      val fireAt = item.optLong("fireAt", 0L)
      if (id.isEmpty() || fireAt <= 0L) continue
      reminders.add(
        WidgetReminder(
          id = id,
          title = item.optString("title"),
          body = item.optString("body"),
          memoId = item.optString("memoId"),
          fireAt = fireAt,
        )
      )
    }
    return reminders
  }
}
