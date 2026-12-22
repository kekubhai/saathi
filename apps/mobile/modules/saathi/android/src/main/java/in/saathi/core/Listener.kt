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
import expo.modules.kotlin.Promise

// Streams loudness and partial words while listening, then resolves the final sentence.
// Audio stays on the device unless the user has agreed to the phone's speech service (online).
class Listener(private val emit: (Map<String, Any>) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private var active: SpeechRecognizer? = null
    private var pending: Promise? = null
    private val deadline = Runnable { finish("SILENT") }

    fun cancel() {
        if (Looper.myLooper() != Looper.getMainLooper()) main.post { finish("STOPPED") }
        else finish("STOPPED")
    }

    fun end() {
        main.post { active?.stopListening() }
    }

    private fun finish(code: String, text: String? = null) {
        val promise = pending
        val recognizer = active
        pending = null
        active = null
        main.removeCallbacks(deadline)
        recognizer?.destroy()
        if (text != null) promise?.resolve(text) else promise?.reject(code, "Speech: $code", null)
    }

    fun start(context: Context, lang: String, online: Boolean, promise: Promise) {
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
                    override fun onReadyForSpeech(params: Bundle?) {}

                    override fun onBeginningOfSpeech() {}

                    override fun onRmsChanged(rmsdB: Float) {
                        if (active === recognizer)
                            emit(mapOf("level" to ((rmsdB + 2) / 12).coerceIn(0f, 1f).toDouble()))
                    }

                    override fun onBufferReceived(buffer: ByteArray?) {}

                    override fun onEndOfSpeech() {
                        if (active === recognizer) emit(mapOf("level" to 0.0))
                    }

                    override fun onPartialResults(partialResults: Bundle?) {
                        val text = words(partialResults) ?: return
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
            main.postDelayed(deadline, 30000)
            recognizer.startListening(
                Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
                    .putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM,
                    )
                    .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            )
        } catch (_: Exception) {
            finish(if (online) "SERVICE" else "OFFLINE")
        }
    }
}
