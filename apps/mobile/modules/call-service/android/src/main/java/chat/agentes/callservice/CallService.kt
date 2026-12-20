package chat.agentes.callservice

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/**
 * The call's ongoing notification: while it shows, Android keeps the call's microphone (and its camera, while on) open
 * with the app in the background. A tap opens the app. Started and stopped by `CallServiceModule`.
 */
class CallService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val text = intent?.getStringExtra(EXTRA_TEXT) ?: ""
    val types = typesOf(intent?.getBooleanExtra(EXTRA_MIC, false) == true, intent?.getBooleanExtra(EXTRA_CAMERA, false) == true)
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL) == null) {
      manager.createNotificationChannel(NotificationChannel(CHANNEL, text, NotificationManager.IMPORTANCE_LOW))
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val notification = NotificationCompat.Builder(this, CHANNEL)
      .setContentTitle(text)
      .setSmallIcon(smallIcon())
      .setOngoing(true)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setContentIntent(open)
      .build()
    try {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, types)
    } catch (e: Exception) {
      // Refused (a permission withdrawn meanwhile). A service started this way that stops before going foreground
      // crashes the app, so it goes foreground as playback, which needs no permission at run time; the call then goes
      // on while the app is in view.
      try {
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, playbackType())
      } catch (again: Exception) {
        stopSelf()
      }
    }
    return START_NOT_STICKY
  }

  /** The notifications' own icon (expo-notifications makes it), else the app's. */
  private fun smallIcon(): Int =
    resources.getIdentifier("notification_icon", "drawable", packageName).takeIf { it != 0 } ?: applicationInfo.icon

  companion object {
    const val CHANNEL = "calls_ongoing"
    const val NOTIFICATION_ID = 4417
    const val EXTRA_TEXT = "text"
    const val EXTRA_MIC = "mic"
    const val EXTRA_CAMERA = "camera"

    /** The service's types: what the call uses now. Listen-only (no microphone allowed), it plays only. */
    fun typesOf(mic: Boolean, camera: Boolean): Int {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return 0
      var types = 0
      if (mic) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
      if (camera) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
      return if (types == 0) playbackType() else types
    }

    fun playbackType(): Int =
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) 0 else ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
  }
}
