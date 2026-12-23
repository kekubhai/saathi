package dev.saathi.core

/** The Android task, accessibility binding and saved opt-in have independent lifetimes. */
internal class NotchLifecycle {
    @Volatile private var inApp = false
    @Volatile private var taskAlive = false
    private var tappedAt: Long? = null
    private var talkAt: Long? = null

    fun foreground(active: Boolean) {
        inApp = active
        if (active) taskAlive = true
    }

    @Synchronized
    fun taskClosed() {
        taskAlive = false
        inApp = false
        tappedAt = null
        talkAt = null
    }

    fun appStatus(phase: String) = if (taskAlive) phase else "Idle"

    fun visible(enabled: Boolean, unlocked: Boolean) = enabled && unlocked && !inApp

    @Synchronized
    fun tap(now: Long) { tappedAt = now }

    @Synchronized
    fun cancelTap() {
        tappedAt = null
        talkAt = null
    }

    /** Saathi is still running behind another app, so it can listen without opening. */
    fun canTalk() = taskAlive && !inApp

    @Synchronized
    fun talk(now: Long) { talkAt = now }

    /** True once if a tap is still waiting, so the caller can open Saathi instead. */
    @Synchronized
    fun giveUpTalk(): Boolean {
        val waiting = talkAt != null
        talkAt = null
        return waiting
    }

    // Outside Saathi, one tap on the notch allows the microphone once.
    @Synchronized
    fun takeTalk(now: Long, unlocked: Boolean): Boolean {
        val tap = talkAt ?: return false
        talkAt = null
        return unlocked && !inApp && now - tap in 0L until 5000L
    }

    // Never replay an old tap after a lock, unrelated launch or slow cold start.
    @Synchronized
    fun takeTap(now: Long, focused: Boolean, unlocked: Boolean): Boolean {
        val tap = tappedAt ?: return false
        if (!unlocked || now - tap !in 0L until 5000L) {
            tappedAt = null
            return false
        }
        if (!focused) return false
        tappedAt = null
        return true
    }
}
