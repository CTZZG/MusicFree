package `fun`.upup.musicfree.mpvplayer

import android.app.Activity
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.widget.RemoteViews
import `fun`.upup.musicfree.MainActivity
import `fun`.upup.musicfree.R

internal data class WidgetTrack(val title: String, val artist: String, val playing: Boolean, val cover: Bitmap?)

class PlaybackWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        manager.updateAppWidget(ids, buildViews(context, MpvServiceBridge.service?.widgetTrack()))
    }

    companion object {
        fun publish(context: Context) {
            try {
                val manager = AppWidgetManager.getInstance(context)
                val ids = manager.getAppWidgetIds(ComponentName(context, PlaybackWidget::class.java))
                if (ids.isNotEmpty()) {
                    manager.updateAppWidget(ids, buildViews(context, MpvServiceBridge.service?.widgetTrack()))
                }
            } catch (error: RuntimeException) {
                // A dead widget host or oversized binder transaction must not interrupt playback.
                Log.w("PlaybackWidget", "Widget update failed: ${error.javaClass.simpleName}")
            }
        }

        internal fun clearSnapshot(context: Context) {
            context.getSharedPreferences("playback_widget", Context.MODE_PRIVATE)
                .edit().remove("title").remove("artist").apply()
        }

        internal fun buildViews(context: Context, track: WidgetTrack?): RemoteViews {
            val prefs = context.getSharedPreferences("playback_widget", Context.MODE_PRIVATE)
            if (track != null && (track.title != prefs.getString("title", "") || track.artist != prefs.getString("artist", ""))) {
                prefs.edit().putString("title", track.title).putString("artist", track.artist).apply()
            }
            val views = RemoteViews(context.packageName, R.layout.playback_widget)
            val title = track?.title ?: prefs.getString("title", "").orEmpty()
            views.setTextViewText(R.id.widget_title, title.ifBlank { context.getString(R.string.app_name) })
            views.setTextViewText(R.id.widget_artist, track?.artist ?: prefs.getString("artist", ""))
            val cover = track?.cover
            if (cover != null) views.setImageViewBitmap(R.id.widget_cover, cover)
            else views.setImageViewResource(R.id.widget_cover, R.drawable.ic_stat_musicfree)
            val playing = track?.playing == true
            views.setImageViewResource(R.id.widget_toggle, if (playing) R.drawable.ic_notification_pause else R.drawable.ic_notification_play)
            views.setContentDescription(R.id.widget_toggle, context.getString(if (playing) R.string.widget_pause else R.string.widget_play))
            val buttons = mapOf(R.id.widget_root to "open", R.id.widget_cover to "open", R.id.widget_previous to "previous", R.id.widget_toggle to "toggle", R.id.widget_next to "next")
            for ((view, action) in buttons) {
                val intent = Intent(context, WidgetActionActivity::class.java)
                    .setAction(if (title.isBlank()) "open" else action)
                views.setOnClickPendingIntent(view, PendingIntent.getActivity(context, view, intent, PendingIntent.FLAG_IMMUTABLE))
            }
            return views
        }
    }
}

/** A user gesture can always open the UI, even when the previous service process was killed. */
class WidgetActionActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null && MpvServiceBridge.service?.handleWidgetAction(intent.action) != true) {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("musicfree://now-playing"), this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
        }
        finish()
    }
}
