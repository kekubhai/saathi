package dev.saathi.core

import org.junit.Assert.*
import org.junit.Test

class ActionsTest {
    @Test
    fun numbers() {
        assertEquals("+919876543210", Actions.phone("+91 98765-43210"))
        listOf("*123#", "tel:123456789", "1234567,123", "98765432;9").forEach {
            assertThrows(IllegalArgumentException::class.java) { Actions.phone(it) }
        }
    }
}
