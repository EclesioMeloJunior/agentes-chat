package chat.agentes.callservice

import android.content.Intent
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Starts the call's ongoing notification (again, when the microphone or camera changes) and stops it. */
class CallServiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CallService")

    Function("start") { text: String, mic: Boolean, camera: Boolean ->
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(context, CallService::class.java)
        .putExtra(CallService.EXTRA_TEXT, text)
        .putExtra(CallService.EXTRA_MIC, mic)
        .putExtra(CallService.EXTRA_CAMERA, camera)
      try {
        ContextCompat.startForegroundService(context, intent)
        true
      } catch (e: Exception) {
        false
      }
    }

    Function("stop") {
      val context = appContext.reactContext ?: return@Function null
      context.stopService(Intent(context, CallService::class.java))
      null
    }
  }
}
