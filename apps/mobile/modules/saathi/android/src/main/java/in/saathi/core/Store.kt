package dev.saathi.core

/**
 * Finds the one Install button that belongs to the app the user named and agreed to.
 * It never returns Buy, Update, Open or a button whose app is unclear.
 */
internal object Store {
    /** A screen element in reading order. parent is an index, or -1 for the root. */
    class Item(val label: String, val parent: Int)

    class Match(val button: Int, val name: String)

    private val install =
        setOf("install", "इंस्टॉल", "इंस्टॉल करें", "इंस्टॉल करो", "ইনস্টল", "ইনস্টল করুন", "ইনস্টল করো")
    private val paid = Regex("(?i)₹|\\brs\\.? ?\\d|\\$ ?\\d|\\bbuy\\b|\\bpre-?register\\b|खरीद|কিনুন")

    private fun key(s: String) =
        s.lowercase().filter { it.isLetterOrDigit() || it.category in marks }

    // Hindi and Bengali vowel signs are marks, not letters.
    private val marks = setOf(CharCategory.NON_SPACING_MARK, CharCategory.COMBINING_SPACING_MARK)

    fun find(items: List<Item>, query: String): Match? {
        val wanted = key(query)
        if (wanted.length < 3) return null
        val buttons = items.indices.filter { items[it].label.trim().lowercase() in install }
        fun inside(i: Int, root: Int): Boolean {
            var at = i
            while (at > root) at = items[at].parent
            return at == root
        }
        val found = buttons.mapNotNull { button ->
            var card = items[button].parent
            var match: Match? = null
            while (card >= 0 && match == null) {
                val content = items.indices.filter { it >= card && inside(it, card) }
                // A card holding another app's button is too wide to be sure.
                // The same button can appear twice, once as a wrapper around its text.
                if (content.any { it in buttons && !inside(it, button) && !inside(button, it) }) break
                val name = content
                    .filter { it !in buttons }
                    // A result can be one long label. The app name is its first line.
                    .map { items[it].label.trim().lines().first().trim() }
                    .filter { it.length <= 80 && key(it).startsWith(wanted) }
                    .minByOrNull { it.length }
                if (name != null) {
                    if (content.any { paid.containsMatchIn(items[it].label.lines().take(4).joinToString(" ")) && items[it].label.length < 200 })
                        return@mapNotNull null
                    match = Match(button, name)
                }
                card = items[card].parent
            }
            match
        }
        // Prefer the closest name, so "Subway Surfers" beats "Subway Surfers City".
        return found.minByOrNull { it.name.length }
    }
}
