package dev.saathi.core

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.os.Handler
import android.os.Looper
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/**
 * Owns the microphone for one visible live session. Speech is found on the phone and only
 * spoken turns are sent to the user's server. Audio is never stored or sent again later.
 */
internal class LiveVoice(
    private val endpoint: String,
    private val token: String,
    private val language: String,
    private val deliver: (action: String, text: String, language: String, overlap: Boolean) -> Unit,
) {
    companion object {
        private val client = OkHttpClient.Builder()
            .followRedirects(false).followSslRedirects(false)
            .callTimeout(30, TimeUnit.SECONDS).build()
        // Android sends pure silence when it will not share the microphone.
        private const val BLOCKED_AFTER = 25 * 2
    }

    private val main = Handler(Looper.getMainLooper())
    private val uploads = Executors.newSingleThreadExecutor()
    @Volatile private var closed = false
    @Volatile private var paused = false
    private var failures = 0

    fun start() {
        thread(isDaemon = true, name = "SaathiVoice") { record() }
    }

    /** Keep the session but ignore the microphone, for example during another app's sound. */
    fun pause(on: Boolean) { paused = on }

    fun stop() {
        closed = true
        uploads.shutdownNow()
    }

    private fun send(action: String, text: String = "", language: String = "", overlap: Boolean = false) {
        main.post { if (!closed) deliver(action, text, language, overlap) }
    }

    @SuppressLint("MissingPermission")
    private fun record() {
        var recorder: AudioRecord? = null
        var echo: AcousticEchoCanceler? = null
        try {
            val channel = AudioFormat.CHANNEL_IN_MONO
            val encoding = AudioFormat.ENCODING_PCM_16BIT
            val size = AudioRecord.getMinBufferSize(Recorder.RATE, channel, encoding)
            check(size > 0)
            val mic = AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                Recorder.RATE, channel, encoding, maxOf(size, Recorder.RATE))
            recorder = mic
            check(mic.state == AudioRecord.STATE_INITIALIZED)
            echo = runCatching {
                if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(mic.audioSessionId) else null
            }.getOrNull()
            runCatching { echo?.enabled = true }
            if (closed) return
            mic.startRecording()
            check(mic.recordingState == AudioRecord.RECORDSTATE_RECORDING)
            val turns = Turns()
            val chunk = ShortArray(Turns.CHUNK)
            var silent = 0
            var heard = false
            while (!closed) {
                var filled = 0
                while (filled < chunk.size && !closed) {
                    val n = mic.read(chunk, filled, chunk.size - filled)
                    check(n > 0)
                    filled += n
                }
                if (closed) break
                if (!heard) {
                    if (chunk.any { it.toInt() != 0 }) {
                        heard = true
                        send("live")
                    } else if (++silent >= BLOCKED_AFTER) {
                        send("blocked")
                        break
                    }
                }
                if (paused) {
                    turns.reset()
                    continue
                }
                when (val event = turns.feed(chunk, Speech.talking())) {
                    is Turns.Started -> if (Speech.talking()) send("interrupt")
                    is Turns.Finished -> upload(event.turn)
                    null -> {}
                }
            }
        } catch (_: Exception) {
            send("speechError")
        } finally {
            runCatching { recorder?.stop() }
            echo?.release()
            recorder?.release()
        }
    }

    // One at a time, so sentences reach the assistant in the order they were spoken.
    private fun upload(turn: Turns.Turn) {
        val wav = Recorder.wav(turn.samples, turn.samples.size)
        runCatching { uploads.execute { if (!closed) transcribe(wav, turn.overlap) } }
    }

    private fun transcribe(wav: ByteArray, overlap: Boolean) {
        // Short Bengali phrases can be mistaken for Hindi, so name the chosen language.
        val query = if (language == "en-IN") "" else "?language=$language"
        val request = Request.Builder().url("$endpoint/api/v1/speech/transcribe$query")
            .header("Authorization", "Bearer $token")
            .post(wav.toRequestBody("audio/wav".toMediaType())).build()
        try {
            client.newCall(request).execute().use { response ->
                when (response.code) {
                    200 -> {
                        failures = 0
                        val body = JSONObject(requireNotNull(response.body).source().run {
                            request(16384)
                            buffer.readUtf8(minOf(buffer.size, 16384))
                        })
                        // Demo mode returns a fixed sentence. Never act on words nobody said.
                        if (body.optBoolean("mock", true)) return send("fatal", "setup")
                        val text = body.optString("transcript").trim()
                        if (text.isNotEmpty() && text.length <= 1200)
                            send("transcript", text, body.optString("language"), overlap)
                    }
                    401, 403 -> send("fatal", "token")
                    429 -> send("fatal", "limit")
                    503 -> send("fatal", "setup")
                    422 -> {} // Unclear or private words. Keep listening.
                    else -> missed()
                }
            }
        } catch (_: Exception) {
            missed()
        }
    }

    private fun missed() {
        if (closed) return
        if (++failures >= 3) send("fatal", "network") else send("missed")
    }
}
