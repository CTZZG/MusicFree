package `fun`.upup.musicfree.mpvplayer

import android.Manifest
import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.support.v4.media.session.MediaControllerCompat
import androidx.test.platform.app.InstrumentationRegistry
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReadableMap
import dev.jdtech.mpv.MPVLib
import java.io.DataOutputStream
import java.io.File
import java.lang.reflect.Proxy
import java.net.InetAddress
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.PI
import kotlin.math.sin
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test

/** Real module -> libmpv -> playback service, without a JS runtime or estimated raw reads. */
class LiveUpdateEngineProgressTest {
    private data class PlaybackError(val code: String?, val mediaId: String?, val generation: Double, val kind: String?, val at: Long)
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val notifications = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    private var module: MpvPlayerModule? = null
    private lateinit var engine: MPVLib
    private lateinit var tone: File
    private lateinit var controller: MediaControllerCompat
    private val playbackErrors = CopyOnWriteArrayList<PlaybackError>()
    private val service: MpvPlaybackService get() = requireNotNull(MpvServiceBridge.service)

    @Before
    fun startRealPlayback() {
        assumeTrue("Live Update needs Android 16", Build.VERSION.SDK_INT >= 36)
        instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.POST_NOTIFICATIONS)
        tone = File.createTempFile("engine-progress-", ".wav", context.cacheDir)
        writeTone(tone)
        instrumentation.runOnMainSync { module = MpvPlayerModule(NativePlaybackTestContext(context) { name, payload ->
            if (name == "onMpvError" && payload is ReadableMap && payload.hasKey("loadGeneration")) {
                playbackErrors.add(PlaybackError(payload.getString("code"), payload.getString("mediaId"),
                    payload.getDouble("loadGeneration"), payload.getString("renditionKind"), SystemClock.elapsedRealtime()))
            }
        }) }
        call { requireNotNull(module).initialize(JavaOnlyMap.of("progressIntervalMs", 250.0), it) }
        await("playback service") { MpvServiceBridge.service != null }
        instrumentation.runOnMainSync {
            service.onLiveUpdateLyricEnabledChanged(true)
            controller = MediaControllerCompat(context, requireNotNull(service.mediaSessionTokenOrNull()))
            // Read this module's actual JNI handle. Keep access test-only: no production debug endpoint.
            val field = MpvPlayerModule::class.java.getDeclaredField("mpvInstance")
            field.isAccessible = true
            engine = field.get(requireNotNull(module)) as MPVLib
        }
        call {
            requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
                "url", tone.absolutePath, "title", "Raw engine progress fixture", "artist", "E2E",
                "duration", 90.0, "autoPlay", true, "mediaId", "raw-progress", "loadGeneration", 1.0,
            ), it)
        }
        awaitPlaying()
    }

    @After
    fun releaseRealPlayback() {
        // Includes callbacks, retries, JNI observer, audio focus and test tone on failed assertions too.
        instrumentation.runOnMainSync {
            module?.invalidate()
            module = null
            MpvServiceBridge.liveUpdateLyric.setEnabled(false)
            MpvServiceBridge.playbackHold.claim()
        }
        await("playback service released") { MpvServiceBridge.service == null }
        if (::tone.isInitialized) tone.delete()
    }

    @Test
    fun failedVideoLoadReportsItsOwnerBeforeTheActivationTimeoutAndRestoresAudio() {
        call { requireNotNull(module).pause(it) }
        call { requireNotNull(module).seekTo(37.0, it) }
        await("original audio checkpoint") { onMain {
            kotlin.math.abs((engine.getPropertyDouble("time-pos") ?: -1.0) - 37.0) < .25
        } }
        val server = MockWebServer()
        val requested = CountDownLatch(1)
        val respond = CountDownLatch(1)
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (!FixtureMediaOrigin.accepts(request, "/missing.mp4")) return MockResponse().setResponseCode(400)
                requested.countDown()
                check(respond.await(8, TimeUnit.SECONDS)) { "404 test response was not released" }
                return MockResponse().setResponseCode(404)
            }
        }
        server.start(InetAddress.getByName("127.0.0.1"), 0)
        try {
            onMain { FixtureMediaOrigin.routePlayer(engine, server) }
            val url = FixtureMediaOrigin.url("/missing.mp4")
            val started = SystemClock.elapsedRealtime()
            val captured = (call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
                "url", url, "allowInsecureHttpPlayback", true, "mediaId", "raw-progress", "loadGeneration", 2.0,
                "autoPlay", false, "renditionKind", "mv", "positionMode", "start-zero",
                "expectedMediaId", "raw-progress", "expectedLoadGeneration", 1.0,
            ), it) } as Number).toDouble()
            assertTrue("actual MV request reached the server", requested.await(5, TimeUnit.SECONDS))
            await("the engine is loading the controlled video") { onMain { engine.getPropertyString("path") == url } }
            assertTrue("old replacement did not report a video failure", playbackErrors.none { it.code == "E_VIDEO_LOAD_FAILED" })
            respond.countDown()
            await("owned video load failure") { playbackErrors.any { it.code == "E_VIDEO_LOAD_FAILED" } }
            val failure = playbackErrors.single { it.code == "E_VIDEO_LOAD_FAILED" }
            assertEquals("raw-progress", failure.mediaId)
            assertEquals(2.0, failure.generation, 0.0)
            assertEquals("mv", failure.kind)
            assertTrue("failure should not wait for the 15-second activation timeout", failure.at - started < 10000)
            call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
                "url", tone.absolutePath, "mediaId", "raw-progress", "loadGeneration", 3.0,
                "autoPlay", false, "renditionKind", "audio", "positionMode", "restore-audio",
                "startPosition", captured, "expectedMediaId", "raw-progress", "expectedLoadGeneration", 2.0,
            ), it) }
            await("audio restored after the failed video") { onMain {
                engine.getPropertyString("path") == tone.absolutePath && engine.getPropertyBoolean("pause") == true &&
                    kotlin.math.abs((engine.getPropertyDouble("time-pos") ?: -1.0) - captured) < .25
            } }
            assertEquals(1, playbackErrors.count { it.code == "E_VIDEO_LOAD_FAILED" })
        } finally {
            respond.countDown()
            server.shutdown()
        }
    }

    @Test
    fun ownedFailedVideoCanReturnTheCapturedAudioWithoutAMvClock() {
        call { requireNotNull(module).pause(it) }
        call { requireNotNull(module).seekTo(37.0, it) }
        await("original stopped audio checkpoint") { onMain {
            kotlin.math.abs((engine.getPropertyDouble("time-pos") ?: -1.0) - 37.0) < .25
        } }
        val missingVideo = File(tone.parentFile, tone.name + ".missing.mp4")
        assertTrue("controlled nonexistent video", !missingVideo.exists())
        val started = SystemClock.elapsedRealtime()
        val captured = call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
            "url", missingVideo.absolutePath, "mediaId", "raw-progress", "loadGeneration", 2.0,
            "autoPlay", false, "renditionKind", "mv", "positionMode", "start-zero",
            "expectedMediaId", "raw-progress", "expectedLoadGeneration", 1.0,
        ), it) } as Number
        await("failed video has no outgoing clock") { onMain {
            engine.getPropertyBoolean("idle-active") == true && engine.getPropertyDouble("time-pos") == null
        } }
        await("immediately failed video reports its owner") { playbackErrors.any { it.code == "E_VIDEO_LOAD_FAILED" } }
        val failure = playbackErrors.single { it.code == "E_VIDEO_LOAD_FAILED" }
        assertEquals("raw-progress", failure.mediaId)
        assertEquals(2.0, failure.generation, 0.0)
        assertTrue("missing video should fail before activation timeout", failure.at - started < 10000)
        val failed = call { requireNotNull(module).getVideoInfo(it) } as com.facebook.react.bridge.ReadableMap
        assertEquals("mv", failed.getString("kind"))
        assertEquals(2.0, failed.getDouble("loadGeneration"), 0.0)
        assertEquals(captured.toDouble(), failed.getDouble("outgoingAudioPosition"), 0.0)
        var rejectionCode: String? = null
        assertThrows(AssertionError::class.java) {
            call(onRejected = { rejectionCode = it }) { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
                "url", tone.absolutePath, "mediaId", "raw-progress", "loadGeneration", 99.0,
                "renditionKind", "audio", "positionMode", "restore-audio", "startPosition", captured.toDouble(),
                "expectedMediaId", "raw-progress", "expectedLoadGeneration", 1.0,
            ), it) }
        }
        assertEquals("E_RENDITION_REJECTED", rejectionCode)
        call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
            "url", tone.absolutePath, "mediaId", "raw-progress", "loadGeneration", 3.0,
            "autoPlay", false, "renditionKind", "audio", "positionMode", "restore-audio",
            "startPosition", captured.toDouble(), "playbackRate", 1.5,
            "expectedMediaId", "raw-progress", "expectedLoadGeneration", 2.0,
        ), it) }
        await("original audio restored paused after owned video failure") { onMain {
            engine.getPropertyString("path") == tone.absolutePath && engine.getPropertyBoolean("pause") == true &&
                kotlin.math.abs((engine.getPropertyDouble("time-pos") ?: -1.0) - captured.toDouble()) < .25
        } }
        val restored = call { requireNotNull(module).getRenditionProgress(it) } as com.facebook.react.bridge.ReadableMap
        assertEquals("audio", restored.getString("renditionKind"))
        assertEquals(3.0, restored.getDouble("loadGeneration"), 0.0)
        assertEquals(captured.toDouble(), restored.getDouble("position"), .25)
        onMain { assertEquals(1.5, requireNotNull(engine.getPropertyDouble("speed")), 0.0) }
    }

    @Test
    fun failedAudioReturnRetriesOnlyItsSavedCheckpointAndReportsActualReadyClock() {
        call { requireNotNull(module).pause(it) }
        call { requireNotNull(module).seekTo(37.0, it) }
        await("original checkpoint") { onMain { kotlin.math.abs((engine.getPropertyDouble("time-pos") ?: -1.0) - 37.0) < .25 } }
        val missing = File(tone.parentFile, tone.name + ".missing.mp4").absolutePath
        val captured = (call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
            "url", missing, "mediaId", "raw-progress", "loadGeneration", 2.0,
            "autoPlay", false, "renditionKind", "mv", "positionMode", "start-zero",
            "expectedMediaId", "raw-progress", "expectedLoadGeneration", 1.0,
        ), it) } as Number).toDouble()
        await("failed owned video") { onMain { engine.getPropertyBoolean("idle-active") == true && engine.getPropertyDouble("time-pos") == null } }
        call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
            "url", missing + ".audio", "mediaId", "raw-progress", "loadGeneration", 3.0,
            "autoPlay", false, "renditionKind", "audio", "positionMode", "restore-audio", "startPosition", captured,
            "expectedMediaId", "raw-progress", "expectedLoadGeneration", 2.0,
        ), it) }
        await("failed owned audio return") { onMain { engine.getPropertyBoolean("idle-active") == true && engine.getPropertyDouble("time-pos") == null } }
        for ((owner, position) in listOf(2.0 to captured, 3.0 to captured + 1.0)) {
            var code: String? = null
            assertThrows(AssertionError::class.java) {
                call(onRejected = { code = it }) { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
                    "url", tone.absolutePath, "mediaId", "raw-progress", "loadGeneration", 99.0,
                    "renditionKind", "audio", "positionMode", "restore-audio", "startPosition", position,
                    "expectedMediaId", "raw-progress", "expectedLoadGeneration", owner,
                ), it) }
            }
            assertEquals("E_RENDITION_REJECTED", code)
        }
        call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
            "url", tone.absolutePath, "mediaId", "raw-progress", "loadGeneration", 4.0,
            "autoPlay", false, "renditionKind", "audio", "positionMode", "restore-audio", "startPosition", captured,
            "expectedMediaId", "raw-progress", "expectedLoadGeneration", 3.0,
        ), it) }
        await("actual playback restart at captured audio position") {
            val progress = call { requireNotNull(module).getRenditionProgress(it) } as? com.facebook.react.bridge.ReadableMap
                ?: return@await false
            if (progress.getDouble("loadGeneration") != 4.0 || !progress.getBoolean("ready")) return@await false
            assertTrue("first ready audio retains its captured position",
                kotlin.math.abs(progress.getDouble("position") - captured) < .25)
            true
        }
        onMain { assertTrue(engine.getPropertyBoolean("pause") == true) }
        // A successfully ready audio file no longer owns a failed-return retry.
        assertThrows(AssertionError::class.java) {
            call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
                "url", tone.absolutePath, "mediaId", "raw-progress", "loadGeneration", 5.0,
                "renditionKind", "audio", "positionMode", "restore-audio", "startPosition", captured,
                "expectedMediaId", "raw-progress", "expectedLoadGeneration", 4.0,
            ), it) }
        }
    }

    @Test
    fun ownedVideoEndCanRestoreAudioWithoutAnOutgoingRawClock() {
        call { requireNotNull(module).pause(it) }
        call { requireNotNull(module).seekTo(37.0, it) }
        await("original audio stop") { onMain { kotlin.math.abs((engine.getPropertyDouble("time-pos") ?: -1.0) - 37.0) < .25 } }
        val captured = call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
            "url", tone.absolutePath, "mediaId", "raw-progress", "loadGeneration", 2.0,
            "autoPlay", true, "renditionKind", "mv", "positionMode", "start-zero",
            "expectedMediaId", "raw-progress", "expectedLoadGeneration", 1.0,
        ), it) } as Number
        assertEquals(37.0, captured.toDouble(), .25)
        awaitPlaying()
        call { requireNotNull(module).seekTo(89.7, it) }
        fun field(name: String) = MpvPlayerModule::class.java.getDeclaredField(name).apply { isAccessible = true }
        await("confirmed unpromoted EOF of this MV generation") { onMain {
            field("completedVideoIdentity").get(module) != null && engine.getPropertyBoolean("idle-active") == true
        } }
        val completed = onMain { field("completedVideoIdentity").get(module) }
        assertThrows(AssertionError::class.java) {
            call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
                "url", tone.absolutePath, "mediaId", "raw-progress", "loadGeneration", 99.0,
                "renditionKind", "audio", "positionMode", "restore-audio", "startPosition", 37.0,
                "expectedMediaId", "raw-progress", "expectedLoadGeneration", 1.0,
            ), it) }
        }
        onMain { assertTrue(field("completedVideoIdentity").get(module) === completed) }
        call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
            "url", tone.absolutePath, "mediaId", "raw-progress", "loadGeneration", 3.0,
            "autoPlay", false, "renditionKind", "audio", "positionMode", "restore-audio",
            "startPosition", captured.toDouble(), "expectedMediaId", "raw-progress", "expectedLoadGeneration", 2.0,
        ), it) }
        await("returned audio at its stored stop") { onMain {
            field("loadingTrackIdentity").get(module) == null && field("currentLoadGeneration").getLong(module) == 3L &&
                engine.getPropertyBoolean("pause") == true && kotlin.math.abs((engine.getPropertyDouble("time-pos") ?: -1.0) - 37.0) < .25
        } }
        onMain {
            assertEquals("audio", field("renditionKind").get(module))
            assertEquals(null, field("completedVideoIdentity").get(module))
        }
    }

    @Test
    fun preparedAudioAfterVideoUsesTheOriginalSlowRate() {
        assertPreparedAudioRateAfterVideo(.75, null, .75)
    }

    @Test
    fun preparedAudioAfterVideoUsesTheLatestAudioRate() {
        assertPreparedAudioRateAfterVideo(.75, 1.5, 1.5)
    }

    private fun assertPreparedAudioRateAfterVideo(initial: Double, updated: Double?, expected: Double) {
        val next = File.createTempFile("prepared-audio-rate-", ".wav", context.cacheDir)
        tone.copyTo(next, overwrite = true)
        try {
            call { requireNotNull(module).setRate(initial, it) }
            call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
                "url", tone.absolutePath, "mediaId", "raw-progress", "loadGeneration", 2.0,
                "autoPlay", true, "renditionKind", "mv", "positionMode", "start-zero",
                "expectedMediaId", "raw-progress", "expectedLoadGeneration", 1.0,
            ), it) }
            awaitPlaying()
            onMain { assertEquals("MV remains at normal speed", 1.0, engine.getPropertyDouble("speed") ?: -1.0, .001) }
            if (updated != null) {
                call { requireNotNull(module).setRate(updated, it) }
                onMain { assertEquals("updating the audio preference does not change MV speed", 1.0,
                    engine.getPropertyDouble("speed") ?: -1.0, .001) }
            }
            call { requireNotNull(module).prepareNext(JavaOnlyMap.of(
                "url", next.absolutePath, "mediaId", "prepared-rate", "loadGeneration", 3.0,
                "prepareToken", 1.0, "queueRevision", 1.0,
                "sourceMediaId", "raw-progress", "sourceLoadGeneration", 2.0,
            ), it) }
            call { requireNotNull(module).seekTo(89.6, it) }
            val kind = MpvPlayerModule::class.java.getDeclaredField("renditionKind").apply { isAccessible = true }
            val generation = MpvPlayerModule::class.java.getDeclaredField("currentLoadGeneration").apply { isAccessible = true }
            await("prepared audio promoted after MV EOF") { onMain {
                engine.getPropertyString("path") == next.absolutePath && kind.get(module) == "audio" &&
                    generation.getLong(module) == 3L
            } }
            onMain { assertEquals("prepared audio restores the saved rate", expected,
                engine.getPropertyDouble("speed") ?: -1.0, .001) }
        } finally {
            next.delete()
        }
    }

    @Test
    fun rejectedRenditionLeavesAnotherGenerationAndItsDeferredWorkUntouched() {
        call { requireNotNull(module).pause(it) }
        fun field(name: String) = MpvPlayerModule::class.java.getDeclaredField(name).apply { isAccessible = true }
        val loading = onMain {
            val identity = MpvPlayerModule::class.java.declaredClasses.single { it.simpleName == "TrackIdentity" }
                .getDeclaredConstructor(String::class.java, String::class.java, Long::class.javaPrimitiveType,
                    Long::class.javaPrimitiveType, Long::class.javaPrimitiveType).apply { isAccessible = true }
                .newInstance(tone.absolutePath + "/pending", "raw-progress", 42L, 0L, 1L)
            // Deterministically hold the real loadfile-replace window: the current file
            // is still the original audio, while the next generation owns deferred work.
            field("loadingTrackIdentity").set(module, identity)
            field("currentLoadGeneration").setLong(module, 42L)
            field("loadingGeneration").setLong(module, 42L)
            field("renditionKind").set(module, "mv")
            (field("pendingSeek").get(module) as PendingSeek).defer(42L, 12.0)
            (field("pendingUnpause").get(module) as PendingUnpause).arm(42L)
            identity
        }
        val rejected = assertThrows(AssertionError::class.java) {
            call { requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
                "url", tone.absolutePath, "mediaId", "raw-progress", "loadGeneration", 99.0,
                "renditionKind", "mv", "positionMode", "start-zero",
                "expectedMediaId", "raw-progress", "expectedLoadGeneration", 1.0,
            ), it) }
        }
        assertTrue(rejected.message.orEmpty().contains("stale rendition replacement"))
        onMain {
            assertTrue("keep the exact pending identity", field("loadingTrackIdentity").get(module) === loading)
            assertEquals(42L, field("currentLoadGeneration").getLong(module))
            assertEquals(42L, field("loadingGeneration").getLong(module))
            assertEquals("mv", field("renditionKind").get(module))
            assertEquals(12.0, requireNotNull((field("pendingSeek").get(module) as PendingSeek).peek(42L)), 0.0)
            assertTrue((field("pendingUnpause").get(module) as PendingUnpause).isArmedFor(42L))
            assertEquals(tone.absolutePath, engine.getPropertyString("path"))
            assertTrue(engine.getPropertyBoolean("pause") == true)
        }
    }

    @Test
    fun queuedSourceReplacementPreservesTheStoppedPositionAndPause() {
        val fallback = requireNotNull(engine.getPropertyDouble("time-pos"))
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val finished = CountDownLatch(1)
        var lastOld: Double? = null
        var readFailure: Throwable? = null
        Handler(Looper.getMainLooper()).post {
            entered.countDown()
            try { release.await(10, TimeUnit.SECONDS) } finally { finished.countDown() }
        }
        val releaser = Thread {
            try {
                check(entered.await(5, TimeUnit.SECONDS))
                Thread.sleep(600)
                lastOld = engine.getPropertyDouble("time-pos")
            } catch (failure: Throwable) {
                readFailure = failure
            } finally {
                release.countDown()
            }
        }
        try {
            assertTrue("main looper is held before queuing replacement", entered.await(5, TimeUnit.SECONDS))
            releaser.start()
            val restored = call {
                requireNotNull(module).loadAndPlay(JavaOnlyMap.of(
                    "url", tone.absolutePath, "mediaId", "raw-progress", "loadGeneration", 2.0,
                    "title", "Raw engine progress fixture", "artist", "E2E", "duration", 90.0,
                    "autoPlay", false, "preservePositionFallback", fallback,
                ), it)
            } as? Number ?: throw AssertionError("native restore target missing")
            releaser.join(5000)
            readFailure?.let { throw AssertionError("old engine reading failed", it) }
            val stopped = restored.toDouble()
            assertTrue("old engine advanced while replacement queued", requireNotNull(lastOld) >= fallback + 0.25)
            assertTrue("restore target includes queued progress", stopped >= requireNotNull(lastOld) - 0.001)
            await("replacement seek completed while paused") {
                onMain {
                    val activeField = MpvPlayerModule::class.java.getDeclaredField("activeTrackIdentity").apply { isAccessible = true }
                    val active = activeField.get(requireNotNull(module))
                    val generation = active?.javaClass?.getDeclaredField("loadGeneration")?.apply { isAccessible = true }?.get(active) as? Number
                    generation?.toLong() == 2L &&
                        engine.getPropertyBoolean("pause") == true &&
                        engine.getPropertyBoolean("seeking") == false &&
                        engine.getPropertyDouble("time-pos")?.let { kotlin.math.abs(it - stopped) <= 0.25 } == true
                }
            }
            Thread.sleep(1100)
            assertEquals(true, engine.getPropertyBoolean("pause"))
            assertEquals(stopped, requireNotNull(engine.getPropertyDouble("time-pos")), 0.25)
            call { requireNotNull(module).resume(it) }
            awaitPlaying()
        } finally {
            release.countDown()
            releaser.join(5000)
            assertTrue("main released before cleanup", finished.await(5, TimeUnit.SECONDS))
        }
    }

    @Test
    fun transitionReadsDoNotWaitForMainLooper() {
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val finished = CountDownLatch(1)
        Handler(Looper.getMainLooper()).post {
            entered.countDown()
            try { release.await(10, TimeUnit.SECONDS) } finally { finished.countDown() }
        }
        try {
            assertTrue("main looper is held", entered.await(5, TimeUnit.SECONDS))
            assertTrue("instrumentation reads from a worker", Looper.myLooper() != Looper.getMainLooper())
            val started = SystemClock.elapsedRealtime()
            val sample = SourceTransitionReader.read(
                clock = SystemClock::elapsedRealtime,
                path = { engine.getPropertyString("path") },
                position = { engine.getPropertyDouble("time-pos") },
                idle = { engine.getPropertyBoolean("idle-active") },
                buffering = { engine.getPropertyBoolean("paused-for-cache") },
            )
            assertEquals("main still held when real JNI reads return", 1L, finished.count)
            assertEquals(tone.absolutePath, sample.path)
            assertTrue("real nonzero engine reading", requireNotNull(sample.rawSeconds) >= 1.0)
            assertEquals(false, sample.idle)
            assertEquals(false, sample.buffering)
            android.util.Log.i("E2ETransitionThread", "worker JNI reads completed in ${SystemClock.elapsedRealtime() - started}ms while main held")
        } finally {
            release.countDown()
            assertTrue("main looper released before cleanup", finished.await(5, TimeUnit.SECONDS))
        }
    }

    @Test
    fun liveUpdateProgressTracksTheRealEngine() {
        EngineProgressProbe.assertPlaying(observe("playing"), tone.absolutePath)
    }

    @Test
    fun pauseAndResumeAgreeWithTheRealEngine() {
        call { requireNotNull(module).pause(it) }
        await("engine and session paused") {
            onMain { engine.getPropertyBoolean("pause") == true && controller.playbackState?.state == 2 }
        }
        // Allow the last queued native progress callback to settle before checking a fixed position.
        Thread.sleep(500)
        EngineProgressProbe.assertPaused(observe("paused"), tone.absolutePath)
        call { requireNotNull(module).resume(it) }
        awaitPlaying()
        EngineProgressProbe.assertPlaying(observe("resumed"), tone.absolutePath)
    }

    @Test
    fun aProjectedClockCannotHideAStoppedEngine() {
        call { requireNotNull(module).pause(it) }
        await("engine and session paused") {
            onMain { engine.getPropertyBoolean("pause") == true && controller.playbackState?.state == 2 }
        }
        Thread.sleep(500)
        // Inject a stale service projection, not a real CPU suspension. The real engine stays paused.
        // Detach only the module's observer so later pause/progress callbacks cannot repair that fault.
        onMain {
            engine.removeObserver(requireNotNull(module))
            val raw = requireNotNull(engine.getPropertyDouble("time-pos"))
            service.onProgressChanged(raw, 90.0, raw)
            service.onPlaybackStateChanged("playing")
        }
        val samples = observe("negative-stale-projection")
        assertTrue("control must show the Live Update ticker projecting progress", samples.last().sessionMs - samples.first().sessionMs >= 2500)
        val rejection = assertThrows(AssertionError::class.java) {
            EngineProgressProbe.assertPlaying(samples, tone.absolutePath)
        }
        assertTrue("must reject real stalled progress: ${rejection.message}", rejection.message!!.startsWith("RAW_STALLED:"))
        // Prove cleanup and playback still work after the injected fault; reattach the real observer.
        onMain { engine.addObserver(requireNotNull(module)) }
        call { requireNotNull(module).resume(it) }
        awaitPlaying()
        EngineProgressProbe.assertPlaying(observe("recovered-after-control"), tone.absolutePath)
    }

    private fun observe(phase: String): List<EngineProgressSample> = (0..4).map { index ->
        if (index > 0) Thread.sleep(1100)
        val sample = onMain {
            val state = requireNotNull(controller.playbackState)
            val notification = requireNotNull(notifications.activeNotifications.firstOrNull { it.id == 3001 }?.notification)
            assertEquals("Live Update is actually active", "android.app.Notification\$ProgressStyle", notification.extras.getString(Notification.EXTRA_TEMPLATE))
            EngineProgressSample(
                SystemClock.elapsedRealtime(), engine.getPropertyDouble("time-pos"),
                engine.getPropertyBoolean("pause"), engine.getPropertyBoolean("idle-active"),
                engine.getPropertyBoolean("paused-for-cache"), engine.getPropertyString("path"),
                state.position, state.state,
            )
        }
        val row = JSONObject().apply {
            put("phase", phase)
            put("elapsedMs", sample.elapsedMs)
            put("rawSeconds", sample.rawSeconds ?: JSONObject.NULL)
            put("paused", sample.paused ?: JSONObject.NULL)
            put("idle", sample.idle ?: JSONObject.NULL)
            put("buffering", sample.buffering ?: JSONObject.NULL)
            put("sessionMs", sample.sessionMs)
            put("sessionState", sample.sessionState)
            // The temporary file is local and has no user/plugin data.
            put("sameTrack", sample.path == tone.absolutePath)
        }
        File(context.filesDir, "engine-progress-samples.jsonl").appendText("$row\n")
        sample
    }

    private fun awaitPlaying() {
        await("real engine loaded and playing") {
            onMain {
                engine.getPropertyString("path") == tone.absolutePath &&
                    (engine.getPropertyDouble("time-pos") ?: 0.0) >= 1.0 &&
                    engine.getPropertyBoolean("pause") == false &&
                    engine.getPropertyBoolean("paused-for-cache") == false &&
                    controller.playbackState?.state == 3
            }
        }
        Thread.sleep(1100) // First file events and scheduled load retries have settled.
    }

    private fun await(what: String, condition: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 15000
        while (!condition()) {
            if (SystemClock.elapsedRealtime() >= deadline) throw AssertionError("$what timed out")
            Thread.sleep(50)
        }
    }

    private fun <T> onMain(action: () -> T): T {
        var result: Result<T>? = null
        instrumentation.runOnMainSync { result = runCatching(action) }
        return requireNotNull(result).getOrThrow()
    }

    private fun call(onRejected: ((String?) -> Unit)? = null, action: (Promise) -> Unit): Any? {
        val completed = CountDownLatch(1)
        var failure: String? = null
        var result: Any? = null
        val promise = Proxy.newProxyInstance(Promise::class.java.classLoader, arrayOf(Promise::class.java)) { _, method, args ->
            when (method.name) {
                "resolve" -> { result = args?.firstOrNull(); completed.countDown() }
                "reject" -> { failure = args?.joinToString(); onRejected?.invoke(args?.firstOrNull() as? String); completed.countDown() }
                else -> throw AssertionError("Unexpected Promise call: ${method.name}")
            }
            null
        } as Promise
        action(promise)
        assertTrue("native operation completed", completed.await(15, TimeUnit.SECONDS))
        if (failure != null) throw AssertionError("native operation failed: $failure")
        return result
    }

    private fun writeTone(file: File) {
        val rate = 22050
        val bytes = rate * 90 * 2
        DataOutputStream(file.outputStream().buffered()).use { output ->
            fun intLE(value: Int) = output.writeInt(Integer.reverseBytes(value))
            fun shortLE(value: Int) = output.writeShort(java.lang.Short.reverseBytes(value.toShort()).toInt())
            output.writeBytes("RIFF"); intLE(36 + bytes); output.writeBytes("WAVEfmt ")
            intLE(16); shortLE(1); shortLE(1); intLE(rate); intLE(rate * 2); shortLE(2); shortLE(16)
            output.writeBytes("data"); intLE(bytes)
            repeat(rate * 90) { n -> shortLE((sin(2 * PI * 440 * n / rate) * 500).toInt()) }
        }
    }
}
