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

// Use only the on-device factory. EXTRA_PREFER_OFFLINE alone is not a guarantee.
class OfflineVoice {
    private val main = Handler(Looper.getMainLooper())
    private var active: SpeechRecognizer? = null
    private var pending: Promise? = null
    private val deadline = Runnable { cancel() }

    fun cancel() {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            main.post { cancel() }
            return
        }
        val promise = pending
        pending = null
        main.removeCallbacks(deadline)
        val recognizer = active
        active = null
        recognizer?.destroy()
        promise?.reject(
            "OFFLINE",
            "On-device speech unavailable. Check the language pack or type instead.",
            null,
        )
    }

    fun end() {
        main.post { active?.stopListening() }
    }

    fun start(context: Context, lang: String, promise: Promise) {
        cancel()
        pending = promise
        if (
            Build.VERSION.SDK_INT < 31 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(context)
        ) {
            cancel()
            return
        }
        try {
            val recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
            active = recognizer
            recognizer.setRecognitionListener(
                object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {}

                    override fun onBeginningOfSpeech() {}

                    override fun onRmsChanged(rmsdB: Float) {}

                    override fun onBufferReceived(buffer: ByteArray?) {}

                    override fun onEndOfSpeech() {}

                    override fun onPartialResults(partialResults: Bundle?) {}

                    override fun onEvent(eventType: Int, params: Bundle?) {}

                    override fun onError(error: Int) {
                        if (active === recognizer) cancel()
                    }

                    override fun onResults(results: Bundle?) {
                        if (active !== recognizer) return
                        val text =
                            results
                                ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                                ?.firstOrNull()
                        if (!text.isNullOrBlank()) {
                            pending = null
                            promise.resolve(text)
                        }
                        cancel()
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
                    .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            )
        } catch (_: Exception) {
            cancel()
        }
    }
}
