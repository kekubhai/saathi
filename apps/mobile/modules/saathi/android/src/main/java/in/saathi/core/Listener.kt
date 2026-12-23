package dev.saathi.core

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

// Streams loudness and partial words while listening, then resolves the final sentence.
// Audio stays on the device unless the user has agreed to the phone's speech service (online).
class Listener(private val emit: (Map<String, Any>) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private var active: SpeechRecognizer? = null
    private var pending: ((String, String?) -> Unit)? = null
    private val noSpeech = Runnable { finish("SILENT") }
    private val deadline = Runnable { finish("SILENT") }

    // Some installed recognition services ignore the silence extras.
    // Reset a watchdog on speech activity and on *changed* partial words.
    private val silence = Runnable { active?.stopListening() }
    private fun voiceActivity() {
        main.removeCallbacks(silence)
        main.postDelayed(silence, 2100)
    }

    fun cancel() {
        if (Looper.myLooper() != Looper.getMainLooper()) main.post { finish("STOPPED") }
        else finish("STOPPED")
    }

    fun end() {
        main.post {
            main.removeCallbacks(silence)
            active?.stopListening()
        }
    }

    private fun finish(code: String, text: String? = null) {
        val promise = pending
        val recognizer = active
        pending = null
        active = null
        main.removeCallbacks(deadline)
        main.removeCallbacks(noSpeech)
        main.removeCallbacks(silence)
        recognizer?.destroy()
        promise?.invoke(code, text)
    }

    fun start(context: Context, lang: String, online: Boolean, promise: (String, String?) -> Unit) {
        finish("STOPPED")
        pending = promise
        val local =
            Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)
        if (!online && !local) return finish("OFFLINE")
        if (online && !SpeechRecognizer.isRecognitionAvailable(context)) return finish("SERVICE")
        try {
            val recognizer =
                if (online || Build.VERSION.SDK_INT < 31)
                    SpeechRecognizer.createSpeechRecognizer(context)
                else SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
            active = recognizer
            fun words(b: Bundle?) =
                b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    ?.firstOrNull()
                    ?.takeIf { it.isNotBlank() }
            recognizer.setRecognitionListener(
                object : RecognitionListener {
                    private var talking = false
                    private var lastWords = ""
                    override fun onReadyForSpeech(params: Bundle?) {}

                    override fun onBeginningOfSpeech() {
                        if (active !== recognizer) return
                        talking = true
                        main.removeCallbacks(noSpeech)
                    }

                    override fun onRmsChanged(rmsdB: Float) {
                        if (active !== recognizer) return
                        if (talking && rmsdB > 1f) voiceActivity()
                        emit(mapOf("level" to ((rmsdB + 2) / 12).coerceIn(0f, 1f).toDouble()))
                    }

                    override fun onBufferReceived(buffer: ByteArray?) {}

                    override fun onEndOfSpeech() {
                        if (active !== recognizer) return
                        talking = false
                        main.removeCallbacks(silence)
                        emit(mapOf("level" to 0.0))
                    }

                    override fun onPartialResults(partialResults: Bundle?) {
                        if (active !== recognizer) return
                        val text = words(partialResults) ?: return
                        if (text == lastWords) return
                        lastWords = text
                        if (talking) voiceActivity()
                        if (active === recognizer) emit(mapOf("text" to text))
                    }

                    override fun onEvent(eventType: Int, params: Bundle?) {}

                    override fun onError(error: Int) {
                        if (active !== recognizer) return
                        finish(
                            when (error) {
                                SpeechRecognizer.ERROR_NO_MATCH,
                                SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "SILENT"
                                SpeechRecognizer.ERROR_NETWORK,
                                SpeechRecognizer.ERROR_NETWORK_TIMEOUT,
                                SpeechRecognizer.ERROR_SERVER -> "NETWORK"
                                else -> if (online) "SERVICE" else "OFFLINE"
                            }
                        )
                    }

                    override fun onResults(results: Bundle?) {
                        if (active === recognizer) finish("SILENT", words(results))
                    }
                }
            )
            main.postDelayed(noSpeech, 10000)
            main.postDelayed(deadline, 30000)
            recognizer.startListening(
                Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
                    .putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM,
                    )
                    .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1300L)
                    .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            )
        } catch (_: Exception) {
            finish(if (online) "SERVICE" else "OFFLINE")
        }
    }
}
