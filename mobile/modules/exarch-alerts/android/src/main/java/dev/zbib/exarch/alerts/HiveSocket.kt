package dev.zbib.exarch.alerts

import android.os.Handler
import android.os.Looper
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import kotlin.random.Random

interface HiveEvents {
  fun onAlert(hive: Hive, alert: JSONObject)

  fun onChatUpdated(hive: Hive, chat: JSONObject)
}

private const val UNAUTHORIZED_CLOSE_CODE = 4401
private const val NORMAL_CLOSE_CODE = 1000
private const val FAILED_CLOSE_CODE = 1006
private const val CONNECT_TIMEOUT_SECONDS = 10L
private const val PING_INTERVAL_SECONDS = 60L
private const val CALL_TIMEOUT_MS = 8_000L
private const val MAX_JITTER_SHARE = 0.5
private val RETRY_DELAYS_MS = longArrayOf(1_000, 2_000, 4_000, 8_000, 15_000, 30_000, 60_000)
private const val WATCH_CHATS_COMMAND = "watch_chats"
private const val WATCH_CALL_ID = "watch"
private const val PHONE_ALERT_EVENT = "phone-alert"
private const val CHAT_UPDATED_EVENT = "chat-updated"

private val sharedClient: OkHttpClient by lazy {
  OkHttpClient.Builder()
    .connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
    .readTimeout(0, TimeUnit.MILLISECONDS)
    .pingInterval(PING_INTERVAL_SECONDS, TimeUnit.SECONDS)
    .build()
}

private fun callMessage(id: String, command: String, args: JSONObject): String =
  JSONObject().put("type", "call").put("id", id).put("cmd", command).put("args", args).toString()

private class HiveCall(val id: String, val message: String, private val done: (Boolean) -> Unit) {
  private var isSettled = false

  fun settle(isAnswered: Boolean) {
    if (isSettled) return
    isSettled = true
    done(isAnswered)
  }
}

class HiveSocket(val hive: Hive, private val events: HiveEvents?) {
  private val handler = Handler(Looper.getMainLooper())
  private val unsentCalls = mutableListOf<HiveCall>()
  private val sentCalls = mutableMapOf<String, HiveCall>()
  private val retry = Runnable { open() }
  private var socket: WebSocket? = null
  private var isOnline = false
  private var isRunning = false
  private var generation = 0
  private var attempt = 0
  private var callCount = 0

  fun start() {
    if (isRunning) return
    isRunning = true
    attempt = 0
    open()
  }

  fun stop() {
    isRunning = false
    disconnect()
    failCalls(unsentCalls.toList())
    unsentCalls.clear()
  }

  fun reconnectSoon() {
    if (!isRunning || socket != null) return
    attempt = 0
    open()
  }

  fun reconnect() {
    if (!isRunning) return
    disconnect()
    attempt = 0
    open()
  }

  fun call(command: String, args: JSONObject, done: (Boolean) -> Unit) {
    callCount += 1
    val id = "answer-$callCount"
    val call = HiveCall(id, callMessage(id, command, args), done)
    handler.postDelayed({ forget(call) }, CALL_TIMEOUT_MS)
    unsentCalls.add(call)
    if (isOnline) sendUnsentCalls() else reconnectSoon()
  }

  private fun forget(call: HiveCall) {
    unsentCalls.remove(call)
    sentCalls.remove(call.id)
    call.settle(false)
  }

  private fun open() {
    handler.removeCallbacks(retry)
    generation += 1
    val request = try {
      Request.Builder().url(hive.socketUrl).apply { hive.authorization?.let { header("Authorization", it) } }.build()
    } catch (error: IllegalArgumentException) {
      isRunning = false
      return
    }
    socket = sharedClient.newWebSocket(request, Listener(generation))
  }

  private fun disconnect() {
    generation += 1
    handler.removeCallbacks(retry)
    socket?.close(NORMAL_CLOSE_CODE, null)
    socket = null
    isOnline = false
    failCalls(sentCalls.values.toList())
    sentCalls.clear()
  }

  private fun failCalls(calls: List<HiveCall>) {
    calls.forEach { call -> call.settle(false) }
  }

  private fun sendUnsentCalls() {
    val open = socket ?: return
    val calls = unsentCalls.toList()
    unsentCalls.clear()
    calls.forEach { call ->
      sentCalls[call.id] = call
      open.send(call.message)
    }
  }

  private fun greet() {
    isOnline = true
    attempt = 0
    socket?.send(callMessage(WATCH_CALL_ID, WATCH_CHATS_COMMAND, JSONObject().put("chatIds", JSONArray())))
    sendUnsentCalls()
  }

  private fun receive(text: String) {
    val message = try {
      JSONObject(text)
    } catch (error: JSONException) {
      return
    }
    when (message.optString("type")) {
      "hello" -> greet()
      "result" -> sentCalls.remove(message.optString("id"))?.settle(message.optBoolean("ok"))
      "event" -> receiveEvent(message.optString("name"), message.optJSONObject("payload"))
    }
  }

  private fun receiveEvent(name: String, payload: JSONObject?) {
    if (payload == null) return
    when (name) {
      PHONE_ALERT_EVENT -> events?.onAlert(hive, payload)
      CHAT_UPDATED_EVENT -> events?.onChatUpdated(hive, payload)
    }
  }

  private fun handleClose(code: Int) {
    disconnect()
    if (!isRunning) return
    if (code == UNAUTHORIZED_CLOSE_CODE) attempt = RETRY_DELAYS_MS.lastIndex
    scheduleRetry()
  }

  private fun scheduleRetry() {
    val ceiling = RETRY_DELAYS_MS[minOf(attempt, RETRY_DELAYS_MS.size - 1)]
    attempt += 1
    handler.postDelayed(retry, (ceiling * (1 - MAX_JITTER_SHARE * Random.nextDouble())).toLong())
  }

  private inner class Listener(private val opened: Int) : WebSocketListener() {
    private fun onCurrent(work: () -> Unit) {
      handler.post { if (opened == generation) work() }
    }

    override fun onMessage(webSocket: WebSocket, text: String) = onCurrent { receive(text) }

    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
      webSocket.close(NORMAL_CLOSE_CODE, null)
      onCurrent { handleClose(code) }
    }

    override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = onCurrent { handleClose(code) }

    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) =
      onCurrent { handleClose(FAILED_CLOSE_CODE) }
  }
}
