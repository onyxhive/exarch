package dev.zbib.exarch.alerts

import android.content.Intent
import org.json.JSONObject

const val APPROVE = "once"
const val DENY = "deny"
private const val ANSWER_ACTION = "dev.zbib.exarch.alerts.ANSWER"
private const val HIVE_EXTRA = "hiveId"
private const val CHAT_EXTRA = "chatId"
private const val REQUEST_EXTRA = "requestId"
private const val DECISION_EXTRA = "decision"
private val DECISIONS = setOf(APPROVE, DENY)

data class PermissionAnswer(val hiveId: String, val chatId: String, val requestId: String, val decision: String) {
  val requestCode: Int
    get() = "$hiveId.$chatId/$decision".hashCode()

  val args: JSONObject
    get() = JSONObject().put("chatId", chatId).put("requestId", requestId).put("decision", decision)

  fun intoIntent(intent: Intent): Intent =
    intent
      .setAction(ANSWER_ACTION)
      .putExtra(HIVE_EXTRA, hiveId)
      .putExtra(CHAT_EXTRA, chatId)
      .putExtra(REQUEST_EXTRA, requestId)
      .putExtra(DECISION_EXTRA, decision)

  companion object {
    fun from(intent: Intent): PermissionAnswer? {
      if (intent.action != ANSWER_ACTION) return null
      val hiveId = intent.getStringExtra(HIVE_EXTRA) ?: return null
      val chatId = intent.getStringExtra(CHAT_EXTRA) ?: return null
      val requestId = intent.getStringExtra(REQUEST_EXTRA) ?: return null
      val decision = intent.getStringExtra(DECISION_EXTRA)?.takeIf { it in DECISIONS } ?: return null
      return PermissionAnswer(hiveId, chatId, requestId, decision)
    }
  }
}
