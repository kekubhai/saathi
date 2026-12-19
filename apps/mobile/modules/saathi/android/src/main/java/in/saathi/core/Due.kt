package dev.saathi.core

import android.app.*
import android.content.*
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.*
import java.util.concurrent.TimeUnit

class Due : BroadcastReceiver() {
    companion object {
        fun allowed(c: Context): Boolean {
            if (Build.VERSION.SDK_INT >= 26) {
                val m = requireNotNull(c.getSystemService(NotificationManager::class.java))
                m.createNotificationChannel(
                    NotificationChannel("due", "Reminders", NotificationManager.IMPORTANCE_HIGH)
                )
                if (
                    m.getNotificationChannel("due").importance ==
                        NotificationManager.IMPORTANCE_NONE
                )
                    return false
            }
            return NotificationManagerCompat.from(c).areNotificationsEnabled()
        }

        private fun alarm(c: Context, id: String) =
            PendingIntent.getBroadcast(
                c,
                0,
                Intent(c, Due::class.java).setData(Uri.fromParts("reminder", id, null)),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )

        fun schedule(c: Context, r: Reminder) {
            requireNotNull(c.getSystemService(AlarmManager::class.java))
                .setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, r.scheduledAt, alarm(c, r.id))
            val work =
                OneTimeWorkRequestBuilder<CheckDue>()
                    .setInitialDelay(
                        maxOf(0L, r.scheduledAt - System.currentTimeMillis() + 60000),
                        TimeUnit.MILLISECONDS,
                    )
                    .setInputData(workDataOf("id" to r.id))
                    .build()
            WorkManager.getInstance(c).enqueueUniqueWork(r.id, ExistingWorkPolicy.REPLACE, work)
        }

        fun cancel(c: Context, id: String) {
            c.getSystemService(AlarmManager::class.java)?.cancel(alarm(c, id))
            WorkManager.getInstance(c).cancelUniqueWork(id)
            c.getSystemService(NotificationManager::class.java)?.cancel(id, 1)
        }

        @Synchronized
        fun fire(c: Context, id: String) {
            val d = Memory.get(c).records()
            val r = d.reminder(id) ?: return
            val now = System.currentTimeMillis()
            if (r.status != "scheduled" || r.scheduledAt > now) return
            if (!allowed(c)) {
                d.update(r.copy(status = "blocked"))
                return
            }
            val launch = c.packageManager.getLaunchIntentForPackage(c.packageName) ?: return
            val note =
                NotificationCompat.Builder(c, "due")
                    .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                    .setContentTitle(r.title)
                    .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                    .setAutoCancel(true)
                    .setContentIntent(
                        PendingIntent.getActivity(c, 0, launch, PendingIntent.FLAG_IMMUTABLE)
                    )
                    .build()
            requireNotNull(c.getSystemService(NotificationManager::class.java)).notify(id, 1, note)
            if (r.recurrence == "daily") {
                val next =
                    r.copy(
                        scheduledAt =
                            r.scheduledAt + ((now - r.scheduledAt) / 86400000 + 1) * 86400000
                    )
                d.update(next)
                schedule(c, next)
            } else d.update(r.copy(status = "completed"))
        }
    }

    override fun onReceive(c: Context, i: Intent) {
        val pending = goAsync()
        Thread {
                try {
                    if (i.action == Intent.ACTION_BOOT_COMPLETED)
                        Memory.get(c)
                            .records()
                            .reminders()
                            .filter { it.status == "scheduled" }
                            .forEach { schedule(c, it) }
                    else i.data?.schemeSpecificPart?.let { fire(c, it) }
                } finally {
                    pending.finish()
                }
            }
            .start()
    }
}

class CheckDue(c: Context, p: WorkerParameters) : Worker(c, p) {
    override fun doWork(): Result {
        Due.fire(applicationContext, inputData.getString("id") ?: return Result.failure())
        return Result.success()
    }
}
