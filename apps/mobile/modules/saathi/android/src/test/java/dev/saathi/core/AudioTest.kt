package dev.saathi.core

import org.junit.Assert.*
import org.junit.Test

class AudioTest {
    @Test
    fun recordingIsAPlayableWavWithTheHeaderTheServerExpects() {
        val samples = ShortArray(100) { (it * 7).toShort() }
        val wav = Recorder.wav(samples, 80)
        assertEquals(44 + 160, wav.size)
        assertEquals("RIFF", String(wav, 0, 4))
        assertEquals("WAVEfmt ", String(wav, 8, 8))
        assertEquals("data", String(wav, 36, 4))
        val clip = Clip(wav)
        assertEquals(16000, clip.rate)
        assertEquals(44, clip.start)
        assertEquals(80, clip.frames)
    }

    @Test
    fun clipSkipsExtraChunksAndToleratesStreamedLengths() {
        val wav = Recorder.wav(ShortArray(50), 50)
        val extra = "LIST".toByteArray() + byteArrayOf(3, 0, 0, 0) + ByteArray(4)
        assertEquals(50, Clip(wav.copyOf(36) + extra + wav.copyOfRange(36, wav.size)).frames)
        for (i in 40..43) wav[i] = -1
        assertEquals(50, Clip(wav).frames)
    }

    @Test
    fun clipRejectsOtherData() {
        val stereo = Recorder.wav(ShortArray(50), 50).also { it[22] = 2 }
        val noData = Recorder.wav(ShortArray(50), 50).also { it[36] = 0 }
        for (bad in listOf(ByteArray(0), ByteArray(60), stereo, noData))
            assertThrows(IllegalArgumentException::class.java) { Clip(bad) }
    }

    @Test
    fun quietRoomIsNotSpeech() {
        assertFalse(Recorder.loud(ShortArray(800) { 200 }, 0, 800))
        assertTrue(Recorder.loud(ShortArray(800) { 2000 }, 0, 800))
        assertEquals(1.0, Recorder.level(ShortArray(8) { -32768 }, 0, 8), 0.0)
    }
}
