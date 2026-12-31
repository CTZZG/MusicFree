package `fun`.upup.musicfree.mpvplayer

import java.util.Collections

/** The active index belongs to PlaybackState. QueueItem payloads only depend on the ordered tracks. */
internal class MpvSessionQueue {
    data class Snapshot(val tracks: List<MpvQueueTrack>, val index: Int)

    @Volatile
    var current = Snapshot(emptyList(), -1)
        private set

    /** Compare off the main looper when the native module receives a new list. */
    @Synchronized
    fun update(tracks: List<MpvQueueTrack>, index: Int): Boolean {
        val old = current
        val changed = old.tracks != tracks
        if (changed || old.index != index) {
            val items = if (changed) Collections.unmodifiableList(ArrayList(tracks)) else old.tracks
            current = Snapshot(items, index)
        }
        return changed
    }
}
