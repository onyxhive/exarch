package dev.zbib.exarch.alerts

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

private const val ANSWER_COMMAND = "answer_permission"

class AnswerReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val answer = PermissionAnswer.from(intent) ?: return
    val hive = HiveStore.load(context).firstOrNull { it.id == answer.hiveId } ?: return
    val place = AlertPlace(hive, answer.chatId)
    val notices = AlertNotices(context)
    val pending = goAsync()
    send(hive, answer) { isSent ->
      if (isSent) notices.dismiss(place) else notices.showUnsent(place)
      pending.finish()
    }
  }

  private fun send(hive: Hive, answer: PermissionAnswer, done: (Boolean) -> Unit) {
    val live = AlertService.socketFor(hive.id)
    if (live != null) {
      live.call(ANSWER_COMMAND, answer.args, done)
      return
    }
    val once = HiveSocket(hive, null)
    once.start()
    once.call(ANSWER_COMMAND, answer.args) { isSent ->
      once.stop()
      done(isSent)
    }
  }
}
