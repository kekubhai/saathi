package dev.saathi.core

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.widget.TextView
import androidx.dynamicanimation.animation.DynamicAnimation
import androidx.dynamicanimation.animation.SpringAnimation
import androidx.dynamicanimation.animation.SpringForce

/** Only local state, never transcripts, is visible over other apps. */
class VoicePill(context: Context) : TextView(context) {
    private val density = resources.displayMetrics.density
    private fun dp(n: Int) = (n * density).toInt()
    private val ink = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.ROUND }
    private val bounce = SpringAnimation(this, DynamicAnimation.SCALE_X, 1f).apply {
        spring.stiffness = SpringForce.STIFFNESS_MEDIUM
        spring.dampingRatio = 0.78f
        addUpdateListener { _, value, _ -> scaleY = value }
    }
    private var accent = 0xff80e9b9.toInt()
    private var busy = false
    var reduceMotion = false

    init {
        minHeight = dp(48)
        maxWidth = (resources.displayMetrics.widthPixels * .84f).toInt()
        setPadding(dp(58), dp(7), dp(52), dp(7))
        gravity = Gravity.CENTER
        textSize = 16f
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        setTextColor(0xfff7fff9.toInt())
        background = GradientDrawable().apply {
            cornerRadius = dp(40).toFloat()
            setColor(0xff0b1512.toInt())
            setStroke(dp(1), 0xff294138.toInt())
        }
        elevation = dp(4).toFloat()
    }

    fun pop() {
        if (reduceMotion || (android.os.Build.VERSION.SDK_INT >= 26 &&
            !android.animation.ValueAnimator.areAnimatorsEnabled())) return
        bounce.cancel()
        bounce.setStartValue(0.86f).start()
    }

    fun update(state: String, active: Boolean, cue: String? = null) {
        busy = active
        accent = when (state) {
            "Listening" -> 0xffffbd72.toInt()
            "Speaking" -> 0xffbfb5ff.toInt()
            "Error" -> 0xffff9c87.toInt()
            else -> 0xff80e9b9.toInt()
        }
        val status = when (state) {
            "Screen" -> "Mic + screen"
            "App" -> "Mic + app"
            "Performing" -> "Acting"
            "Connecting", "Paused", "Listening", "Thinking", "Observing", "Speaking" -> state
            "Error" -> "Try again"
            "Confirm" -> "Review"
            else -> "Saathi"
        }
        text = if (cue == null) status else if (active) "$status · $cue" else cue
        if (cue != null) accent = 0xffffbd72.toInt()
        val hint = if (busy) "Stop session" else "Tap to talk"
        contentDescription = "Saathi · $text. $hint, hold for options"
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        canvas.save()
        canvas.translate(0f, height / 2f)
        canvas.scale(density, density)
        ink.color = accent
        ink.style = Paint.Style.FILL
        ink.strokeWidth = 3f
        intArrayOf(3, 7, 10, 5, 8, 3).forEachIndexed { i, h ->
            val x = 18f + 5.5f * i
            canvas.drawLine(x, -h.toFloat(), x, h.toFloat(), ink)
        }
        canvas.translate(width / density - 24f, 0f)
        canvas.drawCircle(0f, 0f, 16f, ink)
        ink.color = 0xff0c251d.toInt()
        if (busy) canvas.drawRoundRect(-6f, -6f, 6f, 6f, 2f, 2f, ink)
        else {
            canvas.drawRoundRect(-3f, -8f, 3f, 2f, 3f, 3f, ink)
            ink.style = Paint.Style.STROKE
            ink.strokeWidth = 1.7f
            canvas.drawArc(-6f, -7f, 6f, 5f, 0f, 180f, false, ink)
            canvas.drawLine(0f, 5f, 0f, 8f, ink)
        }
        canvas.restore()
    }
}
