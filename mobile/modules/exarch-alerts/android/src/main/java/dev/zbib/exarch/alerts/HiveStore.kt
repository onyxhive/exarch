package dev.zbib.exarch.alerts

import android.content.Context
import android.content.SharedPreferences

private const val STORE_FILE = "exarch_alert_hives"
private const val HIVES_KEY = "hives"

object HiveStore {
  fun save(context: Context, hives: String) {
    preferences(context).edit().putString(HIVES_KEY, hives).apply()
  }

  fun load(context: Context): List<Hive> = hivesOf(preferences(context).getString(HIVES_KEY, null))

  fun clear(context: Context) {
    preferences(context).edit().remove(HIVES_KEY).apply()
  }

  private fun preferences(context: Context): SharedPreferences =
    context.getSharedPreferences(STORE_FILE, Context.MODE_PRIVATE)
}
