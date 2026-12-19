package dev.saathi.core

import android.annotation.SuppressLint
import android.content.Context
import android.media.*
import android.speech.tts.TextToSpeech
import android.util.Base64
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs

class Speech(private val context: Context) {
    private var engine: TextToSpeech? = null
    private var player: AudioTrack? = null
    private var generation = 0
    private val recording = AtomicBoolean()
    @Volatile private var finish = false
    @Volatile private var discard = false

    fun end() {
        finish = true
    }

    fun cancelRecording() {
        discard = true
        end()
    }

    @Synchronized
    fun stop() {
        cancelRecording()
        generation++
        engine?.stop()
        player?.release()
        player = null
    }

    @Synchronized
    fun close() {
        stop()
        engine?.shutdown()
        engine = null
    }

    @Synchronized
    fun speak(text: String, lang: String, rate: Float) {
        stop()
        val id = generation
        fun play() {
            val tts = engine ?: return
            if (id != generation) return
            val locale = Locale.forLanguageTag(lang)
            val voice =
                tts.voices?.firstOrNull {
                    !it.isNetworkConnectionRequired && it.locale.language == locale.language
                } ?: return
            tts.voice = voice
            tts.setSpeechRate(rate)
            tts.speak(text.take(3000), TextToSpeech.QUEUE_FLUSH, null, "response")
        }
        if (engine == null)
            engine =
                TextToSpeech(context) { status ->
                    synchronized(this) { if (status == TextToSpeech.SUCCESS) play() else close() }
                }
        else play()
    }

    @Synchronized
    fun play(encoded: String) {
        stop()
        val bytes = Base64.decode(encoded, Base64.DEFAULT)
        val wav = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        require(
            wav.getInt(0) == 0x46464952 &&
                wav.getShort(20).toInt() == 1 &&
                wav.getShort(22).toInt() == 1 &&
                wav.getShort(34).toInt() == 16
        )
        var pos = 12
        while (wav.getInt(pos) != 0x61746164) {
            val n = wav.getInt(pos + 4)
            require(n in 0..bytes.size)
            pos += 8 + n + (n % 2)
        }
        pos += 8
        val size = bytes.size - pos
        val track =
            AudioTrack.Builder()
                .setTransferMode(AudioTrack.MODE_STATIC)
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setSampleRate(wav.getInt(24))
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .build()
                )
                .setBufferSizeInBytes(size)
                .build()
        player = track
        check(track.write(bytes, pos, size) == size)
        track.play()
    }

    @Synchronized
    fun prepareRecording() {
        check(recording.compareAndSet(false, true))
        finish = false
        discard = false
    }

    @SuppressLint("MissingPermission")
    fun record(): String {
        var mic: AudioRecord? = null
        try {
            check(recording.get() && !discard)
            val source =
                AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    16000,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    maxOf(8192, AudioRecord.getMinBufferSize(16000, 16, 2)),
                )
            mic = source
            check(!discard)
            source.startRecording()
            check(source.recordingState == AudioRecord.RECORDSTATE_RECORDING)
            val samples = ShortArray(16000 * 30)
            var count = 0
            var last = 0
            while (!finish && count < samples.size) {
                val n = source.read(samples, count, minOf(800, samples.size - count))
                check(n > 0)
                if ((count until count + n).count { abs(samples[it].toInt()) > 550 } > 12)
                    last = count + n
                count += n
                if (count - last > (if (last == 0) 80000 else 24000)) break
            }
            check(!discard && last > 0)
            count = minOf(count, last + 4000)
            val buf = ByteBuffer.allocate(44 + count * 2).order(ByteOrder.LITTLE_ENDIAN)
            buf.put("RIFF".toByteArray())
                .putInt(count * 2 + 36)
                .put("WAVEfmt ".toByteArray())
                .putInt(16)
                .putShort(1)
                .putShort(1)
                .putInt(16000)
                .putInt(32000)
                .putShort(2)
                .putShort(16)
                .put("data".toByteArray())
                .putInt(count * 2)
            buf.asShortBuffer().put(samples, 0, count)
            return Base64.encodeToString(buf.array(), Base64.NO_WRAP)
        } finally {
            mic?.release()
            recording.set(false)
        }
    }
}
