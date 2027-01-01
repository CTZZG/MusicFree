package `fun`.upup.musicfree.mp3Util

import android.graphics.BitmapFactory
import android.net.Uri
import androidx.test.platform.app.InstrumentationRegistry
import com.facebook.react.bridge.Promise
import `fun`.upup.musicfree.mpvplayer.NativePlaybackTestContext
import java.io.File
import java.lang.reflect.Proxy
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.*
import org.junit.Test

class CoverReadInstrumentedTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext

    private class Result {
        val done = CountDownLatch(1)
        val calls = AtomicInteger()
        var method = ""
        var result: Any? = null
        var worker: Thread? = null
        val promise = Proxy.newProxyInstance(
            Promise::class.java.classLoader, arrayOf(Promise::class.java),
        ) { _, event, args ->
            if (event.name == "resolve" || event.name == "reject") {
                calls.incrementAndGet()
                method = event.name
                result = args?.firstOrNull()
                worker = Thread.currentThread()
                done.countDown()
            }
            null
        } as Promise

        fun await(expected: String): Any? {
            assertTrue("cover promise timed out", done.await(10, TimeUnit.SECONDS))
            assertEquals(expected, method)
            assertEquals(1, calls.get())
            return result
        }
    }

    @Test fun coldReadAndCacheHitPublishTheSameCompleteImageOffTheCaller() {
        val module = Mp3UtilModule(NativePlaybackTestContext(context))
        val audio = File.createTempFile("cover-read-", ".mp3", context.cacheDir)
        var output: File? = null
        try {
            instrumentation.context.assets.open("cover-read.mp3").use { input ->
                audio.outputStream().use { input.copyTo(it) }
            }
            val caller = Thread.currentThread()
            repeat(2) {
                val read = Result()
                module.getMediaCoverImg(audio.absolutePath, read.promise)
                val uri = read.await("resolve") as String
                assertNotSame(caller, read.worker)
                val image = File(requireNotNull(Uri.parse(uri).path))
                output?.let { previous -> assertEquals(previous, image) }
                output = image
                val bitmap = requireNotNull(BitmapFactory.decodeFile(image.path))
                try {
                    assertEquals(128, bitmap.width)
                    assertEquals(96, bitmap.height)
                } finally {
                    bitmap.recycle()
                }
            }
            val missing = Result()
            module.getMediaCoverImg(audio.path + ".missing", missing.promise)
            assertEquals("File not exist", missing.await("reject"))
            assertNotSame(caller, missing.worker)
        } finally {
            module.invalidate()
            audio.delete()
            output?.delete()
        }
    }

    @Test fun queuedAndPostInvalidationReadsAreCancelledExactlyOnce() {
        val module = Mp3UtilModule(NativePlaybackTestContext(context))
        val executor = Mp3UtilModule::class.java.getDeclaredField("coverReadExecutor")
            .apply { isAccessible = true }.get(module) as ExecutorService
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        try {
            executor.execute {
                entered.countDown()
                try { release.await(10, TimeUnit.SECONDS) } catch (_: InterruptedException) { }
            }
            assertTrue(entered.await(5, TimeUnit.SECONDS))
            val queued = Result()
            module.getMediaCoverImg("/unused.mp3", queued.promise)
            assertEquals(1L, queued.done.count)
            module.invalidate()
            val late = Result()
            module.getMediaCoverImg("/unused.mp3", late.promise)
            assertTrue(executor.awaitTermination(5, TimeUnit.SECONDS))
            assertEquals("E_METADATA_CANCELLED", queued.await("reject"))
            assertEquals("E_METADATA_CANCELLED", late.await("reject"))
        } finally {
            release.countDown()
            module.invalidate()
        }
    }
}
