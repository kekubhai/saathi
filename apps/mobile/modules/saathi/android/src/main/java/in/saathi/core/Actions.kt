package dev.saathi.core

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.Settings
import java.util.Calendar

object Actions {
    private fun key(s: String) = s.lowercase().filter { it.isLetterOrDigit() }

    // Exact name first, then a unique longer name. Never guess from a short fragment.
    fun match(labels: List<String>, query: String): Int {
        val q = key(query)
        if (q.length < 2) return -1
        val names = labels.map(::key)
        val exact = names.indices.filter { names[it] == q }
        if (exact.isNotEmpty() || q.length < 3) return exact.singleOrNull() ?: -1
        return names.indices
            .filter { names[it].startsWith(q) }
            .ifEmpty { names.indices.filter { q.length > 3 && names[it].contains(q) } }
            .singleOrNull() ?: -1
    }

    private fun find(a: Context, target: String): Intent? {
        val pm = a.packageManager
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val installed =
            pm.queryIntentActivities(launcher, 0).filter {
                it.activityInfo.packageName != a.packageName
            }
        val found = installed.getOrNull(match(installed.map { it.loadLabel(pm).toString() }, target))
        return found?.let {
            launcher
                .setClassName(it.activityInfo.packageName, it.activityInfo.name)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }

    private const val BUSINESS = "com.whatsapp.w4b"

    fun phone(s: String): String {
        val digits = s.replace(Regex("[ ()-]"), "")
        require(Regex("\\+?[0-9]{7,15}").matches(digits))
        return digits
    }

    fun launch(a: Context, tool: String, target: String, detail: String, at: Long): String {
        val q = Uri.encode(target)
        fun view(uri: String, app: String? = null) =
            Intent(Intent.ACTION_VIEW, Uri.parse(uri)).also {
                if (app != null) it.setPackage(app)
            }
        val intent =
            when (tool) {
                "open_app" -> find(a, target) ?: return "missing"
                "open_settings" -> Intent(Settings.ACTION_SETTINGS)
                "overlay_settings" -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + a.packageName))
                "search_play_store" -> view("https://play.google.com/store/search?q=$q&c=apps", "com.android.vending")
                "permissions" ->
                    Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + a.packageName),
                    )
                "go_home" -> Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
                "open_dialer" ->
                    Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", phone(target), null))
                "draft_sms" ->
                    Intent(Intent.ACTION_SENDTO, Uri.fromParts("smsto", phone(target), null))
                        .putExtra("sms_body", detail)
                "draft_whatsapp_message" -> {
                    val n = PhoneContacts.international(a, target)?.removePrefix("+") ?: return "country"
                    view(
                        "https://wa.me/" +
                            n +
                            "?text=" +
                            Uri.encode(detail),
                        "com.whatsapp",
                    )
                }
                "open_google_maps",
                "search_location" -> view("geo:0,0?q=$q")
                "search_web" -> view("https://www.google.com/search?q=$q")
                "search_youtube" ->
                    view("https://www.youtube.com/results?search_query=$q")
                "prepare_uber_ride" -> {
                    val coords = detail.split(",").map { it.toDouble() }
                    require(
                        coords.size == 2 && coords[0] in -90.0..90.0 && coords[1] in -180.0..180.0
                    )
                    view(
                        "https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff%5Blatitude%5D=${coords[0]}&dropoff%5Blongitude%5D=${coords[1]}&dropoff%5Bformatted_address%5D=$q",
                        "com.ubercab",
                    )
                }
                "prepare_calendar_event" ->
                    Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI)
                        .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, at)
                        .putExtra(CalendarContract.Events.TITLE, target)
                "create_alarm" -> {
                    val time = Calendar.getInstance().apply { timeInMillis = at }
                    Intent(AlarmClock.ACTION_SET_ALARM)
                        .putExtra(AlarmClock.EXTRA_HOUR, time.get(Calendar.HOUR_OF_DAY))
                        .putExtra(AlarmClock.EXTRA_MINUTES, time.get(Calendar.MINUTE))
                        .putExtra(AlarmClock.EXTRA_MESSAGE, target)
                        .putExtra(AlarmClock.EXTRA_SKIP_UI, false)
                }
                else -> return "unsupported"
            }
        fun send(i: Intent) =
            try {
                if (a !is android.app.Activity || !NotchService.inside) i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                a.startActivity(i)
                true
            } catch (_: Exception) {
                false
            }
        val live = LiveService.current
        if (live != null && !NotchService.inside && !NotchService.allowed(a)) {
            live.offerLaunch(intent)
            return "notification"
        }
        if (send(intent)) return "dispatched"
        // The preferred app is absent. Use WhatsApp Business, or whatever handles the link.
        if (tool == "draft_whatsapp_message")
            return if (send(intent.setPackage(BUSINESS))) "dispatched" else "missing"
        if (intent.action == Intent.ACTION_VIEW && send(intent.setPackage(null)))
            return "dispatched"
        return "missing"
    }
}
