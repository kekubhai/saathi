package dev.saathi.core

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.Intent
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.view.*
import android.view.accessibility.*
import android.widget.*
import kotlin.math.abs

class AssistService : AccessibilityService() {
    companion object {
        @Volatile var current: AssistService? = null
        @Volatile var event: ((String) -> Unit)? = null
        @Volatile var tapTime = 0L
    }

    private val wm by lazy { requireNotNull(getSystemService(WindowManager::class.java)) }
    private val lock by lazy { requireNotNull(getSystemService(KeyguardManager::class.java)) }
    private val prefs by lazy { getSharedPreferences("bubble", 0) }
    private val voice by lazy { Speech(applicationContext) }
    private var overlay: LinearLayout? = null
    private var badge: TextView? = null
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

    fun status(s: String) {
        state = s
        badge?.text = if (s == "Idle") "◉" else if (s == "Listening") "MIC" else s.take(3)
        badge?.contentDescription = "Assistant • $s. Tap to talk, hold for options"
    }

    fun show(enabled: Boolean) {
        hide()
        prefs.edit().putBoolean("enabled", enabled).apply()
        if (!enabled) return
        val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val params =
            WindowManager.LayoutParams(
                    -2,
                    -2,
                    WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                    PixelFormat.TRANSLUCENT,
                )
                .apply {
                    gravity = Gravity.TOP or Gravity.LEFT
                    x = prefs.getInt("x", 0)
                    y = prefs.getInt("y", dp(180))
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
                            setColor(0xff176b52.toInt())
                            cornerRadius = dp(30).toFloat()
                        }
                    minWidth = dp(60)
                    minHeight = dp(60)
                    setPadding(dp(8), 0, dp(8), 0)
                    setOnClickListener { run() }
                }
            layout.addView(b)
            return b
        }
        val mic =
            button("◉") {
                if (
                    state in
                        listOf("Listening", "Thinking", "Performing", "Transcribing", "Confirm")
                ) {
                    event?.invoke("stop")
                } else if (!lock.isDeviceLocked) {
                    tapTime = android.os.SystemClock.elapsedRealtime()
                    packageManager.getLaunchIntentForPackage(packageName)?.let {
                        startActivity(
                            it.addFlags(
                                Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                            )
                        )
                    }
                    event?.invoke("listen")
                }
            }
        badge = mic
        status(state)
        fun expand(open: Boolean) {
            for (i in 1 until layout.childCount) layout.getChildAt(i).visibility =
                if (open) View.VISIBLE else View.GONE
        }
        button("Read aloud") { status(assist("read_screen", prefs.getString("lang", "en-IN")!!)) }
        button("Stop") {
            voice.stop()
            event?.invoke("stop")
            status("Idle")
        }
        button("Minimize") { expand(false) }
        button("Close") {
            voice.stop()
            event?.invoke("stop")
            show(false)
        }
        expand(false)
        mic.setOnLongClickListener {
            expand(true)
            true
        }
        var sx = 0f
        var sy = 0f
        var x = 0
        var y = 0
        var drag = false
        mic.setOnTouchListener { v, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    sx = e.rawX
                    sy = e.rawY
                    x = params.x
                    y = params.y
                    drag = false
                }
                MotionEvent.ACTION_MOVE -> {
                    if (abs(e.rawX - sx) + abs(e.rawY - sy) > dp(10)) drag = true
                    if (drag) {
                        v.cancelLongPress()
                        v.isPressed = false
                        params.x = (x + e.rawX - sx).toInt().coerceAtLeast(0)
                        params.y =
                            (y + e.rawY - sy)
                                .toInt()
                                .coerceIn(
                                    0,
                                    maxOf(0, resources.displayMetrics.heightPixels - layout.height),
                                )
                        wm.updateViewLayout(layout, params)
                    }
                }
                MotionEvent.ACTION_UP ->
                    if (drag) {
                        val right = resources.displayMetrics.widthPixels - layout.width
                        val end = if (params.x > right / 2) right else 0
                        prefs.edit().putInt("x", end).putInt("y", params.y).apply()
                        android.animation.ValueAnimator.ofInt(params.x, end).apply {
                            duration = 160
                            addUpdateListener {
                                if (layout.isAttachedToWindow) {
                                    params.x = it.animatedValue as Int
                                    wm.updateViewLayout(layout, params)
                                }
                            }
                            start()
                        }
                    }
            }
            drag
        }
        wm.addView(layout, params)
        overlay = layout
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
                    voice.speak(text, lang, 1f)
                    true
                }
                else -> false
            }
        return if (ok) "Requested" else "Unavailable"
    }
}
