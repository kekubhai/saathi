package dev.saathi.core

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.content.pm.ResolveInfo
import android.net.Uri
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.Settings
import android.util.Base64
import java.io.ByteArrayOutputStream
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
            "playstore" to "com.android.vending",
        )

    private fun key(s: String) = s.lowercase().filter { it.isLetterOrDigit() }

    // Exact name first, then the closest longer name. Never guess from a short fragment.
    fun match(labels: List<String>, query: String): Int {
        val q = key(query)
        if (q.length < 2) return -1
        val names = labels.map(::key)
        val exact = names.indexOf(q)
        if (exact >= 0 || q.length < 3) return exact
        return names.indices
            .filter { names[it].startsWith(q) }
            .ifEmpty { names.indices.filter { q.length > 3 && names[it].contains(q) } }
            .minByOrNull { names[it].length } ?: -1
    }

    private const val ICON = 112

    /** Apps with a launcher icon, for the on-screen list. Never stored or sent. */
    fun installed(context: Context): List<Map<String, String>> {
        val pm = context.packageManager
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        fun icon(info: ResolveInfo) =
            try {
                val bitmap = Bitmap.createBitmap(ICON, ICON, Bitmap.Config.ARGB_8888)
                info.loadIcon(pm).apply {
                    setBounds(0, 0, ICON, ICON)
                    draw(Canvas(bitmap))
                }
                val out = ByteArrayOutputStream()
                bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
                bitmap.recycle()
                "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
            } catch (_: Exception) {
                ""
            }
        return pm.queryIntentActivities(launcher, 0)
            .filter { it.activityInfo.packageName != context.packageName }
            .distinctBy { it.activityInfo.packageName }
            .map {
                mapOf(
                    "id" to it.activityInfo.packageName,
                    "name" to it.loadLabel(pm).toString(),
                    "icon" to icon(it),
                )
            }
            .sortedBy { it.getValue("name").lowercase() }
    }

    private fun find(a: Context, target: String): Intent? {
        val pm = a.packageManager
        val known = apps[target]
        for (id in listOfNotNull(known, if (target == "whatsapp") BUSINESS else null))
            pm.getLaunchIntentForPackage(id)?.let { return it }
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
                if (app != null) it.setPackage(apps.getValue(app))
            }
        val intent =
            when (tool) {
                "open_app" -> find(a, target) ?: return "missing"
                // Only from a tap in the app list. Plans cannot name this.
                "package" -> a.packageManager.getLaunchIntentForPackage(target) ?: return "missing"
                "open_settings" -> Intent(Settings.ACTION_SETTINGS)
                "overlay" ->
                    Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + a.packageName),
                    )
                "front" ->
                    a.packageManager
                        .getLaunchIntentForPackage(a.packageName)
                        ?.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP) ?: return "missing"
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
                    val n = PhoneContacts.international(a, target)?.removePrefix("+") ?: return "country"
                    view(
                        "https://wa.me/" +
                            n +
                            "?text=" +
                            Uri.encode(detail),
                        "whatsapp",
                    )
                }
                "open_google_maps",
                "search_location" -> view("geo:0,0?q=$q", "maps")
                // Only shows the store search. The user picks the app and taps Install.
                "install_app" -> view("market://search?q=$q&c=apps", "playstore")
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
        if (a !is Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        // Android blocks opening apps from behind another app without one of these permissions.
        val live = LiveService.current
        if (live != null && !NotchService.inside && AssistService.current == null && !NotchService.allowed(a)) {
            live.offerLaunch(intent)
            return "notification"
        }
        fun send(i: Intent) =
            try {
                a.startActivity(i)
                true
            } catch (_: Exception) {
                false
            }
        if (send(intent)) return "dispatched"
        // The preferred app is absent. Use WhatsApp Business, or whatever handles the link.
        if (tool == "draft_whatsapp_message" && send(intent.setPackage(BUSINESS)))
            return "dispatched"
        if (intent.action == Intent.ACTION_VIEW && send(intent.setPackage(null)))
            return "dispatched"
        return "missing"
    }
}
