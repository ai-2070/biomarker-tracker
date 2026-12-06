package io.github.ai2070.healthconnect

import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

/** What the app does with Health Connect data, in plain words. Shown from Health Connect's permission screens. */
class PermissionsRationaleActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        title = getString(R.string.hc_rationale_title)
        val pad = (20 * resources.displayMetrics.density).toInt()
        val text = TextView(this).apply {
            text = getString(R.string.hc_rationale_text)
            textSize = 16f
            setPadding(pad, pad, pad, pad)
        }
        setContentView(ScrollView(this).apply { addView(text) })
    }
}
