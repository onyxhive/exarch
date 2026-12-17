package dev.zbib.exarch.alerts

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

private const val DEFAULT_PORT = 7878
private const val SOCKET_PATH = "/ws"
private const val PLAIN_SOCKET_SCHEME = "ws"
private val SOCKET_SCHEME_PATTERN = Regex("^(wss?)://")
private val ANY_SCHEME_PATTERN = Regex("^[a-z]+://")
private val PORT_PATTERN = Regex(":\\d+$")
private val HIVE_FIELDS = listOf("id", "name", "address", "token")

data class Hive(val id: String, val name: String, val address: String, val token: String) {
  val socketUrl: String
    get() {
      val trimmed = address.trim().trimEnd('/')
      val scheme = SOCKET_SCHEME_PATTERN.find(trimmed)?.groupValues?.get(1) ?: PLAIN_SOCKET_SCHEME
      val rest = trimmed.replace(SOCKET_SCHEME_PATTERN, "")
      val slash = rest.indexOf('/')
      val host = if (slash == -1) rest else rest.substring(0, slash)
      val path = if (slash == -1) SOCKET_PATH else rest.substring(slash)
      val needsDefaultPort = scheme == PLAIN_SOCKET_SCHEME && !PORT_PATTERN.containsMatchIn(host)
      return "$scheme://${if (needsDefaultPort) "$host:$DEFAULT_PORT" else host}$path"
    }

  val linkHost: String
    get() {
      val rest = address.trim().lowercase().replace(ANY_SCHEME_PATTERN, "")
      return rest.substringBefore('/').replace(PORT_PATTERN, "").removeSuffix(".")
    }

  val authorization: String?
    get() = token.trim().takeIf { it.isNotEmpty() }?.let { "Bearer $it" }
}

fun JSONObject.textOf(key: String): String? =
  if (has(key) && !isNull(key)) optString(key).takeIf { it.isNotEmpty() } else null

private fun hiveOf(item: JSONObject): Hive? {
  val values = HIVE_FIELDS.map { field -> if (item.has(field) && !item.isNull(field)) item.optString(field) else null }
  val (id, name, address, token) = values
  if (id.isNullOrEmpty() || name == null || address.isNullOrEmpty() || token == null) return null
  return Hive(id, name, address, token)
}

fun hivesOf(json: String?): List<Hive> {
  if (json == null) return emptyList()
  return try {
    val items = JSONArray(json)
    (0 until items.length()).mapNotNull { index -> items.optJSONObject(index)?.let(::hiveOf) }
  } catch (error: JSONException) {
    emptyList()
  }
}
