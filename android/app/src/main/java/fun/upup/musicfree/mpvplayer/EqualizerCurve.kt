package `fun`.upup.musicfree.mpvplayer

import kotlin.math.ln
import kotlin.math.roundToInt

/** Our controls are reference points, not assumptions about the OEM effect's bands. */
internal object EqualizerCurve {
    val hz = listOf(60, 230, 910, 3600, 14000)
    fun valid(gains: List<Int>) = gains.size == hz.size && gains.all { it in -6..6 }

    fun millibels(gains: List<Int>, centerMilliHz: Int, min: Short, max: Short): Short {
        require(valid(gains) && centerMilliHz > 0 && min <= 0 && max >= 0)
        val frequency = (centerMilliHz / 1000.0).coerceIn(hz.first().toDouble(), hz.last().toDouble())
        val hi = hz.indexOfFirst { it >= frequency }
        val lo = (hi - 1).coerceAtLeast(0)
        val ratio = if (hi == lo) 0.0 else ln(frequency / hz[lo]) / ln(hz[hi].toDouble() / hz[lo])
        val target = gains[lo] + ratio * (gains[hi] - gains[lo])
        // Subtract positive peak before quantizing. Never boost the output or touch mpv master volume.
        val headroom = gains.maxOrNull()!!.coerceAtLeast(0)
        return ((target - headroom) * 100).roundToInt().coerceIn(min.toInt(), 0).toShort()
    }
}
