package dev.zbib.exarch.alerts

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

private val RESTART_ACTIONS = setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED)

class RestartReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action !in RESTART_ACTIONS) return
    if (HiveStore.load(context).isEmpty()) return
    AlertService.resume(context)
  }
}
