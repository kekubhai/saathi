package dev.saathi.core

import android.content.Context
import android.content.Intent
import android.location.Geocoder
import android.os.Handler
import android.os.Looper
import android.provider.ContactsContract.CommonDataKinds.Phone
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SaathiModule : Module() {
    private val context: Context
        get() = requireNotNull(appContext.reactContext).applicationContext

    private val activity
        get() = requireNotNull(appContext.currentActivity)

    private val speech by lazy { Speech(context) }
    private val offline by lazy { Listener { sendEvent("voice", it) } }
    private val recorder by lazy { Recorder { sendEvent("voice", it) } }
    private val main = Handler(Looper.getMainLooper())
    private var picker: Promise? = null
    private val focused
        get() = appContext.currentActivity?.hasWindowFocus() == true

    // The best starting point for opening another app, or Saathi itself.
    private val launcher: Context
        get() = if (focused) activity else AssistService.current ?: appContext.currentActivity ?: context

    override fun definition() = ModuleDefinition {
        Name("Saathi")
        Events("command", "voice", "live")
        OnCreate {
            LiveService.event = {
                if (it["action"] in setOf("interrupt", "paused", "ended")) speech.stop()
                sendEvent("live", it)
            }
            NotchService.event = { sendEvent("command", mapOf("action" to "talk")) }
            if (focused) NotchService.foreground(true)
        }
        OnActivityEntersForeground { NotchService.foreground(true) }
        OnActivityEntersBackground {
            NotchService.foreground(false)
            offline.cancel()
            recorder.cancel()
        }
        OnActivityDestroys {
            // The React runtime can survive the last Activity and deliver late events.
            NotchService.taskClosed()
            LiveService.current?.end()
            offline.cancel()
            recorder.cancel()
            speech.stop()
            sendEvent("command", mapOf("action" to "stop"))
        }
        OnDestroy {
            main.post { LiveService.current?.end() }
            LiveService.event = null
            NotchService.event = null
            NotchService.taskClosed()
            offline.cancel()
            recorder.cancel()
            speech.close()
        }
        Function("takeTap") {
            NotchService.takeTap(focused)
        }
        Function("end") {
            offline.end()
            recorder.end()
        }
        Function("stop") {
            speech.stop()
            offline.cancel()
            recorder.cancel()
            AssistService.current?.onInterrupt()
        }
        AsyncFunction("recognize") { lang: String, online: Boolean, promise: Promise ->
                check(focused)
                offline.start(context, lang, online) { code, text ->
                    if (text != null) promise.resolve(text)
                    else promise.reject(code, "Speech: $code", null)
                }
            }
            .runOnQueue(Queues.MAIN)
        AsyncFunction("record") { promise: Promise ->
                check(focused)
                recorder.start { code, audio ->
                    if (audio != null) promise.resolve(audio)
                    else promise.reject(code, "Recording: $code", null)
                }
            }
            .runOnQueue(Queues.MAIN)
        AsyncFunction("play") { audio: String, promise: Promise ->
                speech.play(audio) { ok ->
                    if (ok) promise.resolve(null)
                    else promise.reject("VOICE", "Could not play this voice.", null)
                }
            }
            .runOnQueue(Queues.MAIN)
        Function("connected") { AssistService.current != null }
        AsyncFunction("startLive") { endpoint: String, token: String, lang: String, mode: String ->
                // Saathi must be in front, or its notch must have just been tapped.
                check(focused || mode == "voice" && NotchService.takeTalk())
                LiveService.request(if (focused) activity else context, endpoint, token, lang, mode)
            }
            .runOnQueue(Queues.MAIN)
        AsyncFunction("endLive") {
                LiveService.current?.end()
                Unit
            }
            .runOnQueue(Queues.MAIN)
        Function("isLive") { LiveService.current != null }
        Function("liveListening") { LiveService.current?.listening == true }
        AsyncFunction("liveFrame") { LiveService.current?.encodedFrame() }
        Function("guide") { code: String ->
            main.post { NotchService.guide(code) }
            Unit
        }
        AsyncFunction("front") {
                NotchService.openNow()
            }
            .runOnQueue(Queues.MAIN)
        Function("canOverlay") { NotchService.allowed(context) }
        Function("notchRunning") { NotchService.running() }
        AsyncFunction("setNotch") { on: Boolean, reduce: Boolean ->
                NotchService.setEnabled(context, on, reduce)
            }
            .runOnQueue(Queues.MAIN)
        Function("canReadContacts") { PhoneContacts.allowed(context) }
        AsyncFunction("findContacts") { name: String -> PhoneContacts.find(context, name) }
        AsyncFunction("visible") { app: String -> AssistService.current?.visible(app) == true }
            .runOnQueue(Queues.MAIN)
        AsyncFunction("state") { state: String ->
                NotchService.activity(state)
                Unit
            }
            .runOnQueue(Queues.MAIN)
        AsyncFunction("speak") { text: String, lang: String, rate: Double, promise: Promise ->
                speech.speak(text, lang, rate.toFloat()) { ok ->
                    if (ok) promise.resolve(null)
                    else promise.reject("VOICE", "Install an offline voice for this language.", null)
                }
            }
            .runOnQueue(Queues.MAIN)
        AsyncFunction("local") { op: String, body: String -> Local.run(context, op, body) }
        AsyncFunction("launch") { tool: String, target: String, detail: String, at: Double ->
                Actions.launch(launcher, tool, target, detail, at.toLong())
            }
            .runOnQueue(Queues.MAIN)
        AsyncFunction("installed") { Actions.installed(context) }
        AsyncFunction("install") { name: String -> AssistService.current?.install(name).orEmpty() }
            .runOnQueue(Queues.MAIN)
        // JavaScript timers pause while another app is in front. This one does not.
        AsyncFunction("wait") { ms: Int, promise: Promise ->
            main.postDelayed({ promise.resolve(null) }, ms.toLong())
            Unit
        }
        AsyncFunction("leave") { activity.moveTaskToBack(true) }.runOnQueue(Queues.MAIN)
        AsyncFunction("assist") { tool: String, lang: String ->
                AssistService.current?.assist(tool, lang) ?: "Unavailable"
            }
            .runOnQueue(Queues.MAIN)
        AsyncFunction("geocode") { query: String, promise: Promise ->
            Thread {
                    try {
                        @Suppress("DEPRECATION")
                        val options =
                            Geocoder(context)
                                .getFromLocationName(query, 4)
                                .orEmpty()
                                .filter { it.hasLatitude() && it.hasLongitude() }
                                .map {
                                    mapOf(
                                        "address" to (it.getAddressLine(0) ?: query),
                                        "coords" to "${it.latitude},${it.longitude}",
                                    )
                                }
                        promise.resolve(options)
                    } catch (_: Exception) {
                        promise.reject("GEO", "Check network and location spelling.", null)
                    }
                }
                .start()
        }
        AsyncFunction("pick") { promise: Promise ->
                check(picker == null)
                activity.startActivityForResult(Intent(Intent.ACTION_PICK, Phone.CONTENT_URI), 7315)
                picker = promise
            }
            .runOnQueue(Queues.MAIN)
        OnActivityResult { _, result ->
            if (result.requestCode == LiveService.REQUEST) {
                val data = result.data
                main.post {
                    if (result.resultCode == android.app.Activity.RESULT_OK && data != null)
                        LiveService.current?.begin(data)
                    else LiveService.current?.end()
                }
            }
            if (result.requestCode == 7315) {
                val pending = picker
                picker = null
                try {
                    val contact =
                        result.data?.data?.let { uri ->
                            require(uri.authority == "com.android.contacts")
                            context.contentResolver
                                .query(
                                    uri,
                                    arrayOf(Phone.DISPLAY_NAME, Phone.NUMBER),
                                    null,
                                    null,
                                    null,
                                )
                                ?.use {
                                    if (it.moveToFirst())
                                        mapOf(
                                            "name" to it.getString(0),
                                            "value" to Actions.phone(it.getString(1)),
                                        )
                                    else null
                                }
                        }
                    pending?.resolve(contact)
                } catch (_: Exception) {
                    pending?.reject("PICK", "Choose a contact with a valid phone number.", null)
                }
            }
        }
    }
}
