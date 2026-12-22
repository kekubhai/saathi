package dev.saathi.core

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.Intent
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.view.*
import android.view.accessibility.*
import android.widget.*
import android.os.Build

class AssistService : AccessibilityService() {
    companion object {
        @Volatile var current: AssistService? = null
        @Volatile var event: ((String) -> Unit)? = null
        @Volatile var tapTime = 0L
        @Volatile var inApp = false
        fun foreground(active: Boolean) {
            inApp = active
            android.os.Handler(android.os.Looper.getMainLooper()).post { current?.refresh() }
        }
    }

    private val wm by lazy { requireNotNull(getSystemService(WindowManager::class.java)) }
    private val lock by lazy { requireNotNull(getSystemService(KeyguardManager::class.java)) }
    private val prefs by lazy { getSharedPreferences("bubble", 0) }
    private val voice by lazy { Speech(applicationContext) }
    private var overlay: LinearLayout? = null
    private var badge: VoicePill? = null
    private var state = "Idle"
    private var foreground = ""

    fun visible(app: String): Boolean {
        val expected = Actions.apps[app] ?: return false
        return !lock.isDeviceLocked &&
            expected == foreground &&
            rootInActiveWindow?.packageName?.toString() == expected
    }

    private val sensitive =
        Regex(
            "(?i)otp|pass(word|code)|bank|login|sign in|payment|pin\\b|upi|verify|authentication|verification|credit card|पासवर्ड|भुगतान|পিন|পাসওয়ার্ড|[0-9০-৯०-९]{4,}"
        )

    private fun dp(n: Int) = (resources.displayMetrics.density * n).toInt()

    override fun onServiceConnected() {
        current = this
        if (prefs.getBoolean("enabled", false)) show(true)
    }

    override fun onAccessibilityEvent(e: AccessibilityEvent?) {
        if (e?.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            foreground = e.packageName?.toString().orEmpty()
            if (foreground !in Actions.apps.values) voice.stop()
            refresh()
        }
    }

    override fun onInterrupt() {
        voice.stop()
    }

    override fun onDestroy() {
        current = null
        hide()
        voice.close()
        super.onDestroy()
    }

    private fun hide() {
        overlay?.let { wm.removeView(it) }
        overlay = null
        badge = null
    }

    private val busy get() = state in setOf("Listening", "Thinking", "Observing", "Performing", "Speaking")

    fun status(s: String) {
        state = s
        badge?.update(s, busy)
    }

    fun refresh() {
        val view = overlay ?: return
        val visible = !inApp && !lock.isDeviceLocked
        if (visible && view.visibility != View.VISIBLE) badge?.pop()
        view.visibility = if (visible) View.VISIBLE else View.GONE
    }

    fun show(enabled: Boolean) {
        hide()
        prefs.edit().putBoolean("enabled", enabled).apply()
        if (!enabled) return
        val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL }
        val params =
            WindowManager.LayoutParams(
                    -2,
                    -2,
                    WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                    PixelFormat.TRANSLUCENT,
                )
                .apply {
                    gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
                    y = dp(4)
                    if (Build.VERSION.SDK_INT >= 28)
                        layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_NEVER
                    if (Build.VERSION.SDK_INT >= 30)
                        setFitInsetsTypes(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                }
        fun button(label: String, run: () -> Unit): TextView {
            val b =
                TextView(this).apply {
                    text = label
                    textSize = 16f
                    gravity = Gravity.CENTER
                    setTextColor(-1)
                    background =
                        GradientDrawable().apply {
                            setColor(0xff10281f.toInt())
                            cornerRadius = dp(30).toFloat()
                        }
                    minWidth = dp(154)
                    minHeight = dp(48)
                    setPadding(dp(8), 0, dp(8), 0)
                    setOnClickListener { run() }
                }
            layout.addView(b)
            return b
        }
        val mic = VoicePill(this)
        mic.reduceMotion = prefs.getBoolean("reduce", false)
        layout.addView(mic)
        badge = mic
        status(state)
        fun expand(open: Boolean) {
            for (i in 1 until layout.childCount) layout.getChildAt(i).visibility =
                if (open) View.VISIBLE else View.GONE
            if (open) mic.pop()
        }
        fun stopSession() {
            tapTime = 0
            voice.stop()
            event?.invoke("stop")
            status("Idle")
            expand(false)
        }
        mic.setOnClickListener {
            expand(false)
            if (busy) stopSession()
            else if (!lock.isDeviceLocked) {
                packageManager.getLaunchIntentForPackage(packageName)?.let {
                    tapTime = android.os.SystemClock.elapsedRealtime()
                    try {
                        startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
                        event?.invoke("listen")
                    } catch (_: Exception) {
                        tapTime = 0
                        status("Error")
                    }
                }
            }
        }
        button("Read aloud") {
            expand(false)
            if (assist("read_screen", prefs.getString("lang", "en-IN")!!) != "Requested")
                status("Error")
        }
        button("Stop") { stopSession() }
        button("Minimize") { expand(false) }
        button("Hide notch") { stopSession(); show(false) }
        expand(false)
        mic.setOnLongClickListener { expand(true); true }
        wm.addView(layout, params)
        overlay = layout
        refresh()
    }

    private data class Element(
        val text: String,
        val role: String,
        val clickable: Boolean,
        val enabled: Boolean,
        val editable: Boolean,
    )

    fun assist(action: String, lang: String): String {
        if (lock.isDeviceLocked) return "Blocked"
        val root = rootInActiveWindow ?: return "Unavailable"
        val pkg = root.packageName?.toString()
        if (
            pkg !in
                listOf(Actions.apps["youtube"], Actions.apps["maps"], Actions.apps["spotify"]) ||
                pkg != foreground
        )
            return "Blocked"
        val items = mutableListOf<Element>()
        var scroll: AccessibilityNodeInfo? = null
        fun visit(n: AccessibilityNodeInfo, depth: Int): Boolean {
            if (
                depth > 28 ||
                    items.size >= 220 ||
                    n.isPassword ||
                    n.isEditable ||
                    n.packageName?.toString() != pkg
            )
                return false
            val label = listOfNotNull(n.text, n.contentDescription).joinToString(" ").take(500)
            if (sensitive.containsMatchIn(label)) return false
            if (n.isScrollable && scroll == null) scroll = n
            items +=
                Element(
                    if (n.isVisibleToUser) label else "",
                    n.className.toString(),
                    n.isClickable,
                    n.isEnabled,
                    n.isEditable,
                )
            for (i in 0 until n.childCount) if (!visit(n.getChild(i) ?: return false, depth + 1))
                return false
            return true
        }
        if (!visit(root, 0)) return "Blocked"
        val ok =
            when (action) {
                "go_back" -> performGlobalAction(GLOBAL_ACTION_BACK)
                "scroll_down" ->
                    scroll?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) == true
                "read_screen" -> {
                    val text =
                        items
                            .map { it.text }
                            .filter { it.isNotBlank() }
                            .distinct()
                            .joinToString(". ")
                    if (text.isBlank()) return "Unavailable"
                    status("Speaking")
                    voice.speak(text, lang, 1f) { ok ->
                        if (state == "Speaking") status(if (ok) "Idle" else "Error")
                    }
                    true
                }
                else -> false
            }
        return if (ok) "Requested" else "Unavailable"
    }
}
