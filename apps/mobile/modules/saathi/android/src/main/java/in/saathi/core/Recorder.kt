package dev.saathi.core

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Handler
import android.os.Looper
import android.util.Base64
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs

/**
 * One spoken turn as a 16 kHz mono WAV in memory, for the opt-in Sarvam service.
 * Nothing is written to disk. Cancelling discards the audio.
 */
class Recorder(private val emit: (Map<String, Any>) -> Unit) {
    private class Turn {
        @Volatile var finish = false
        @Volatile var discard = false
    }

    private val main = Handler(Looper.getMainLooper())
    @Volatile private var active: Turn? = null

    fun end() { active?.finish = true }

    fun cancel() { active?.discard = true }

    fun start(done: (String, String?) -> Unit) {
        cancel()
        val turn = Turn()
        active = turn
        Thread {
            var code = "MIC"
            var audio: String? = null
            try {
                audio = record(turn)
                code = "SILENT"
            } catch (_: Exception) {}
            if (turn.discard) {
                code = "STOPPED"
                audio = null
            }
            main.post {
                // A stop can arrive after the last sample was read.
                if (turn.discard) done("STOPPED", null) else done(code, audio)
                if (active === turn) {
                    active = null
                    emit(mapOf("level" to 0.0))
                }
            }
        }.start()
    }

    @SuppressLint("MissingPermission")
    private fun record(turn: Turn): String? {
        val source = AudioRecord(
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            RATE,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
            maxOf(8192, AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)),
        )
        try {
            source.startRecording()
            check(source.recordingState == AudioRecord.RECORDSTATE_RECORDING)
            val samples = ShortArray(RATE * 30)
            var count = 0
            var last = 0
            while (!turn.finish && !turn.discard && count < samples.size) {
                val n = source.read(samples, count, minOf(800, samples.size - count))
                check(n > 0)
                if (loud(samples, count, n)) last = count + n
                count += n
                emit(mapOf("level" to level(samples, count - n, n)))
                // Five seconds to start speaking, then 1.5 seconds of silence ends the turn.
                if (count - last > (if (last == 0) RATE * 5 else RATE * 3 / 2)) break
            }
            if (turn.discard || last == 0) return null
            return Base64.encodeToString(wav(samples, minOf(count, last + RATE / 4)), Base64.NO_WRAP)
        } finally {
            source.release()
        }
    }

    companion object {
        const val RATE = 16000

        fun loud(samples: ShortArray, from: Int, n: Int) =
            (from until from + n).count { abs(samples[it].toInt()) > 550 } > 12

        fun level(samples: ShortArray, from: Int, n: Int) =
            ((from until from + n).maxOf { abs(samples[it].toInt()) } / 12000.0).coerceIn(0.0, 1.0)

        /** The exact 44-byte header the API accepts, followed by the samples. */
        fun wav(samples: ShortArray, count: Int): ByteArray {
            val out = ByteBuffer.allocate(44 + count * 2).order(ByteOrder.LITTLE_ENDIAN)
            out.put("RIFF".toByteArray()).putInt(count * 2 + 36)
                .put("WAVEfmt ".toByteArray()).putInt(16)
                .putShort(1).putShort(1)
                .putInt(RATE).putInt(RATE * 2)
                .putShort(2).putShort(16)
                .put("data".toByteArray()).putInt(count * 2)
            out.asShortBuffer().put(samples, 0, count)
            return out.array()
        }
    }
}
