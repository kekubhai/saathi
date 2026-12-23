package dev.saathi.core

import android.accessibilityservice.AccessibilityService
import android.Manifest
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.view.*
import android.view.accessibility.*
import android.widget.*
import android.os.Build

class AssistService : AccessibilityService() {
    companion object {
        @Volatile var current: AssistService? = null
        @Volatile var event: ((String) -> Unit)? = null
        /** Stops the microphone at once, without waiting for JavaScript. */
        @Volatile var mute: (() -> Unit)? = null
        internal val lifecycle = NotchLifecycle()
        private val main = Handler(Looper.getMainLooper())

        fun foreground(active: Boolean) {
            lifecycle.foreground(active)
            main.post { current?.refresh() }
        }

        fun taskClosed() {
            lifecycle.taskClosed()
            main.post {
                current?.apply {
                    voice.stop()
                    status("Idle")
                    refresh()
                }
            }
        }
    }

    private val wm by lazy { requireNotNull(getSystemService(WindowManager::class.java)) }
    private val lock by lazy { requireNotNull(getSystemService(KeyguardManager::class.java)) }
    private val power by lazy { requireNotNull(getSystemService(PowerManager::class.java)) }
    private val unlocked get() = power.isInteractive && !lock.isKeyguardLocked && !lock.isDeviceLocked
    private val prefs by lazy { getSharedPreferences("bubble", 0) }
    private val voice by lazy { Speech(applicationContext) }
    private var overlay: LinearLayout? = null
    private var badge: VoicePill? = null
    private var state = "Idle"
    private val audio by lazy { requireNotNull(getSystemService(AudioManager::class.java)) }
    private val focus = AudioManager.OnAudioFocusChangeListener {}
    private var holding = false
    private val release = Runnable {
        @Suppress("DEPRECATION")
        if (holding) audio.abandonAudioFocus(focus)
        holding = false
    }
    private val fallback = Runnable { if (lifecycle.giveUpTalk()) open(true) }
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

    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_SCREEN_OFF) {
                lifecycle.cancelTap()
                overlay?.visibility = View.GONE
                voice.stop()
                if (state == "Listening") {
                    mute?.invoke()
                    event?.invoke("stop")
                }
            } else refresh()
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        if (current !== this) {
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_OFF)
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_USER_PRESENT)
            }
            if (Build.VERSION.SDK_INT >= 33) registerReceiver(screen, filter, RECEIVER_NOT_EXPORTED)
            else registerReceiver(screen, filter)
            current = this
        }
        // Restore from native preferences even when Expo hasn't started.
        show(prefs.getBoolean("enabled", false))
    }

    fun takeTap(focused: Boolean) =
        lifecycle.takeTap(SystemClock.elapsedRealtime(), focused, unlocked)

    fun takeTalk() = lifecycle.takeTalk(SystemClock.elapsedRealtime(), unlocked)

    /** Bring Saathi forward, and start listening there when asked. */
    fun open(listen: Boolean) {
        if (!unlocked) return
        val intent = packageManager.getLaunchIntentForPackage(packageName) ?: return
        if (listen) lifecycle.tap(SystemClock.elapsedRealtime())
        try {
            startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
            if (listen) event?.invoke("listen")
        } catch (_: Exception) {
            lifecycle.cancelTap()
            status("Error")
        }
    }

    // Listen without leaving the current app. Pause its sound so it is not heard as speech.
    private fun talk() {
        val allowed =
            checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val send = event
        if (!allowed || send == null || !lifecycle.canTalk()) return open(true)
        @Suppress("DEPRECATION")
        audio.requestAudioFocus(focus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        holding = true
        lifecycle.talk(SystemClock.elapsedRealtime())
        send("talk")
        main.removeCallbacks(fallback)
        main.postDelayed(fallback, 1500)
        main.removeCallbacks(release)
        main.postDelayed(release, 3000)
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

    // Some Android versions omit this for bound services. The Expo host also
    // handles activity destruction, and process rebinds use the saved preference.
    override fun onTaskRemoved(rootIntent: Intent?) {
        taskClosed()
        event?.invoke("stop")
        super.onTaskRemoved(rootIntent)
    }

    private fun disconnect() {
        if (current !== this) return
        current = null
        unregisterReceiver(screen)
        lifecycle.cancelTap()
        main.removeCallbacks(fallback)
        main.removeCallbacks(release)
        release.run()
        mute?.invoke()
        hide()
        voice.close()
        state = "Idle"
    }

    override fun onUnbind(intent: Intent): Boolean {
        disconnect()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        disconnect()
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
        // The reply starts just after a task completes, so wait before other audio resumes.
        if (holding) {
            main.removeCallbacks(release)
            if (!busy) main.postDelayed(release, 1500)
        }
    }

    fun refresh() {
        val view = overlay ?: return
        val visible = lifecycle.visible(prefs.getBoolean("enabled", false), unlocked)
        if (visible && view.visibility != View.VISIBLE) badge?.pop()
        view.visibility = if (visible) View.VISIBLE else View.GONE
    }

    fun show(enabled: Boolean) {
        hide()
        prefs.edit().putBoolean("enabled", enabled).apply()
        if (!enabled) {
            lifecycle.cancelTap()
            return
        }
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
            lifecycle.cancelTap()
            voice.stop()
            mute?.invoke()
            event?.invoke("stop")
            status("Idle")
            expand(false)
        }
        mic.setOnClickListener {
            expand(false)
            if (busy) stopSession()
            else if (unlocked) talk()
        }
        button("Read aloud") {
            expand(false)
            if (assist("read_screen", prefs.getString("lang", "en-IN")!!) != "Requested")
                status("Error")
        }
        button("Open Saathi") { expand(false); open(false) }
        button("Stop") { stopSession() }
        button("Minimize") { expand(false) }
        button("Hide notch") { stopSession(); show(false) }
        expand(false)
        mic.setOnLongClickListener { expand(true); true }
        layout.visibility = View.GONE
        wm.addView(layout, params)
        overlay = layout
        refresh()
    }

    /**
     * Press Install for one named app in the Play Store. Called only after the user agrees.
     * Returns the app name shown on screen, or an empty string when nothing was pressed.
     */
    fun install(name: String): String {
        if (!unlocked) return ""
        val store = Actions.apps.getValue("playstore")
        val root = rootInActiveWindow ?: return ""
        if (root.packageName?.toString() != store) return ""
        val nodes = mutableListOf<AccessibilityNodeInfo>()
        val items = mutableListOf<Store.Item>()
        fun visit(n: AccessibilityNodeInfo, parent: Int, depth: Int): Boolean {
            // A password box means Google is asking for something private.
            if (n.isPassword || depth > 60 || nodes.size >= 1500) return false
            val at = nodes.size
            nodes += n
            val label =
                if (!n.isVisibleToUser || n.isEditable) ""
                else (n.text ?: n.contentDescription)?.toString().orEmpty().take(500)
            items += Store.Item(label, parent)
            for (i in 0 until n.childCount) {
                val child = n.getChild(i) ?: continue
                if (!visit(child, at, depth + 1)) return false
            }
            return true
        }
        if (!visit(root, -1, 0)) return ""
        val match = Store.find(items, name) ?: return ""
        // The label can sit inside the button. Only climb while nothing else is inside.
        var at = match.button
        while (at >= 0) {
            val n = nodes[at]
            if (n.isClickable && n.isEnabled)
                return if (n.performAction(AccessibilityNodeInfo.ACTION_CLICK)) match.name else ""
            at = items[at].parent
            if (at < 0 || nodes[at].childCount > 1) return ""
        }
        return ""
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
