package `fun`.upup.musicfree.mpvplayer

import android.content.Context
import android.media.AudioManager
import android.media.audiofx.AudioEffect
import android.media.audiofx.Equalizer

/** Confined to the mpv main handler. Session zero is the system output mix: never use it. */
internal class SessionEqualizer {
    private var sessionId = 0
    private var effect: Equalizer? = null

    fun bind(context: Context, setSession: (String) -> Int) {
        close()
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        val id = runCatching { audio.generateAudioSessionId() }.getOrDefault(0)
        if (id > 0 && setSession(id.toString()) >= 0) sessionId = id
    }

    fun status(currentAo: String?): String = when {
        sessionId <= 0 || (!currentAo.isNullOrBlank() && currentAo != "audiotrack") -> "unavailable"
        effect == null -> "off"
        runCatching { effect!!.hasControl() && effect!!.enabled }.getOrDefault(false) ->
            if (currentAo.isNullOrBlank()) "configured" else "on"
        else -> "unavailable"
    }

    fun apply(gains: List<Int>?, currentAo: String?) {
        if (gains == null) {
            releaseEffect()
            return
        }
        require(EqualizerCurve.valid(gains))
        check(sessionId > 0 && (currentAo.isNullOrBlank() || currentAo == "audiotrack")) {
            "This audio output has no app-owned AudioTrack session"
        }
        val eq = effect ?: Equalizer(0, sessionId).also { effect = it }
        try {
            check(eq.hasControl()) { "Another effect controller owns this session" }
            val range = eq.bandLevelRange
            val count = eq.numberOfBands.toInt()
            check(count in 1..256 && range.size == 2 && range[0] < 0 && range[1] >= 0)
            val levels = (0 until count).map {
                EqualizerCurve.millibels(gains, eq.getCenterFreq(it.toShort()), range[0], range[1])
            }
            levels.forEachIndexed { i, gain -> eq.setBandLevel(i.toShort(), gain) }
            check(eq.setEnabled(true) == AudioEffect.SUCCESS && eq.enabled) { "Cannot enable equalizer" }
        } catch (error: RuntimeException) {
            releaseEffect()
            throw error
        }
    }

    private fun releaseEffect() {
        val old = effect
        effect = null
        if (old != null) {
            runCatching { if (old.hasControl()) old.setEnabled(false) }
            runCatching { old.release() }
        }
    }
    fun close() {
        releaseEffect()
        sessionId = 0
    }
}
