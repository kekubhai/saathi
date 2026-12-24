package dev.saathi.core

import kotlin.math.sqrt

/**
 * Splits a live microphone into spoken turns on the phone, so silence is never uploaded.
 * Feed it 40 ms chunks of 16 kHz audio.
 */
internal class Turns {
    class Turn(val samples: ShortArray, val overlap: Boolean)

    sealed interface Event
    /** Someone began to speak. */
    data object Started : Event
    /** Someone finished speaking. */
    class Finished(val turn: Turn) : Event

    companion object {
        const val CHUNK = Recorder.RATE / 25
        private const val BEFORE = 10 // 400 ms kept from before speech was noticed
        private const val PAUSE = 28 // 1.1 s of quiet ends a turn, unhurried on purpose
        private const val LONGEST = 25 * 28 // 28 s, inside the server's 30 s limit
        private const val SHORTEST = 6 // 240 ms of voice, so a click or cough is dropped
    }

    private val kept = ArrayDeque<ShortArray>()
    private val recent = ArrayDeque<Boolean>()
    private var noise = 120.0
    private var speaking = false
    private var overlap = false
    private var voiced = 0
    private var quiet = 0

    fun reset() {
        kept.clear()
        recent.clear()
        speaking = false
        overlap = false
        voiced = 0
        quiet = 0
    }

    /** playback is true while Saathi itself is talking, when only a clear interruption counts. */
    fun feed(chunk: ShortArray, playback: Boolean): Event? {
        val level = sqrt(chunk.sumOf { it.toDouble() * it } / chunk.size)
        val floor = maxOf(320.0, noise * 3)
        val loud = level > if (playback && !speaking) floor * 2.5 else floor
        // Learn the room only between turns. Rise slowly, fall quickly.
        if (!speaking && !playback) noise += (level - noise) * (if (level > noise) 0.02 else 0.2)
        kept.addLast(chunk.copyOf())
        if (!speaking) {
            while (kept.size > BEFORE) kept.removeFirst()
            recent.addLast(loud)
            while (recent.size > 10) recent.removeFirst()
            val needed = if (playback) 8 else 4
            if (recent.takeLast(needed + 2).count { it } < needed) return null
            speaking = true
            overlap = playback
            voiced = needed
            quiet = 0
            recent.clear()
            return Started
        }
        if (loud) {
            voiced++
            quiet = 0
        } else quiet++
        if (quiet < PAUSE && kept.size < LONGEST) return null
        val turn = Turn(ShortArray(kept.sumOf { it.size }).also { all ->
            var at = 0
            for (part in kept) {
                part.copyInto(all, at)
                at += part.size
            }
        }, overlap)
        val enough = voiced >= SHORTEST
        // Steady noise for a whole turn is the room, not a voice. Learn it.
        if (quiet < PAUSE) noise = maxOf(noise, level / 2)
        reset()
        return if (enough) Finished(turn) else null
    }
}
