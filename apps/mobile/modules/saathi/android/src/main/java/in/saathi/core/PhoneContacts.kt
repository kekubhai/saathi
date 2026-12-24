package dev.saathi.core

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.telephony.PhoneNumberUtils
import android.telephony.TelephonyManager
import java.text.Normalizer
import java.util.Locale

/** Query only on the device. Never pick a number just because it was the first row. */
internal object PhoneContacts {
    fun allowed(c: Context) = c.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED

    private val separators = Regex("[^\\p{L}\\p{M}\\p{N}]+")
    private fun tokens(raw: String) = Normalizer.normalize(raw, Normalizer.Form.NFKC)
        .lowercase(Locale.ROOT).split(separators).filter { it.isNotEmpty() }

    fun matches(name: String, query: String): Boolean {
        val parts = tokens(query)
        val label = tokens(name)
        return parts.isNotEmpty() && label.windowed(parts.size).any { it == parts }
    }

    private fun country(c: Context): String {
        val sim = runCatching { c.getSystemService(TelephonyManager::class.java)?.simCountryIso }.getOrNull()
        return sim.orEmpty().ifBlank { Locale.getDefault().country }.uppercase(Locale.ROOT)
    }

    fun international(c: Context, number: String): String? {
        val clean = Actions.phone(number)
        return if (clean.startsWith("+")) clean else PhoneNumberUtils.formatNumberToE164(clean, country(c))
    }

    fun find(c: Context, query: String): List<Map<String, String>> {
        val key = query.trim()
        if (!allowed(c) || key.length !in 2..100 || tokens(key).isEmpty()) return emptyList()
        val rows = linkedMapOf<String, Map<String, String>>()
        val uri = Phone.CONTENT_FILTER_URI.buildUpon().appendPath(key)
            .appendQueryParameter(Phone.SEARCH_DISPLAY_NAME_KEY, "1")
            .appendQueryParameter(Phone.SEARCH_PHONE_NUMBER_KEY, "0").build()
        val columns = arrayOf(Phone.DISPLAY_NAME, Phone.NUMBER, Phone.NORMALIZED_NUMBER)
        c.contentResolver.query(uri, columns, null, null, null)?.use { cursor ->
            while (cursor.moveToNext()) {
                val name = cursor.getString(0) ?: continue
                if (!matches(name, key)) continue
                val raw = cursor.getString(1) ?: continue
                val number = runCatching { Actions.phone(PhoneNumberUtils.stripSeparators(raw)) }.getOrNull() ?: continue
                val value = cursor.getString(2)?.takeIf { it.matches(Regex("\\+[0-9]{7,15}")) }
                    ?: international(c, number) ?: number
                rows[value] = mapOf("name" to name, "value" to value)
                if (rows.size > 6) break
            }
        }
        return rows.values.toList()
    }
}
