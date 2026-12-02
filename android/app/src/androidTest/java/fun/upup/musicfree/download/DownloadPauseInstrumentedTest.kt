package `fun`.upup.musicfree.download

import android.content.Context
import android.content.ContextWrapper
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.nio.file.Files
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DownloadPauseInstrumentedTest {
    @Test
    fun pauseAtDownloadingPublicationOwnsTheWorkerBeforeItOpensTheFile() {
        val target = InstrumentationRegistry.getInstrumentation().targetContext
        val dir = Files.createTempDirectory(target.cacheDir.toPath(), "download-pause-").toFile()
        val context = object : ContextWrapper(target) {
            override fun getApplicationContext(): Context = this
            override fun getDatabasePath(name: String): File = File(dir, name)
        }
        val file = File(dir, "song")
        val accepted = AtomicBoolean(false)
        val finished = CountDownLatch(1)
        lateinit var manager: DownloadManager
        val id = dir.name
        try {
            manager = DownloadManager(context, object : DownloadManager.Listener {
                override fun onTaskStatusChanged(task: DownloadTask) {
                    if (task.taskId != id) return
                    when (task.status) {
                        DownloadTaskStatus.DOWNLOADING -> accepted.set(manager.pauseTask(id))
                        DownloadTaskStatus.PAUSED, DownloadTaskStatus.ERROR, DownloadTaskStatus.COMPLETED -> finished.countDown()
                        else -> Unit
                    }
                }
                override fun onProgressBatch(items: List<ProgressSnapshot>) = Unit
                override fun onQueueDrained() = Unit
            })
            try {
                assertTrue(manager.addTask(DownloadTask(id, "https://example.invalid/song", file.path)))
                assertTrue(finished.await(10, TimeUnit.SECONDS))
                assertTrue(accepted.get())
                assertEquals(DownloadTaskStatus.PAUSED, manager.getTask(id)?.status)
                assertFalse(file.exists())
            } finally {
                manager.removeTask(id)
                manager.shutdown()
            }
        } finally {
            dir.deleteRecursively()
        }
    }
}
