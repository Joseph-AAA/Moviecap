package expo.modules.moviecapffmpeg

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

/**
 * Keeps an export running when the user leaves the app or the screen turns
 * off: a foreground service (with a "MovieCap is exporting…" notification)
 * tells Android not to stop the app, and a partial wake lock keeps the
 * processor running. Started when an export begins, stopped when it ends.
 */
class ExportKeepAliveService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "MovieCap is exporting…"
    currentTitle = title
    val notification = buildNotification(this, title, null)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
        startForeground(
          NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING,
        )
      } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(
          NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
        )
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (e: Throwable) {
      // Not allowed right now (e.g. started from the background): the export
      // still runs, just without the extra protection.
      stopSelf()
      return START_NOT_STICKY
    }
    running = true

    if (wakeLock == null) {
      val power = getSystemService(Context.POWER_SERVICE) as PowerManager
      wakeLock = power.newWakeLock(
        PowerManager.PARTIAL_WAKE_LOCK,
        "MovieCap:export",
      ).apply {
        setReferenceCounted(false)
        // Safety net: never hold it longer than 3 hours.
        acquire(3 * 60 * 60 * 1000L)
      }
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    running = false
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
    super.onDestroy()
  }

  companion object {
    const val EXTRA_TITLE = "title"
    private const val CHANNEL_ID = "moviecap-export"
    private const val NOTIFICATION_ID = 4711

    @Volatile private var running = false
    @Volatile private var currentTitle = "MovieCap is exporting…"

    /**
     * Show how far the export is (0-100) in the notification: "… 45%" and
     * a filled bar. Does nothing when the service isn't running.
     */
    fun updateProgress(context: Context, percent: Int) {
      if (!running) return
      try {
        val manager =
          context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(
          NOTIFICATION_ID,
          buildNotification(context, currentTitle, percent.coerceIn(0, 100)),
        )
      } catch (e: Throwable) {
        // never disturb the export
      }
    }

    private fun buildNotification(
      context: Context,
      title: String,
      percent: Int?,
    ): Notification {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        manager.createNotificationChannel(
          NotificationChannel(
            CHANNEL_ID,
            "Video export",
            NotificationManager.IMPORTANCE_LOW,
          ).apply { description = "Shown while a video is being exported." },
        )
      }
      // Tapping the notification opens the app.
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val open = launch?.let {
        PendingIntent.getActivity(
          context,
          0,
          it,
          PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
      }
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(context)
      }
      return builder
        .setContentTitle(if (percent != null) "$title $percent%" else title)
        .setContentText("You can leave the app; the export keeps going.")
        .setSmallIcon(android.R.drawable.stat_sys_upload)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .apply {
          if (percent != null) setProgress(100, percent, false)
          else setProgress(0, 0, true)
        }
        .apply { if (open != null) setContentIntent(open) }
        .build()
    }
  }
}
