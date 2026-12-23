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
    fun listeningOverAnotherAppNeedsOneFreshTap() {
        val n = NotchLifecycle()
        assertFalse(n.canTalk())
        n.foreground(true)
        assertFalse(n.canTalk())
        n.foreground(false)
        assertTrue(n.canTalk())
        assertFalse(n.takeTalk(100, unlocked = true))
        n.talk(100)
        assertTrue(n.takeTalk(200, unlocked = true))
        assertFalse(n.takeTalk(201, unlocked = true))
        n.talk(300)
        assertFalse(n.takeTalk(301, unlocked = false))
        n.talk(400)
        assertFalse(n.takeTalk(5400, unlocked = true))
        n.talk(6000)
        n.cancelTap()
        assertFalse(n.takeTalk(6001, unlocked = true))
        n.talk(7000)
        assertTrue(n.giveUpTalk())
        assertFalse(n.giveUpTalk())
        assertFalse(n.takeTalk(7001, unlocked = true))
        n.talk(8000)
        n.taskClosed()
        assertFalse(n.takeTalk(8001, unlocked = true))
        assertFalse(n.canTalk())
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
