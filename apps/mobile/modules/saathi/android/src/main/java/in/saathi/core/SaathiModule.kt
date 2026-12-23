package dev.saathi.core

import android.content.Context
import android.content.Intent
import android.location.Geocoder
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
    private var picker: Promise? = null
    override fun definition() = ModuleDefinition {
        Name("Saathi")
        Events("command", "voice", "live")
        OnCreate {
            LiveService.event = { action, text ->
                if (action == "interrupt" || action == "paused" || action == "ended") speech.stop()
                sendEvent("live", mapOf("action" to action, "text" to text))
            }
            if (appContext.currentActivity?.hasWindowFocus() == true) NotchService.foreground(true)
        }
        OnActivityEntersForeground { NotchService.foreground(true) }
        OnActivityEntersBackground {
            NotchService.foreground(false)
            offline.cancel()
        }
        OnActivityDestroys {
            // The React runtime can survive the last Activity and deliver late events.
            NotchService.taskClosed()
            offline.cancel()
            speech.stop()
            sendEvent("command", mapOf("action" to "stop"))
        }
        OnDestroy {
            LiveService.event = null
            LiveService.current?.let { service -> android.os.Handler(android.os.Looper.getMainLooper()).post { service.end() } }
            NotchService.taskClosed()
            offline.cancel()
            speech.close()
        }
        Function("takeTap") {
            NotchService.takeTap(appContext.currentActivity?.hasWindowFocus() == true)
        }
        Function("end") {
            offline.end()
        }
        Function("stop") {
            speech.stop()
            offline.cancel()
        }
        AsyncFunction("recognize") { lang: String, online: Boolean, promise: Promise ->
                check(activity.hasWindowFocus())
                offline.start(context, lang, online) { code, text ->
                    if (text != null) promise.resolve(text)
                    else promise.reject(code, "Speech: $code", null)
                }
            }
            .runOnQueue(Queues.MAIN)
        AsyncFunction("startLive") { endpoint: String, token: String, mode: String ->
            LiveService.request(activity, endpoint, token, mode)
        }.runOnQueue(Queues.MAIN)
        AsyncFunction("endLive") { LiveService.current?.end(); Unit }.runOnQueue(Queues.MAIN)
        Function("isLive") { LiveService.current != null }
        Function("liveListening") { LiveService.current?.listening == true }
        AsyncFunction("liveFrame") { LiveService.current?.encodedFrame() }
        Function("guide") { code: String ->
            android.os.Handler(android.os.Looper.getMainLooper()).post { NotchService.guide(code) }
            Unit
        }
        Function("canOverlay") { NotchService.allowed(context) }
        Function("notchRunning") { NotchService.running() }
        AsyncFunction("setNotch") { on: Boolean, reduce: Boolean ->
            NotchService.setEnabled(context, on, reduce)
        }.runOnQueue(Queues.MAIN)
        AsyncFunction("speak") { text: String, lang: String, rate: Double, promise: Promise ->
                speech.speak(text, lang, rate.toFloat()) { ok ->
                    if (ok) promise.resolve(null)
                    else promise.reject("VOICE", "Install an offline voice for this language.", null)
                }
            }
            .runOnQueue(Queues.MAIN)
        AsyncFunction("local") { op: String, body: String -> Local.run(context, op, body) }
        AsyncFunction("launch") { tool: String, target: String, detail: String, at: Double ->
                Actions.launch(appContext.currentActivity ?: context, tool, target, detail, at.toLong())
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
        Function("canReadContacts") { PhoneContacts.allowed(context) }
        AsyncFunction("findContacts") { name: String -> PhoneContacts.find(context, name) }
        AsyncFunction("pick") { promise: Promise ->
                check(picker == null)
                activity.startActivityForResult(Intent(Intent.ACTION_PICK, Phone.CONTENT_URI), 7315)
                picker = promise
            }
            .runOnQueue(Queues.MAIN)
        OnActivityResult { _, result ->
            if (result.requestCode == LiveService.REQUEST) {
                val data = result.data
                activity.runOnUiThread {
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
