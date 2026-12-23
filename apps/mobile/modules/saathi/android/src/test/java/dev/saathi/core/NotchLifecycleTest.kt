package dev.saathi.core

import org.junit.Assert.*
import org.junit.Test

class NotchLifecycleTest {
    @Test
    fun oneNotchAcrossHomeRecentsAndRelaunch() {
        val n = NotchLifecycle()
        n.foreground(true)
        assertFalse(n.visible(enabled = true, unlocked = true))
        n.foreground(false)
        assertTrue(n.visible(enabled = true, unlocked = true))
        assertEquals("Thinking", n.appStatus("Thinking"))
        n.taskClosed()
        assertTrue(n.visible(enabled = true, unlocked = true))
        assertEquals("Idle", n.appStatus("Speaking"))
        n.foreground(true)
        assertFalse(n.visible(enabled = true, unlocked = true))
    }

    @Test
    fun reconnectRespectsTheSavedChoiceAndLock() {
        val n = NotchLifecycle()
        assertFalse(n.visible(enabled = false, unlocked = true))
        assertFalse(n.visible(enabled = true, unlocked = false))
        assertTrue(n.visible(enabled = true, unlocked = true))
        assertFalse(n.takeTap(100, focused = true, unlocked = true))
    }

    @Test
    fun coldStartRequiresOneRecentTapAndWindowFocus() {
        val n = NotchLifecycle()
        n.tap(100)
        assertFalse(n.takeTap(200, focused = false, unlocked = true))
        n.foreground(true)
        assertTrue(n.takeTap(300, focused = true, unlocked = true))
        assertFalse(n.takeTap(301, focused = true, unlocked = true))
    }

    @Test
    fun lockDismissalTimeoutAndHideDiscardPendingVoice() {
        val n = NotchLifecycle()
        n.tap(1)
        assertFalse(n.takeTap(2, focused = true, unlocked = false))
        assertFalse(n.takeTap(3, focused = true, unlocked = true))
        n.tap(4)
        n.taskClosed()
        assertFalse(n.takeTap(5, focused = true, unlocked = true))
        n.tap(6)
        assertFalse(n.takeTap(5006, focused = true, unlocked = true))
        n.tap(6000)
        n.cancelTap()
        assertFalse(n.takeTap(6001, focused = true, unlocked = true))
    }
}
