package dev.saathi.core

import android.app.*
import android.content.*
import android.graphics.PixelFormat
import android.os.*
import android.provider.Settings
import android.view.*
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/** A button over other apps, turned on by the user. The microphone starts only after a tap. */
class NotchService : Service() {
    companion object {
        private const val CHANNEL = "voice_shortcut"
        private const val STOP = "dev.saathi.STOP_NOTCH"
        private val main = Handler(Looper.getMainLooper())
        private val lifecycle = NotchLifecycle()
        /** Asks JavaScript to start listening without opening Saathi. */
        @Volatile var event: (() -> Unit)? = null
        private val fallback = Runnable { if (lifecycle.giveUpTalk()) openAssistant() }
        @Volatile private var current: NotchService? = null

        fun allowed(c: Context) = Build.VERSION.SDK_INT >= 26 && Settings.canDrawOverlays(c)
        private var state = "Idle"
        // Never put model text or contact details in the overlay.
        private var cue: String? = null
        private val clearCue = Runnable {
            cue = null
            current?.pill?.update(state, state != "Idle")
        }
        fun guide(code: String) {
            main.removeCallbacks(clearCue)
            cue = when (code) {
                "send" -> "Tap Send"
                "call" -> "Tap Call"
                "install" -> "Say yes to install"
                "store" -> "Check listing"
                "contact" -> "Choose contact"
                "permission" -> "Allow Contacts"
                "body" -> "Say message"
                "choice" -> "Choose a place"
                "destination" -> "Say a place"
                "confirm" -> "Say yes or no"
                "question" -> "Your turn"
                "ride" -> "Review ride"
                "save" -> "Review & save"
                "notification" -> "Open notification"
                "error" -> "Try again"
                else -> null
            }
            current?.pill?.update(state, state != "Idle", cue)
            if (cue != null) main.postDelayed(clearCue, 18000L)
        }
        fun live(label: String) {
            state = label
            if (label == "Idle" || label == "Connecting") guide("")
            else current?.pill?.update(label, true, cue)
        }
        /** What Saathi is doing during a live session. */
        fun activity(phase: String) {
            val live = LiveService.current ?: return
            if (!live.listening) return
            val busy = phase in setOf("Thinking", "Performing", "Speaking")
            current?.pill?.update(if (busy) phase else state, true, cue)
        }
        fun running() = current != null

        /** The notch was tapped within five seconds, so voice may start behind another app. */
        fun takeTalk(): Boolean {
            val service = current ?: return false
            return lifecycle.takeTalk(SystemClock.elapsedRealtime(), service.unlocked && allowed(service))
        }

        /** Voice cannot start here, so do not make the user wait for the fallback. */
        fun openNow() {
            main.removeCallbacks(fallback)
            fallback.run()
        }

        fun openAssistant() {
            current?.launchAssistant()
        }

        fun setEnabled(c: Context, on: Boolean, reduce: Boolean) {
            val intent = Intent(c, NotchService::class.java)
            if (!on) {
                lifecycle.cancelTap()
                c.stopService(intent)
                return
            }
            check(allowed(c) && NotificationManagerCompat.from(c).areNotificationsEnabled())
            val nm = requireNotNull(c.getSystemService(NotificationManager::class.java))
            if (Build.VERSION.SDK_INT >= 26) {
                nm.createNotificationChannel(NotificationChannel(CHANNEL, "Voice notch", NotificationManager.IMPORTANCE_LOW))
                check(nm.getNotificationChannel(CHANNEL).importance != NotificationManager.IMPORTANCE_NONE)
            }
            ContextCompat.startForegroundService(c, intent.putExtra("reduce", reduce))
        }

        @Volatile var inside = false
            private set
        fun foreground(active: Boolean) {
            inside = active
            main.post { LiveService.current?.checkSelection() }
            lifecycle.foreground(active)
            main.post { current?.refresh() }
        }

        fun taskClosed() {
            inside = false
            lifecycle.taskClosed()
            main.post { current?.refresh() }
        }

        fun takeTap(focused: Boolean): Boolean {
            val service = current ?: return false
            return lifecycle.takeTap(SystemClock.elapsedRealtime(), focused, service.unlocked && allowed(service))
        }
    }

    private val wm by lazy { requireNotNull(getSystemService(WindowManager::class.java)) }
    private val lock by lazy { requireNotNull(getSystemService(KeyguardManager::class.java)) }
    private val power by lazy { requireNotNull(getSystemService(PowerManager::class.java)) }
    private val unlocked get() = power.isInteractive && !lock.isKeyguardLocked && !lock.isDeviceLocked
    private var pill: VoicePill? = null
    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_SCREEN_OFF) {
                lifecycle.cancelTap()
                pill?.visibility = View.GONE
            } else refresh()
        }
    }

    override fun onCreate() {
        super.onCreate()
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_USER_PRESENT)
        }
        ContextCompat.registerReceiver(this, screen, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent == null || intent.action == STOP || !allowed(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        val stop = PendingIntent.getService(this, 0, Intent(this, NotchService::class.java).setAction(STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Saathi voice notch is on")
            .setContentText("Tap to talk, tap again to stop. Hold to hide.")
            .setOngoing(true)
            .addAction(android.R.drawable.ic_delete, "Stop", stop)
            .build()
        try {
            startForeground(5731, notification)
            if (pill == null && Build.VERSION.SDK_INT >= 26) {
                val button = VoicePill(this).apply {
                    visibility = View.GONE
                    update(state, state != "Idle", cue)
                    contentDescription = "Saathi. Tap to talk, hold to hide."
                    setOnLongClickListener { LiveService.current?.end(); stopSelf(); true }
                    setOnClickListener { tapped() }
                }
                val params = WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                    PixelFormat.TRANSLUCENT
                ).apply {
                    gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
                    y = (resources.displayMetrics.density * 6).toInt()
                }
                wm.addView(button, params)
                pill = button
            }
            pill?.reduceMotion = intent.getBooleanExtra("reduce", false)
            current = this
            refresh()
        } catch (_: RuntimeException) {
            stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun tapped() {
        LiveService.current?.let {
            if (it.paused) it.resume() else it.end()
            return
        }
        val ask = event
        if (!unlocked || !allowed(this)) return
        if (ask == null || !lifecycle.canTalk()) return launchAssistant()
        lifecycle.talk(SystemClock.elapsedRealtime())
        ask()
        main.removeCallbacks(fallback)
        main.postDelayed(fallback, 1500)
    }

    private fun launchAssistant() {
        if (!unlocked || !allowed(this)) return
        val launch = packageManager.getLaunchIntentForPackage(packageName) ?: return
        lifecycle.tap(SystemClock.elapsedRealtime())
        try {
            startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
        } catch (_: RuntimeException) {
            lifecycle.cancelTap()
            pill?.update("Error", false)
        }
    }

    private fun refresh() {
        if (!allowed(this) || !NotificationManagerCompat.from(this).areNotificationsEnabled()) {
            stopSelf()
            return
        }
        val button = pill ?: return
        val visible = lifecycle.visible(true, unlocked)
        if (visible && button.visibility != View.VISIBLE) button.pop()
        button.visibility = if (visible) View.VISIBLE else View.GONE
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        taskClosed()
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        current = null
        lifecycle.cancelTap()
        unregisterReceiver(screen)
        pill?.let { if (it.isAttachedToWindow) wm.removeViewImmediate(it) }
        pill = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }
}
