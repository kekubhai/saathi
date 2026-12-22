package dev.saathi.core

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale

/** Android-only output. Never fall back to a network voice for private replies. */
class Speech(private val context: Context) {
    private val main = Handler(Looper.getMainLooper())
    private var engine: TextToSpeech? = null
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

    fun speak(text: String, lang: String, rate: Float, done: (Boolean) -> Unit = {}) {
        stop()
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
