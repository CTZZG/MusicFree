package `fun`.upup.musicfree.mpvplayer

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.BitmapDrawable
import android.os.Process
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import androidx.test.platform.app.InstrumentationRegistry
import `fun`.upup.musicfree.R
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import java.util.concurrent.FutureTask
import org.junit.Test

class PlaybackWidgetTest {
    @Test fun registeredWidgetCanReapplyTrackAndRecoverItsColdSnapshot() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val provider = AppWidgetManager.getInstance(context)
            .getInstalledProvidersForPackage(context.packageName, Process.myUserHandle())
            .single { it.provider == ComponentName(context, PlaybackWidget::class.java) }
        assertEquals(0, provider.updatePeriodMillis)
        assertEquals(4, provider.targetCellWidth)
        assertEquals(1, provider.targetCellHeight)

        val prefs = context.getSharedPreferences("playback_widget", Context.MODE_PRIVATE)
        val originalTitle = prefs.getString("title", null)
        val originalArtist = prefs.getString("artist", null)
        try {
            val assertions = FutureTask<Unit> {
                val cover = Bitmap.createBitmap(32, 32, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.BLUE) }
                val first = PlaybackWidget.buildViews(context, WidgetTrack("A", "Artist A", true, cover))
                val view = first.apply(context, FrameLayout(context))
                assertEquals("A", view.findViewById<TextView>(R.id.widget_title).text.toString())
                assertEquals(context.getString(R.string.widget_pause), view.findViewById<ImageView>(R.id.widget_toggle).contentDescription)
                assertTrue(view.findViewById<ImageView>(R.id.widget_cover).drawable is BitmapDrawable)
                val next = PlaybackWidget.buildViews(context, WidgetTrack("B", "Artist B", false, null))
                next.reapply(context, view)
                val image = view.findViewById<ImageView>(R.id.widget_cover)
                assertNotNull(image.drawable)
                assertFalse(image.drawable is BitmapDrawable)
                PlaybackWidget.buildViews(context, null).reapply(context, view)
                assertEquals("B", view.findViewById<TextView>(R.id.widget_title).text.toString())
                assertEquals("Artist B", view.findViewById<TextView>(R.id.widget_artist).text.toString())
                assertEquals(context.getString(R.string.widget_play), view.findViewById<ImageView>(R.id.widget_toggle).contentDescription)
                // Ordinary process loss restored B above. An explicit clear must
                // survive the same cold read, and a later track must still work.
                PlaybackWidget.clearSnapshot(context)
                PlaybackWidget.buildViews(context, null).reapply(context, view)
                assertEquals(context.getString(R.string.app_name), view.findViewById<TextView>(R.id.widget_title).text.toString())
                assertEquals("", view.findViewById<TextView>(R.id.widget_artist).text.toString())
                assertFalse(prefs.contains("title"))
                PlaybackWidget.buildViews(context, WidgetTrack("C", "", true, null)).reapply(context, view)
                assertEquals("C", view.findViewById<TextView>(R.id.widget_title).text.toString())
                for (id in intArrayOf(R.id.widget_root, R.id.widget_toggle, R.id.widget_next, R.id.widget_previous)) {
                    assertTrue(view.findViewById<android.view.View>(id).hasOnClickListeners())
                }
            }
            instrumentation.runOnMainSync(assertions)
            assertions.get()
        } finally {
            prefs.edit().putString("title", originalTitle).putString("artist", originalArtist).apply()
        }
    }
}
