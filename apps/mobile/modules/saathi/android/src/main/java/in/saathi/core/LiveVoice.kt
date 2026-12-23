package dev.saathi.core

import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.os.Handler
import android.os.Looper
import kotlin.concurrent.thread
import okhttp3.*
import okio.ByteString.Companion.toByteString
import org.json.JSONObject

/** Own one visible session's microphone. Never replay buffered audio after a disconnect. */
internal class LiveVoice(private val deliver: (String, String) -> Unit) : WebSocketListener() {
    companion object {
        private val client = OkHttpClient.Builder()
            .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
            .pingInterval(10, java.util.concurrent.TimeUnit.SECONDS).build()
    }
    private val main = Handler(Looper.getMainLooper())
    @Volatile private var closed = false
    private var socket: WebSocket? = null
    private var ready = false
    private val timeout = Runnable { fail() }

    fun connect(endpoint: String, token: String) {
        val request = Request.Builder().url("$endpoint/api/v1/voice/live")
            .header("Authorization", "Bearer $token").build()
        main.postDelayed(timeout, 15000)
        socket = client.newWebSocket(request, this)
    }

    fun stop() {
        closed = true
        main.removeCallbacks(timeout)
        socket?.cancel()
        socket = null
    }

    private fun fail() {
        main.post { if (!closed) deliver("speechError", "") }
    }

    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        if (response != null && response.code in listOf(401, 403, 429)) {
            main.post { if (!closed) deliver("fatal", "Access denied or limit reached.") }
        } else fail()
    }
    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) = fail()
    override fun onMessage(webSocket: WebSocket, text: String) {
        val message = runCatching { JSONObject(text) }.getOrNull() ?: return fail()
        main.post {
            if (closed) return@post
            when (val action = message.optString("type")) {
                "ready" -> if (!ready) {
                    ready = true
                    main.removeCallbacks(timeout)
                    thread(isDaemon = true, name = "SaathiVoice") { record(webSocket) }
                }
                "limit" -> deliver("fatal", "Daily voice limit reached.")
                "interrupt", "transcript" -> deliver(action, message.optString("text"))
                else -> fail()
            }
        }
    }

    private fun record(ws: WebSocket) {
        var recorder: AudioRecord? = null
        var echo: AcousticEchoCanceler? = null
        try {
            val channel = AudioFormat.CHANNEL_IN_MONO
            val encoding = AudioFormat.ENCODING_PCM_16BIT
            val size = AudioRecord.getMinBufferSize(24000, channel, encoding)
            check(size > 0)
            if (closed) return
            val mic = AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                24000, channel, encoding, maxOf(size, 19200))
            recorder = mic
            check(mic.state == AudioRecord.STATE_INITIALIZED)
            echo = runCatching {
                if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(mic.audioSessionId)
                else null
            }.getOrNull()
            runCatching { echo?.enabled = true }
            if (closed) return
            mic.startRecording()
            check(mic.recordingState == AudioRecord.RECORDSTATE_RECORDING)
            main.post { if (!closed) deliver("live", "") }
            val chunk = ByteArray(3840) // 80 ms, mono PCM16
            while (!closed) {
                val n = mic.read(chunk, 0, chunk.size)
                if (closed) break
                check(n > 0 && ws.queueSize() < 48000 && ws.send(chunk.toByteString(0, n)))
            }
        } catch (_: Exception) {
            fail()
        } finally {
            runCatching { recorder?.stop() }
            echo?.release()
            recorder?.release()
        }
    }
}
