package dev.saathi.core

import org.junit.Assert.*
import org.junit.Test

class ActionsTest {
    @Test
    fun appNames() {
        val names = listOf("Google Pay", "WhatsApp", "Instagram", "Google", "X", "Paytm")
        assertEquals(1, Actions.match(names, "whats app"))
        assertEquals(2, Actions.match(names, "insta"))
        assertEquals(3, Actions.match(names, "google"))
        assertEquals(-1, Actions.match(names, "x"))
        assertEquals(-1, Actions.match(names, "tm"))
        assertEquals(-1, Actions.match(names, "telegram"))
    }

    @Test
    fun numbers() {
        assertEquals("+919876543210", Actions.phone("+91 98765-43210"))
        listOf("*123#", "tel:123456789", "1234567,123", "98765432;9").forEach {
            assertThrows(IllegalArgumentException::class.java) { Actions.phone(it) }
        }
    }
}
