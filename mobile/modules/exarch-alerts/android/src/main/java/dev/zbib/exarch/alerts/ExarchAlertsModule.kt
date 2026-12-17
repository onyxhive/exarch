package dev.zbib.exarch.alerts

import android.Manifest
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ExarchAlertsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ExarchAlerts")

    Function("startAlerts") { hives: String ->
      AlertService.start(context, hives)
    }

    Function("stopAlerts") {
      AlertService.stop(context)
    }

    AsyncFunction("requestNotificationPermission") { promise: Promise ->
      requestNotificationPermission(promise)
    }
  }

  private fun requestNotificationPermission(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      promise.resolve(mapOf("granted" to NotificationManagerCompat.from(context).areNotificationsEnabled()))
      return
    }
    val permission = Manifest.permission.POST_NOTIFICATIONS
    Permissions.askForPermissionsWithPermissionsManager(appContext.permissions, promise, permission)
  }
}
