package `fun`.upup.musicfree.mpvplayer

import org.junit.Assert.*
import org.junit.Test
import kotlin.math.sqrt

class EqualizerCurveTest {
    private val gains = listOf(5, 2, 0, -1, -3)
    private fun at(hz: Double, min: Short = -1500) =
        EqualizerCurve.millibels(gains, (hz * 1000).toInt(), min, 1500).toInt()

    @Test fun mapsReferencePointsAndClampsOutsideReferenceFrequencies() {
        assertEquals(listOf(0, -300, -500, -600, -800), EqualizerCurve.hz.map { at(it.toDouble()) })
        assertEquals(0, at(20.0)); assertEquals(-800, at(20000.0))
    }
    @Test fun adaptsToOemBandCentersAndAvailableCutRange() {
        assertEquals(-150, at(sqrt(60.0 * 230)))
        assertEquals(-400, at(14000.0, -400))
        for (hz in 20..24000 step 21) assertTrue(at(hz.toDouble()) in -800..0)
    }
    @Test fun flatAndCutOnlyProfilesDoNotGetAdditionalAttenuation() {
        assertEquals(0, EqualizerCurve.millibels(List(5) {0}, 910000, -1500, 1500).toInt())
        assertEquals(-200, EqualizerCurve.millibels(List(5) {-2}, 910000, -1500, 1500).toInt())
        assertFalse(EqualizerCurve.valid(listOf(1))); assertFalse(EqualizerCurve.valid(List(5) {7}))
    }
}
