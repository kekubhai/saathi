package dev.saathi.core

import org.junit.Assert.*
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin

class TurnsTest {
    private fun tone(level: Int) =
        ShortArray(Turns.CHUNK) { (level * sin(2 * PI * 220 * it / Recorder.RATE)).toInt().toShort() }

    private fun Turns.play(level: Int, chunks: Int, playback: Boolean = false) =
        (1..chunks).mapNotNull { feed(tone(level), playback) }

    @Test
    fun oneSentenceIsOneTurnWithItsFirstSound() {
        val t = Turns()
        assertTrue(t.play(40, 50).isEmpty())
        assertEquals(listOf(Turns.Started), t.play(4000, 25))
        // A short pause inside a sentence does not end it.
        assertTrue(t.play(40, 15).isEmpty())
        assertTrue(t.play(4000, 25).isEmpty())
        val end = t.play(40, 40).single() as Turns.Finished
        assertFalse(end.turn.overlap)
        val seconds = end.turn.samples.size / Recorder.RATE.toDouble()
        assertTrue("$seconds", seconds in 3.5..4.5)
    }

    @Test
    fun clicksSilenceAndSteadyNoiseAreNotSpeech() {
        val t = Turns()
        assertTrue(t.play(0, 200).isEmpty())
        assertTrue(t.play(9000, 2).isEmpty())
        assertTrue(t.play(40, 60).none { it is Turns.Finished })
        val fan = Turns()
        // A fan ramps up slowly and becomes the background.
        for (level in 100..600 step 5) assertTrue(fan.play(level, 12).isEmpty())
        assertEquals(1, fan.play(6000, 25).count { it == Turns.Started })
    }

    @Test
    fun saathisOwnVoiceNeedsAClearInterruptionAndIsMarked() {
        val t = Turns()
        t.play(40, 50)
        assertTrue(t.play(1000, 50, playback = true).isEmpty())
        assertEquals(listOf(Turns.Started), t.play(9000, 20, playback = true))
        assertTrue((t.play(40, 40).single() as Turns.Finished).turn.overlap)
    }

    @Test
    fun aVeryLongTurnStaysInsideTheServerLimit() {
        val t = Turns()
        t.play(40, 50)
        val end = t.play(5000, 25 * 40).filterIsInstance<Turns.Finished>().first()
        assertTrue(end.turn.samples.size <= Recorder.RATE * 29)
        assertTrue(Recorder.wav(end.turn.samples, end.turn.samples.size).size <= 960044)
    }

    @Test
    fun resetDropsAHalfSpokenTurn() {
        val t = Turns()
        t.play(40, 50)
        t.play(4000, 20)
        t.reset()
        assertTrue(t.play(40, 60).isEmpty())
    }
}
