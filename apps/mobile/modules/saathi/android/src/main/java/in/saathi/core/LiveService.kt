package dev.saathi.core

import android.app.*
import android.content.*
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.AudioManager
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.*
import android.util.Base64
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.io.ByteArrayOutputStream

/** Short, explicitly shared sessions only. No persisted frames or automatic restarts. */
class LiveService : Service() {
    companion object {
        const val REQUEST = 7320
        private const val ID = 5732
        private const val STOP = "dev.saathi.END_LIVE"
        private const val CHANNEL = "live_voice"
        @Volatile var current: LiveService? = null
            private set
        @Volatile var event: ((Map<String, Any>) -> Unit)? = null
        private fun tell(action: String, text: String = "", language: String = "", overlap: Boolean = false) {
            event?.invoke(mapOf("action" to action, "text" to text, "language" to language, "overlap" to overlap))
        }

        /** Voice can start behind another app after a tap on the notch. Images need Saathi in front. */
        fun request(a: Context, endpoint: String, token: String, language: String, mode: String) {
            check(mode in setOf("voice", "app", "screen"))
            check(Build.VERSION.SDK_INT >= (if (mode == "voice") 30 else 34) && current == null)
            check(mode == "voice" || a is Activity && !a.isFinishing)
            check(a.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED)
            check(endpoint.startsWith("https://") && token.length >= 32)
            check(NotificationManagerCompat.from(a).areNotificationsEnabled())
            val nm = requireNotNull(a.getSystemService(NotificationManager::class.java))
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Live sharing", NotificationManager.IMPORTANCE_LOW))
            check(nm.getNotificationChannel(CHANNEL).importance != NotificationManager.IMPORTANCE_NONE)
            ContextCompat.startForegroundService(a, Intent(a, LiveService::class.java)
                .putExtra("endpoint", endpoint).putExtra("token", token)
                .putExtra("language", language).putExtra("mode", mode))
            if (mode == "voice") return
            try {
                val manager = requireNotNull(a.getSystemService(MediaProjectionManager::class.java))
                (a as Activity).startActivityForResult(manager.createScreenCaptureIntent(), REQUEST)
            } catch (e: RuntimeException) {
                a.stopService(Intent(a, LiveService::class.java))
                throw e
            }
        }
    }

