package dev.saathi.core

import android.content.Context
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class MigrationTest {
    @Test
    fun preservesReminder() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val name = "migration-test.db"
        context.deleteDatabase(name)
        fun open() =
            Room.databaseBuilder(context, Memory::class.java, name)
                .addMigrations(Memory.migration)
                .build()
        val item = Reminder("one", "Medicine", 100, "once", "scheduled")
        val db = open()
        db.records().insert(item)
        assertEquals(-1L, db.records().insert(item))
        db.close()
        context.openOrCreateDatabase(name, Context.MODE_PRIVATE, null).use {
            it.execSQL("DROP TABLE UserPreference")
            it.execSQL("DROP TABLE room_master_table")
            it.version = 1
        }
        val migrated = open()
        assertEquals(item, migrated.records().reminder("one"))
        assertTrue(migrated.records().prefs().isEmpty())
        migrated.close()
        context.deleteDatabase(name)
    }
}
