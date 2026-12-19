package dev.saathi.core

import android.content.Context
import androidx.room.*
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import org.json.JSONObject

@Entity
data class UserProfile(
    @PrimaryKey val id: String,
    val displayName: String,
    val preferredLanguage: String,
    val preferredVoice: String,
    val speechRate: Double,
    val timezone: String,
    val accessibilityPreferences: String,
    val createdAt: Long,
    val updatedAt: Long,
)

@Entity
data class SavedContact(
    @PrimaryKey val relationshipAlias: String,
    val displayName: String,
    val contactReference: String,
    val createdAt: Long,
)

@Entity
data class SavedLocation(
    @PrimaryKey val label: String,
    val address: String,
    val latitude: Double?,
    val longitude: Double?,
)

@Entity
data class Conversation(@PrimaryKey val id: String, val createdAt: Long, val updatedAt: Long)

@Entity
data class Message(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val conversationId: String,
    val role: String,
    val content: String,
    val language: String,
    val timestamp: Long,
)

@Entity
data class Reminder(
    @PrimaryKey val id: String,
    val title: String,
    val scheduledAt: Long,
    val recurrence: String,
    val status: String,
)

@Entity
data class TaskExecution(
    @PrimaryKey val id: String,
    val intent: String,
    val tool: String,
    val status: String,
    val startedAt: Long,
    val completedAt: Long?,
    val errorCode: String?,
)

@Entity
data class UserPreference(@PrimaryKey val key: String, val value: String, val updatedAt: Long)

@Dao
interface Records {
    @Insert(onConflict = OnConflictStrategy.REPLACE) fun save(item: UserPreference)

    @Insert(onConflict = OnConflictStrategy.REPLACE) fun save(item: SavedContact)

    @Insert(onConflict = OnConflictStrategy.REPLACE) fun save(item: SavedLocation)

    @Insert(onConflict = OnConflictStrategy.IGNORE) fun insert(item: Reminder): Long

    @Update fun update(item: Reminder): Int

    @Insert fun add(item: Message)

    @Query("SELECT * FROM UserPreference") fun prefs(): List<UserPreference>

    @Query("SELECT * FROM SavedContact") fun contacts(): List<SavedContact>

    @Query("SELECT * FROM SavedLocation") fun places(): List<SavedLocation>

    @Query("SELECT * FROM Reminder ORDER BY scheduledAt") fun reminders(): List<Reminder>

    @Query("SELECT * FROM Reminder WHERE id=:id") fun reminder(id: String): Reminder?

    @Query("SELECT * FROM Message ORDER BY id DESC LIMIT 60") fun history(): List<Message>

    @Query("DELETE FROM Message WHERE timestamp < :cutoff") fun prune(cutoff: Long)

    @Query("DELETE FROM SavedContact WHERE relationshipAlias=:id") fun removeContact(id: String)

    @Query("DELETE FROM SavedLocation WHERE label=:id") fun removePlace(id: String)

    @Query("DELETE FROM Reminder WHERE id=:id") fun removeReminder(id: String)
}

@Database(
    entities =
        [
            UserProfile::class,
            SavedContact::class,
            SavedLocation::class,
            Conversation::class,
            Message::class,
            Reminder::class,
            TaskExecution::class,
            UserPreference::class,
        ],
    version = 2,
    exportSchema = false,
)
abstract class Memory : RoomDatabase() {
    abstract fun records(): Records

    companion object {
        private var db: Memory? = null
        val migration =
            object : Migration(1, 2) {
                override fun migrate(db: SupportSQLiteDatabase) {
                    db.execSQL(
                        "CREATE TABLE IF NOT EXISTS UserPreference (`key` TEXT NOT NULL PRIMARY KEY, value TEXT NOT NULL, updatedAt INTEGER NOT NULL)"
                    )
                }
            }

        @Synchronized
        fun get(c: Context): Memory =
            db
                ?: Room.databaseBuilder(c.applicationContext, Memory::class.java, "personal.db")
                    .addMigrations(migration)
                    .build()
                    .also { db = it }
    }
}

object Local {
    @Synchronized
    fun run(c: Context, op: String, raw: String): String {
        val db = Memory.get(c)
        val d = db.records()
        val j = JSONObject(raw)
        val id = j.optString("id").trim()
        val value = j.optString("value")
        val now = System.currentTimeMillis()
        val prefs = d.prefs().associate { it.key to it.value }
        when (op) {
            "pref" -> d.save(UserPreference(id, value, now))
            "contact" -> {
                require(id.isNotBlank() && prefs["memory"] != "off")
                d.save(SavedContact(id, j.getString("name"), Actions.phone(value), now))
            }
            "place" -> {
                require(id.isNotBlank() && value.isNotBlank() && prefs["memory"] != "off")
                d.save(SavedLocation(id, value, null, null))
            }
            "forgetContact" -> d.removeContact(id)
            "forgetPlace" -> d.removePlace(id)
            "message" ->
                if (prefs["memory"] != "off" && prefs["history"] == "on")
                    d.add(
                        Message(
                            conversationId = "local",
                            role = id,
                            content = value,
                            language = j.optString("language"),
                            timestamp = now,
                        )
                    )
            "clear" -> d.prune(Long.MAX_VALUE)
            "delete" -> {
                Due.cancel(c, id)
                d.removeReminder(id)
            }
            "wipe" -> {
                d.reminders().forEach { Due.cancel(c, it.id) }
                db.clearAllTables()
                c.getSharedPreferences("bubble", 0).edit().clear().apply()
            }
            "remind",
            "snooze" -> {
                val at = j.getLong("at")
                require(at > now && Due.allowed(c))
                val item =
                    if (op == "snooze")
                        requireNotNull(d.reminder(id)).copy(scheduledAt = at, status = "scheduled")
                    else Reminder(id, value, at, j.optString("repeat", "once"), "scheduled")
                db.runInTransaction {
                    if (op == "snooze") check(d.update(item) == 1) else check(d.insert(item) != -1L)
                    Due.schedule(c, item)
                }
                check(d.reminder(id) == item)
            }
            "list" -> Unit
            else -> error("unknown operation")
        }
        val settings = d.prefs().associate { it.key to it.value }
        d.prune(now - (settings["days"]?.toLongOrNull() ?: 7L).coerceIn(1, 90) * 86400000L)
        return JSONObject()
            .put("prefs", JSONObject(settings))
            .put(
                "contacts",
                org.json.JSONArray(
                    d.contacts().map {
                        JSONObject()
                            .put("id", it.relationshipAlias)
                            .put("name", it.displayName)
                            .put("value", it.contactReference)
                    }
                ),
            )
            .put(
                "places",
                org.json.JSONArray(
                    d.places().map { JSONObject().put("id", it.label).put("value", it.address) }
                ),
            )
            .put(
                "reminders",
                org.json.JSONArray(
                    d.reminders().map {
                        JSONObject()
                            .put("id", it.id)
                            .put("title", it.title)
                            .put("at", it.scheduledAt)
                            .put("repeat", it.recurrence)
                            .put("status", it.status)
                    }
                ),
            )
            .put(
                "history",
                org.json.JSONArray(
                    d.history().map { JSONObject().put("role", it.role).put("text", it.content) }
                ),
            )
            .toString()
    }
}
