package `fun`.upup.musicfree.mpvplayer

import org.junit.Assert.*
import org.junit.Test

class MpvSessionQueueTest {
    private val a = MpvQueueTrack("a", "Title", "Artist", "Album", null)
    private val b = a.copy(id = "b")

    @Test fun indexOnlySkipsRetainThePublishedList() {
        val queue = MpvSessionQueue()
        val tracks = List(1000) { a.copy(id = it.toString()) }
        assertTrue(queue.update(tracks, 0))
        val first = queue.current
        for (index in 1..200) {
            assertFalse(queue.update(tracks.map { it.copy() }, index))
            assertSame(first.tracks, queue.current.tracks)
            assertEquals(index, queue.current.index)
        }
        assertEquals(0, first.index)
    }

    @Test fun everyVisibleFieldOrderAndClearInvalidateThePayload() {
        val queue = MpvSessionQueue()
        for (next in listOf(a.copy(title = "T"), a.copy(artist = "A"), a.copy(album = "B"),
            a.copy(artwork = "cover"), a.copy(id = "c"))) {
            queue.update(listOf(a, b), 0)
            assertTrue(queue.update(listOf(next, b), 0))
            assertEquals(next, queue.current.tracks.first())
        }
        val input = mutableListOf(a, b)
        queue.update(input, 0)
        input.reverse()
        assertEquals(listOf(a, b), queue.current.tracks)
        assertTrue(queue.update(input, 1))
        assertEquals(listOf(b, a), queue.current.tracks)
        assertTrue(queue.update(emptyList(), -1))
        assertEquals(MpvSessionQueue.Snapshot(emptyList(), -1), queue.current)
    }
}
