package `fun`.upup.musicfree.mpvplayer

import android.os.SystemClock
import androidx.test.platform.app.InstrumentationRegistry
import dev.jdtech.mpv.MPVLib
import java.io.File
import org.junit.Assert.*
import org.junit.Test

/** Real bundled mpv, real file and Android effect. Not an acoustic or Bluetooth test. */
class SessionEqualizerDeviceTest {
    @Test fun ownedAudioTrackAcceptsEqDuringPlaybackWithoutChangingTransportOrReplayGain() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val ctx = instrumentation.targetContext
        val file = File.createTempFile("session-eq-", ".mp3", ctx.cacheDir)
        val eq = SessionEqualizer()
        val mpv = requireNotNull(MPVLib.create(ctx))
        try {
            instrumentation.context.assets.open("seek-clock-tone.mp3").use { input ->
                file.outputStream().use { input.copyTo(it) }
            }
            mpv.setOptionString("ao", "audiotrack")
            mpv.setOptionString("vid", "no")
            mpv.setOptionString("vo", "null")
            mpv.setOptionString("replaygain", "album")
            eq.bind(ctx) { id -> mpv.setOptionString("audiotrack-session-id", id) }
            mpv.init()
            mpv.command(arrayOf("loadfile", file.absolutePath, "replace"))
            fun await(predicate: () -> Boolean) {
                val end = SystemClock.elapsedRealtime() + 15000
                while (!predicate()) { assertTrue("timeout", SystemClock.elapsedRealtime() < end); Thread.sleep(40) }
            }
            await { mpv.getPropertyString("current-ao") == "audiotrack" &&
                (mpv.getPropertyDouble("time-pos") ?: 0.0) > 0.25 }
            val before = mpv.getPropertyDouble("time-pos")!!
            val volume = mpv.getPropertyDouble("volume")
            assertEquals("off", eq.status("audiotrack"))
            eq.apply(listOf(4, 2, -1, 0, 3), "audiotrack")
            assertEquals("on", eq.status("audiotrack"))
            assertEquals("configured", eq.status(null))
            assertEquals("unavailable", eq.status("opensles"))
            await { (mpv.getPropertyDouble("time-pos") ?: 0.0) >= before + 0.25 }
            eq.apply(null, "audiotrack")
            assertEquals("off", eq.status("audiotrack"))
            assertEquals(volume, mpv.getPropertyDouble("volume"))
            assertEquals("album", mpv.getPropertyString("replaygain"))
            assertEquals(file.absolutePath, mpv.getPropertyString("path"))
            eq.close()
            assertEquals("unavailable", eq.status("audiotrack"))
        } finally {
            eq.close()
            try { mpv.destroy() } finally { file.delete() }
        }
    }
}
