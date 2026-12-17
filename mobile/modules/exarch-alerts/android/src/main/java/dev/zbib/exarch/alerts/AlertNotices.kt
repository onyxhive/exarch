package dev.zbib.exarch.alerts

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.core.app.NotificationCompat
import org.json.JSONObject

private const val ALERTS_CHANNEL = "chatAlerts"
private const val CONNECTION_CHANNEL = "hiveConnection"
private const val ALERT_NOTIFICATION_ID = 1
private const val KIND_EXTRA = "dev.zbib.exarch.alerts.kind"
private const val APPROVAL_KIND = "approval"
private const val QUESTION_KIND = "question"
private const val LINK_SCHEME = "exarch"
private const val LINK_SCREEN = "open"
private const val PENDING_FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
private val WAITING_STATES = mapOf(APPROVAL_KIND to "permission", QUESTION_KIND to "question")

data class AlertPlace(val hive: Hive, val chatId: String) {
  val tag: String
    get() = "${hive.id}.$chatId"
}

class AlertNotices(private val context: Context) {
  private val manager = context.getSystemService(NotificationManager::class.java)

  fun prepareChannels() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val alerts = NotificationChannel(ALERTS_CHANNEL, "Chat alerts", NotificationManager.IMPORTANCE_HIGH)
    alerts.description = "A chat needs your approval, asked a question, finished or failed"
    val connection =
      NotificationChannel(CONNECTION_CHANNEL, "Connected to your hives", NotificationManager.IMPORTANCE_LOW)
    connection.description = "The quiet notice Android shows while Exarch listens for chat alerts"
    connection.setShowBadge(false)
    manager.createNotificationChannels(listOf(alerts, connection))
  }

  fun connectedNotice(): Notification =
    NotificationCompat.Builder(context, CONNECTION_CHANNEL)
      .setSmallIcon(R.drawable.exarch_notification_icon)
      .setContentTitle("Connected to your hives")
      .setContentText("Exarch is listening for chat alerts")
      .setOngoing(true)
      .setShowWhen(false)
      .setPriority(NotificationCompat.PRIORITY_MIN)
      .setContentIntent(openApp())
      .build()

  fun post(hive: Hive, alert: JSONObject) {
    val chatId = alert.textOf("chatId") ?: return
    val kind = alert.textOf("kind") ?: return
    val place = AlertPlace(hive, chatId)
    val body = alert.optString("body")
    val builder = alertBuilder(place, kind)
      .setContentTitle(alert.optString("title"))
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
    val approval = alert.optJSONObject("approval")
    if (kind == APPROVAL_KIND && approval != null) addAnswers(builder, place, approval)
    show(place, builder)
  }

  fun showUnsent(place: AlertPlace) {
    val builder = alertBuilder(place, APPROVAL_KIND)
      .setContentTitle("Couldn't send your answer")
      .setContentText("Open the chat to answer there")
    show(place, builder)
  }

  fun dismiss(place: AlertPlace) {
    manager.cancel(place.tag, ALERT_NOTIFICATION_ID)
  }

  fun clearSettled(hive: Hive, chat: JSONObject) {
    val place = AlertPlace(hive, chat.textOf("id") ?: return)
    val waitingState = WAITING_STATES[shownKind(place)] ?: return
    if (chat.optString("state") != waitingState) dismiss(place)
  }

  private fun shownKind(place: AlertPlace): String? =
    manager.activeNotifications
      .firstOrNull { shown -> shown.tag == place.tag && shown.id == ALERT_NOTIFICATION_ID }
      ?.notification
      ?.extras
      ?.getString(KIND_EXTRA)

  private fun show(place: AlertPlace, builder: NotificationCompat.Builder) {
    if (!manager.areNotificationsEnabled()) return
    manager.notify(place.tag, ALERT_NOTIFICATION_ID, builder.build())
  }

  private fun alertBuilder(place: AlertPlace, kind: String): NotificationCompat.Builder =
    NotificationCompat.Builder(context, ALERTS_CHANNEL)
      .setSmallIcon(R.drawable.exarch_notification_icon)
      .setSubText(place.hive.name)
      .setAutoCancel(true)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setContentIntent(openChat(place))
      .addExtras(Bundle().apply { putString(KIND_EXTRA, kind) })

  private fun addAnswers(builder: NotificationCompat.Builder, place: AlertPlace, approval: JSONObject) {
    val requestId = approval.textOf("requestId") ?: return
    if (approval.optBoolean("offersApprove")) {
      builder.addAction(0, "Approve", answerIntent(PermissionAnswer(place.hive.id, place.chatId, requestId, APPROVE)))
    }
    builder.addAction(0, "Deny", answerIntent(PermissionAnswer(place.hive.id, place.chatId, requestId, DENY)))
  }

  private fun answerIntent(answer: PermissionAnswer): PendingIntent {
    val intent = answer.intoIntent(Intent(context, AnswerReceiver::class.java))
    return PendingIntent.getBroadcast(context, answer.requestCode, intent, PENDING_FLAGS)
  }

  private fun openChat(place: AlertPlace): PendingIntent {
    val link = Uri.Builder()
      .scheme(LINK_SCHEME)
      .authority(LINK_SCREEN)
      .appendQueryParameter("hive", place.hive.id)
      .appendQueryParameter("host", place.hive.linkHost)
      .appendQueryParameter("chat", place.chatId)
      .build()
    val intent = Intent(Intent.ACTION_VIEW, link)
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, place.tag.hashCode(), intent, PENDING_FLAGS)
  }

  private fun openApp(): PendingIntent? {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    return PendingIntent.getActivity(context, 0, intent, PENDING_FLAGS)
  }
}
