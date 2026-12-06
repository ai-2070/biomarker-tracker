package io.github.ai2070.biomarkertracker

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.print.PrintAttributes
import android.print.PrintManager
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  /** A file the page asked to save, waiting for the person to choose where (Android's own save screen). */
  private var pendingFile: ByteArray? = null
  private val saveAs = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
    val bytes = pendingFile
    pendingFile = null
    val uri = result.data?.data
    if (bytes == null || uri == null) return@registerForActivityResult
    val saved = try {
      contentResolver.openOutputStream(uri)?.use { it.write(bytes) } != null
    } catch (_: Exception) {
      false
    }
    Toast.makeText(this, if (saved) "Saved." else "The file couldn't be saved.", Toast.LENGTH_SHORT).show()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Android 15+ draws apps under the status and navigation bars. Keep the page out from under them (and
    // the keyboard) by padding its container; the strips behind the bars take the page's colour (setTheme).
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
    setTheme(false)
  }

  /**
   * `window.BTNative` for the page (apps/web/src/app/platform.ts): the bar colours follow its theme, links to
   * other websites open in the person's browser, the doctor report prints through Android's print screen
   * (which also saves as PDF), and downloads (backups, shared protocols) open Android's save screen, because a
   * download link does nothing inside an app. Nothing else is exposed.
   */
  override fun onWebViewCreate(webView: WebView) {
    webView.addJavascriptInterface(
      object {
        @JavascriptInterface
        fun setTheme(dark: Boolean) = runOnUiThread { this@MainActivity.setTheme(dark) }

        @JavascriptInterface
        fun openExternal(url: String) = runOnUiThread {
          val uri = Uri.parse(url)
          if (uri.scheme != "https" && uri.scheme != "http" && uri.scheme != "mailto") return@runOnUiThread
          try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          } catch (_: ActivityNotFoundException) {
            // No browser installed: nothing to open it with.
          }
        }

        @JavascriptInterface
        fun saveFile(name: String, mimeType: String, base64: String) = runOnUiThread {
          pendingFile = android.util.Base64.decode(base64, android.util.Base64.DEFAULT)
          saveAs.launch(
            Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mimeType).putExtra(Intent.EXTRA_TITLE, name),
          )
        }

        @JavascriptInterface
        fun print(name: String) = runOnUiThread {
          val printing = getSystemService(PRINT_SERVICE) as PrintManager
          printing.print(name, webView.createPrintDocumentAdapter(name), PrintAttributes.Builder().build())
        }
      },
      "BTNative",
    )
  }

  /** The strips behind the system bars match the app's top bar and bottom tabs; the bar icons stay readable. */
  private fun setTheme(dark: Boolean) {
    window.decorView.setBackgroundColor(if (dark) 0xFF1E1F24.toInt() else 0xFFFFFFFF.toInt())
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = !dark
      isAppearanceLightNavigationBars = !dark
    }
  }
}