    private val handler = Handler(Looper.getMainLooper())
    private val captureThread = HandlerThread("SaathiProjection")
    private var projection: MediaProjection? = null
    private var display: VirtualDisplay? = null
    private var reader: ImageReader? = null
    private var voice: LiveVoice? = null
    private var mode = ""
    private var launch: PendingIntent? = null
    private var language = ""
    var paused = false
        private set
    private val audio by lazy { requireNotNull(getSystemService(AudioManager::class.java)) }
    // Another app's sound could be mistaken for the user, so stop listening while it plays.
    private val focus = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_GAIN -> pause(false)
            AudioManager.AUDIOFOCUS_LOSS, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> pause(true)
        }
    }

    private fun pause(on: Boolean) {
        if (stopped || voice == null || paused == on) return
        paused = on
        voice?.pause(on)
        listening = !on
        if (on) {
            tell("paused")
            NotchService.live("Paused")
            status("Paused while other sound plays. Tap the Saathi button to talk.")
        } else showListening()
    }

    /** The user tapped the notch while paused. Pause the other sound and listen again. */
    fun resume() {
        if (takeFocus()) pause(false)
    }

    @Suppress("DEPRECATION")
    private fun takeFocus() = audio.requestAudioFocus(focus, AudioManager.STREAM_MUSIC,
        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED

    private var endpoint = ""
    private var token = ""
    @Volatile var listening = false
        private set
    private val keyguard by lazy { requireNotNull(getSystemService(KeyguardManager::class.java)) }
    private val power by lazy { requireNotNull(getSystemService(PowerManager::class.java)) }
    private val unlocked get() = power.isInteractive && !keyguard.isKeyguardLocked && !keyguard.isDeviceLocked
    private var verified = false
    private var hidden = false

    // Voice remains connected when the shared app is hidden. In single-app
    // mode a whole-display grant must never activate image uploads.
    fun checkSelection() {
        if (stopped || projection == null) return
        if (mode == "app" && NotchService.inside && hidden && unlocked) verified = true
        val capture = !hidden && !NotchService.inside && unlocked && (mode == "screen" || verified)
        if (capture != visible) {
            visible = capture
            version++
            latest = null
        }
        if (listening) showListening()
    }

    @Volatile private var visible = false
    @Volatile private var version = 0
    @Volatile private var latest: Pair<Int, ByteArray>? = null
    @Volatile private var stopped = false
    private var lastSample = 0L
    private val timeout = Runnable { end() }
    private val locked = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) { end() }
    }

    override fun onCreate() {
        super.onCreate()
        current = this
        ContextCompat.registerReceiver(this, locked, IntentFilter(Intent.ACTION_SCREEN_OFF), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun onBind(intent: Intent?) = null

    private fun notification(message: String): Notification {
        val stop = PendingIntent.getService(this, 0, Intent(this, LiveService::class.java).setAction(STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Saathi · Live session")
            .setContentText(message)
            .setContentIntent(PendingIntent.getActivity(this, 0, requireNotNull(packageManager.getLaunchIntentForPackage(packageName)), PendingIntent.FLAG_IMMUTABLE))
            .setOnlyAlertOnce(true).setOngoing(true)
            .addAction(android.R.drawable.ic_delete, "Stop session", stop)
        launch?.let { builder.addAction(android.R.drawable.ic_menu_view, "Open request", it) }
        return builder.build()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (Build.VERSION.SDK_INT < 30 || intent == null || intent.action == STOP || !unlocked) {
            end()
            return START_NOT_STICKY
        }
        mode = intent.getStringExtra("mode").orEmpty()
        endpoint = intent.getStringExtra("endpoint").orEmpty()
        token = intent.getStringExtra("token").orEmpty()
        language = intent.getStringExtra("language").orEmpty()
        try {
            startForeground(ID, notification(if (mode == "voice") "Starting voice…" else "Choose what to share in Android."),
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            if (mode == "voice") startSession() else handler.postDelayed(timeout, 60000L)
        } catch (_: RuntimeException) { end() }
        return START_NOT_STICKY
    }

    fun begin(data: Intent) {
        if (stopped || Build.VERSION.SDK_INT < 34 || projection != null) return
        try {
            startForeground(ID, notification("Starting voice…"),
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
            val p = requireNotNull(getSystemService(MediaProjectionManager::class.java)).getMediaProjection(Activity.RESULT_OK, data)
            projection = requireNotNull(p)
            p.registerCallback(object : MediaProjection.Callback() {
                override fun onStop() { end() }
                override fun onCapturedContentVisibilityChanged(isVisible: Boolean) {
                    if (stopped) return
                    hidden = !isVisible
                    checkSelection()
                }
            }, handler)
            captureThread.start()
            val metrics = requireNotNull(getSystemService(WindowManager::class.java)).maximumWindowMetrics.bounds
            val scale = 768.0 / maxOf(metrics.width(), metrics.height())
            val w = (metrics.width() * scale).toInt().coerceAtLeast(1)
            val h = (metrics.height() * scale).toInt().coerceAtLeast(1)
            val images = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2)
            reader = images
            images.setOnImageAvailableListener({ source ->
                val epoch = version
                try {
                    source.acquireLatestImage()?.use { image ->
                        val now = SystemClock.elapsedRealtime()
                        if (!visible || NotchService.inside || stopped || now - lastSample < 180) return@use
                        lastSample = now
                        val plane = image.planes[0]
                        val padded = Bitmap.createBitmap(plane.rowStride / plane.pixelStride, h, Bitmap.Config.ARGB_8888)
                        padded.copyPixelsFromBuffer(plane.buffer)
                        val frame = Bitmap.createBitmap(padded, 0, 0, w, h)
                        val output = ByteArrayOutputStream()
                        frame.compress(Bitmap.CompressFormat.JPEG, 68, output)
                        if (frame !== padded) frame.recycle()
                        padded.recycle()
                        if (visible && !stopped && version == epoch && output.size() <= 256 * 1024) {
                            latest = epoch to output.toByteArray()
                        }
                    }
                } catch (_: RuntimeException) { latest = null }
            }, Handler(captureThread.looper))
            display = requireNotNull(p.createVirtualDisplay("Saathi shared app", w, h,
                resources.displayMetrics.densityDpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                images.surface, null, handler))
            checkSelection()
            startSession()
        } catch (_: Exception) { end() }
    }

    fun encodedFrame(): String? {
        val snapshot = latest ?: return null
        if (!listening || stopped || !visible || NotchService.inside || !unlocked || snapshot.first != version) return null
        val encoded = Base64.encodeToString(snapshot.second, Base64.NO_WRAP)
        return encoded.takeIf { visible && version == snapshot.first && listening && !NotchService.inside && unlocked }
    }

    private fun status(label: String) {
        getSystemService(NotificationManager::class.java)?.notify(ID, notification(label))
    }

    private fun startSession() {
        handler.removeCallbacks(timeout)
        handler.postDelayed(timeout, 600000L)
        connect()
    }

    fun offerLaunch(intent: Intent) {
        launch?.cancel()
        launch = PendingIntent.getActivity(this, 5733, intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_CANCEL_CURRENT)
        showListening()
    }

    private fun showListening() {
        val state = when {
            visible && mode == "screen" -> "Screen"
            visible -> "App"
            else -> "Listening"
        }
        NotchService.live(state)
        val label = when {
            launch != null -> "Voice on · Tap Open request below."
            visible && mode == "screen" -> "Voice on · Full screen shared with requests"
            visible -> "Voice on · One app shared with requests"
            mode == "app" && !verified -> "Voice on · Return to Saathi once to enable app images."
            else -> "Voice on · No screen images"
        }
        status(label)
        tell("live", state)
    }

    private fun connect() {
        NotchService.live("Connecting")
        tell("connecting")
        takeFocus()
        voice = LiveVoice(endpoint, token, language, ::onVoice).also { it.start() }
    }

    private fun onVoice(action: String, text: String, language: String, overlap: Boolean) {
        if (stopped) return
        if (!unlocked) return end()
        when (action) {
            "live" -> if (!paused) {
                listening = true
                showListening()
            }
            // Android would not share the microphone here. Saathi's own screen can ask for it.
            "blocked" -> {
                val inside = NotchService.inside
                if (inside) tell("speechError")
                end()
                if (!inside) NotchService.openAssistant()
            }
            "fatal", "speechError" -> {
                tell("speechError", text)
                end()
            }
            else -> {
                if (action == "transcript" && launch != null) {
                    launch?.cancel()
                    launch = null
                    showListening()
                }
                if (listening) tell(action, text, language, overlap)
            }
        }
    }

    fun end() {
        if (stopped) return
        stopped = true
        visible = false
        version++
        latest = null
        handler.removeCallbacksAndMessages(null)
        listening = false
        voice?.stop()
        voice = null
        token = ""
        launch?.cancel()
        launch = null
        NotchService.live("Idle")
        display?.release()
        reader?.close()
        captureThread.quitSafely()
        projection?.stop()
        projection = null
        current = null
        @Suppress("DEPRECATION")
        audio.abandonAudioFocus(focus)
        tell("ended")
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        end()
        unregisterReceiver(locked)
        super.onDestroy()
    }
}
