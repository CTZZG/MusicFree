package `fun`.upup.musicfree.storageuri

import android.database.sqlite.SQLiteDatabase
import android.provider.MediaStore
import org.junit.Assert.assertEquals
import org.junit.Test

class AudioLibrarySelectionTest {
    @Test fun scanAlsoFindsM4bAudiobooksWithoutImportingOtherNonMusic() {
        val name = MediaStore.Audio.Media.DISPLAY_NAME
        val music = MediaStore.Audio.Media.IS_MUSIC
        SQLiteDatabase.create(null).use { db ->
            db.execSQL("CREATE TABLE audio ($name TEXT, $music INTEGER)")
            db.execSQL("INSERT INTO audio VALUES ('song.mp3',1),('book.M4B',0),('ring.m4a',0),('book.m4b.bak',0)")
            db.query("audio", arrayOf(name), StorageUriModule.AUDIO_LIBRARY_SELECTION, null, null, null, name).use { rows ->
                val names = mutableListOf<String>()
                while (rows.moveToNext()) names.add(rows.getString(0))
                assertEquals(listOf("book.M4B", "song.mp3"), names)
            }
        }
    }
}
