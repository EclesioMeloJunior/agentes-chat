package chat.agentes.fileexport

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.Serializable
import java.net.URI
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private data class Document(val name: String, val mime: String) : Serializable

// The system grants write access to just the chosen document, including in Downloads.
private class CreateDocument : AppContextActivityResultContract<Document, Uri?> {
  override fun createIntent(context: Context, input: Document) =
    Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = input.mime.ifBlank { "application/octet-stream" }
      putExtra(Intent.EXTRA_TITLE, input.name)
    }

  override fun parseResult(input: Document, resultCode: Int, intent: Intent?): Uri? =
    if (resultCode == Activity.RESULT_OK) intent?.data else null
}

class FileExportModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FileExport")

    lateinit var picker: AppContextActivityResultLauncher<Document, Uri?>
    RegisterActivityContracts {
      picker = registerForActivityResult(CreateDocument())
    }

    AsyncFunction("save") Coroutine { uri: URI, mime: String ->
      val file = File(uri).canonicalFile
      val root = File(appContext.cacheDirectory, "files").canonicalFile
      require(file.startsWith(root) && file.isFile)
      val destination = picker.launch(Document(file.name, mime)) ?: return@Coroutine false
      val resolver = requireNotNull(appContext.reactContext).contentResolver
      withContext(Dispatchers.IO) {
        require(destination.scheme == "content")
        requireNotNull(resolver.openOutputStream(destination, "wt")).use { output ->
          file.inputStream().use { input -> input.copyTo(output) }
        }
      }
      true
    }
  }
}
