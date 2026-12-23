package org.edgeever.reminderwidget

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Full-screen alarm-style reminder shown over the lock screen by the
 * full-screen intent notification. Built in code so the module needs no
 * app-level theme or layout coupling.
 */
class EdgeEverReminderAlertActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    configureWindow()
    render(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    render(intent)
  }

  private fun configureWindow() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    }
    @Suppress("DEPRECATION")
    window.addFlags(
      WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
        WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
        WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
    )
  }

  private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

  private fun render(source: Intent) {
    val title = source.getStringExtra("reminder_title")?.takeIf { it.isNotBlank() } ?: "任务提醒"
    val body = source.getStringExtra("reminder_body") ?: ""
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setBackgroundColor(Color.parseColor("#0F172A"))
      setPadding(dp(28), dp(32), dp(28), dp(32))
    }
    root.addView(TextView(this).apply {
      text = "⏰ EdgeEver 提醒"
      setTextColor(Color.parseColor("#34D399"))
      textSize = 18f
      gravity = Gravity.CENTER
      setTypeface(typeface, Typeface.BOLD)
    })
    root.addView(TextView(this).apply {
      text = title
      setTextColor(Color.WHITE)
      textSize = 26f
      gravity = Gravity.CENTER
      setPadding(0, dp(24), 0, 0)
      setTypeface(typeface, Typeface.BOLD)
    })
    if (body.isNotBlank()) {
      root.addView(TextView(this).apply {
        text = body
        setTextColor(Color.parseColor("#CBD5E1"))
        textSize = 16f
        gravity = Gravity.CENTER
        setPadding(0, dp(12), 0, 0)
      })
    }
    root.addView(Button(this).apply {
      text = "知道了"
      textSize = 18f
      setOnClickListener { finish() }
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        dp(52),
      ).apply { topMargin = dp(36) }
    })
    root.addView(Button(this).apply {
      text = "打开 EdgeEver"
      textSize = 18f
      setOnClickListener {
        val launch = packageManager.getLaunchIntentForPackage(packageName)
        if (launch != null) {
          launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
          startActivity(launch)
        }
        finish()
      }
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        dp(52),
      ).apply { topMargin = dp(12) }
    })
    setContentView(root)
  }
}
