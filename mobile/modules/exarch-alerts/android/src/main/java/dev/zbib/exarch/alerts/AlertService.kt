package dev.zbib.exarch.alerts

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

private const val HIVES_EXTRA = "dev.zbib.exarch.alerts.hives"
private const val STOP_ACTION = "dev.zbib.exarch.alerts.STOP"
private const val CONNECTED_NOTICE_ID = 7878
private const val NETWORK_SETTLE_MS = 2_000L
private val WATCHED_TRANSPORTS = intArrayOf(
  NetworkCapabilities.TRANSPORT_WIFI,
  NetworkCapabilities.TRANSPORT_CELLULAR,
  NetworkCapabilities.TRANSPORT_ETHERNET,
  NetworkCapabilities.TRANSPORT_VPN,
)

private fun shapeOf(network: Network, capabilities: NetworkCapabilities): String {
  val transports = WATCHED_TRANSPORTS.filter(capabilities::hasTransport)
  return "$network:${transports.joinToString(",")}"
}

class AlertService : Service(), HiveEvents {
  private val handler = Handler(Looper.getMainLooper())
  private val sockets = mutableMapOf<String, HiveSocket>()
  private lateinit var notices: AlertNotices
  private lateinit var connectivity: ConnectivityManager
  private val reconnectAll = Runnable { sockets.values.forEach(HiveSocket::reconnect) }
  private var networkShape: String? = null
  private var hasNetworkShape = false
  private val networkWatch = object : ConnectivityManager.NetworkCallback() {
    override fun onAvailable(network: Network) {
      val capabilities = connectivity.getNetworkCapabilities(network) ?: return
      val shape = shapeOf(network, capabilities)
      handler.post { noticeNetwork(shape) }
    }

    override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
      val shape = shapeOf(network, capabilities)
      handler.post { noticeNetwork(shape) }
    }

    override fun onLost(network: Network) {
      handler.post { noticeNetwork(null) }
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    running = this
    notices = AlertNotices(this)
    notices.prepareChannels()
    connectivity = getSystemService(ConnectivityManager::class.java)
    connectivity.registerDefaultNetworkCallback(networkWatch)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == STOP_ACTION) {
      HiveStore.clear(this)
      return stopListening()
    }
    if (!enterForeground()) return stopListening()
    intent?.getStringExtra(HIVES_EXTRA)?.let { hives -> HiveStore.save(this, hives) }
    val hives = HiveStore.load(this)
    if (hives.isEmpty()) return stopListening()
    follow(hives)
    return START_STICKY
  }

  override fun onDestroy() {
    handler.removeCallbacks(reconnectAll)
    connectivity.unregisterNetworkCallback(networkWatch)
    sockets.values.forEach(HiveSocket::stop)
    sockets.clear()
    running = null
    super.onDestroy()
  }

  override fun onAlert(hive: Hive, alert: JSONObject) = notices.post(hive, alert)

  override fun onChatUpdated(hive: Hive, chat: JSONObject) = notices.clearSettled(hive, chat)

  private fun noticeNetwork(shape: String?) {
    val isChange = hasNetworkShape && shape != networkShape
    networkShape = shape
    hasNetworkShape = true
    if (!isChange || shape == null) return
    handler.removeCallbacks(reconnectAll)
    handler.postDelayed(reconnectAll, NETWORK_SETTLE_MS)
  }

  private fun stopListening(): Int {
    stopSelf()
    return START_NOT_STICKY
  }

  private fun enterForeground(): Boolean =
    runCatching {
      ServiceCompat.startForeground(this, CONNECTED_NOTICE_ID, notices.connectedNotice(), foregroundType())
    }.isSuccess

  private fun foregroundType(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
    } else {
      0
    }

  private fun follow(hives: List<Hive>) {
    val wanted = hives.associateBy(Hive::id)
    sockets.keys.filter { hiveId -> wanted[hiveId] != sockets[hiveId]?.hive }.forEach { hiveId ->
      sockets.remove(hiveId)?.stop()
    }
    wanted.values.filter { hive -> hive.id !in sockets }.forEach { hive ->
      sockets[hive.id] = HiveSocket(hive, this).also(HiveSocket::start)
    }
  }

  companion object {
    private var running: AlertService? = null

    fun socketFor(hiveId: String): HiveSocket? = running?.sockets?.get(hiveId)

    fun start(context: Context, hives: String) {
      ContextCompat.startForegroundService(context, serviceIntent(context).putExtra(HIVES_EXTRA, hives))
    }

    fun resume(context: Context) {
      runCatching { ContextCompat.startForegroundService(context, serviceIntent(context)) }
    }

    fun stop(context: Context) {
      runCatching { context.startService(serviceIntent(context).setAction(STOP_ACTION)) }
    }

    private fun serviceIntent(context: Context): Intent = Intent(context, AlertService::class.java)
  }
}
