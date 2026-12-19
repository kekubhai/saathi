package dev.saathi.core

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.Settings
import java.util.Calendar

object Actions {
    val apps =
        mapOf(
            "youtube" to "com.google.android.youtube",
            "maps" to "com.google.android.apps.maps",
            "whatsapp" to "com.whatsapp",
            "uber" to "com.ubercab",
            "spotify" to "com.spotify.music",
            "amazon" to "in.amazon.mShop.android.shopping",
            "flipkart" to "com.flipkart.android",
            "blinkit" to "com.grofers.customerapp",
            "swiggy" to "in.swiggy.android",
            "zomato" to "com.application.zomato",
        )

    fun phone(s: String): String {
        val digits = s.replace(Regex("[ ()-]"), "")
        require(Regex("\\+?[0-9]{7,15}").matches(digits))
        return digits
    }

    fun launch(a: Activity, tool: String, target: String, detail: String, at: Long): String {
        val q = Uri.encode(target)
        fun view(uri: String, app: String? = null) =
            Intent(Intent.ACTION_VIEW, Uri.parse(uri)).also {
                if (app != null) it.setPackage(apps.getValue(app))
            }
        val intent =
            when (tool) {
                "open_app" ->
                    a.packageManager.getLaunchIntentForPackage(apps.getValue(target))
                        ?: return "missing"
                "open_settings" -> Intent(Settings.ACTION_SETTINGS)
                "access" -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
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
                    val n = phone(target).removePrefix("+")
                    view(
                        "https://wa.me/" +
                            (if (n.length == 10) "91$n" else n) +
                            "?text=" +
                            Uri.encode(detail),
                        "whatsapp",
                    )
                }
                "open_google_maps",
                "search_location" -> view("geo:0,0?q=$q", "maps")
                "search_web" -> view("https://www.google.com/search?q=$q")
                "search_youtube" ->
                    view("https://www.youtube.com/results?search_query=$q", "youtube")
                "prepare_uber_ride" -> {
                    val coords = detail.split(",").map { it.toDouble() }
                    require(
                        coords.size == 2 && coords[0] in -90.0..90.0 && coords[1] in -180.0..180.0
                    )
                    view(
                        "https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff%5Blatitude%5D=${coords[0]}&dropoff%5Blongitude%5D=${coords[1]}&dropoff%5Bformatted_address%5D=$q",
                        "uber",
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
        return try {
            a.startActivity(intent)
            "dispatched"
        } catch (_: Exception) {
            "missing"
        }
    }
}
