package dev.saathi.core

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.view.accessibility.*

/**
 * Optional. Presses Install for a named app after the user agrees, and reads, scrolls or goes
 * back on request. The floating button and the microphone do not need this service.
 */
class AssistService : AccessibilityService() {
    companion object {
        @Volatile var current: AssistService? = null
            private set
    }

    private val lock by lazy { requireNotNull(getSystemService(KeyguardManager::class.java)) }
    private val voice by lazy { Speech(applicationContext) }
    private var foreground = ""

    override fun onServiceConnected() {
        super.onServiceConnected()
        current = this
    }

    override fun onAccessibilityEvent(e: AccessibilityEvent?) {
        if (e?.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            foreground = e.packageName?.toString().orEmpty()
            if (foreground !in Actions.apps.values) voice.stop()
        }
    }

    override fun onInterrupt() = voice.stop()

    private fun disconnect() {
        if (current !== this) return
        current = null
        voice.close()
    }

    override fun onUnbind(intent: android.content.Intent): Boolean {
        disconnect()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        disconnect()
        super.onDestroy()
    }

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

    /**
     * Press Install for one named app in the Play Store. Called only after the user agrees.
     * Returns the app name shown on screen, or an empty string when nothing was pressed.
     */
    fun install(name: String): String {
        if (lock.isKeyguardLocked) return ""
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
                    voice.speak(text, lang, 1f)
                    true
                }
                else -> false
            }
        return if (ok) "Requested" else "Unavailable"
    }
}
