package dev.saathi.core

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Base64
import java.util.Locale

/** Speaks with an offline Android voice. play() is only for audio the user opted in to. */
class Speech(private val context: Context) {
    companion object {
        @Volatile private var active: Speech? = null
        @Volatile private var endedAt = 0L

        /** True while Saathi speaks and for a moment after, when a microphone could hear it. */
        fun talking() = active != null || SystemClock.elapsedRealtime() - endedAt < 600
    }

    private val main = Handler(Looper.getMainLooper())
    private var engine: TextToSpeech? = null
    private var player: AudioTrack? = null
    private var ready = false
    private var generation = 0L
    private var queued: (() -> Unit)? = null
    private var completion: ((Boolean) -> Unit)? = null
    private val timeout = Runnable { stop(false) }

    private val progress = object : UtteranceProgressListener() {
        override fun onStart(id: String) {}
        override fun onDone(id: String) = finish(id, true)
        @Deprecated("Android still requires the one-argument callback")
        override fun onError(id: String) = finish(id, false)
        override fun onStop(id: String, interrupted: Boolean) = finish(id, true)
    }

    private fun finish(id: String, ok: Boolean) {
        main.post { if (id == generation.toString()) complete(ok) }
    }

    private fun complete(ok: Boolean) {
        main.removeCallbacks(timeout)
        queued = null
        val done = completion
        completion = null
        player?.release()
        player = null
        if (active === this) {
            active = null
            endedAt = SystemClock.elapsedRealtime()
        }
        done?.invoke(ok)
    }

    fun stop(ok: Boolean = true) {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            main.post { stop(ok) }
            return
        }
        generation++
        engine?.stop()
        complete(ok)
    }

    fun close() {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            main.post { close() }
            return
        }
        stop()
        engine?.shutdown()
        engine = null
        ready = false
    }

    /** Resolves when playback ends or is stopped, like speak(). Call on the main thread. */
    fun play(encoded: String, done: (Boolean) -> Unit) {
        stop()
        active = this
        completion = done
        try {
            val clip = Clip(Base64.decode(encoded, Base64.DEFAULT))
            val track = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setSampleRate(clip.rate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .build()
                )
                .setTransferMode(AudioTrack.MODE_STATIC)
                .setBufferSizeInBytes(clip.size)
                .build()
            player = track
            check(track.write(clip.bytes, clip.start, clip.size) == clip.size)
            val id = generation.toString()
            check(track.setNotificationMarkerPosition(clip.frames) == AudioTrack.SUCCESS)
            track.setPlaybackPositionUpdateListener(
                object : AudioTrack.OnPlaybackPositionUpdateListener {
                    override fun onMarkerReached(track: AudioTrack) = finish(id, true)
                    override fun onPeriodicNotification(track: AudioTrack) {}
                },
                main,
            )
            // Some devices never report the final frame.
            main.postDelayed({ finish(id, true) }, clip.frames * 1000L / clip.rate + 1500)
            track.play()
        } catch (_: Exception) {
            complete(false)
        }
    }

    fun speak(text: String, lang: String, rate: Float, done: (Boolean) -> Unit = {}) {
        stop()
        active = this
        completion = done
        main.postDelayed(timeout, 90000)
        queued = {
            val tts = engine
            val locale = Locale.forLanguageTag(lang)
            val voice = tts?.voices
                ?.filter { !it.isNetworkConnectionRequired && it.locale.language == locale.language }
                ?.maxByOrNull { if (it.locale.country == locale.country) 1 else 0 }
            if (tts == null || voice == null ||
                tts.setVoice(voice) != TextToSpeech.SUCCESS ||
                tts.setSpeechRate(rate) != TextToSpeech.SUCCESS ||
                tts.speak(text.take(3000), TextToSpeech.QUEUE_FLUSH, null, generation.toString()) != TextToSpeech.SUCCESS
            ) complete(false)
        }
        if (ready) queued?.invoke()
        else if (engine == null) {
            engine = TextToSpeech(context) { status ->
                main.post {
                    if (status == TextToSpeech.SUCCESS) {
                        engine?.setOnUtteranceProgressListener(progress)
                        ready = true
                        queued?.invoke()
                    } else {
                        complete(false)
                        close()
                    }
                }
            }
        }
    }
}
