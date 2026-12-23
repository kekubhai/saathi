package dev.saathi.core

import dev.saathi.core.Store.Item
import org.junit.Assert.*
import org.junit.Test

class StoreTest {
    // root(0) > search box(1), then one card per app with a title and a button.
    private fun results(vararg cards: Pair<String, String>): List<Item> {
        val items = mutableListOf(Item("", -1), Item("subway surfers", 0))
        for ((title, button) in cards) {
            val card = items.size
            items += Item("", 0)
            items += Item(title, card)
            items += Item(button, card)
        }
        return items
    }

    @Test
    fun picksTheNamedAppAndNotAnAdvert() {
        val items = results("Subway Princess Runner" to "Install", "Subway Surfers City" to "Install", "Subway Surfers\nSYBO Games\n4.6" to "Install")
        val match = Store.find(items, "subway surfer")!!
        assertEquals("Subway Surfers", match.name)
        assertEquals(10, match.button)
    }

    @Test
    fun refusesPaidInstalledUnknownAndShortNames() {
        assertNull(Store.find(results("Subway Surfers" to "₹99"), "subway surfers"))
        assertNull(Store.find(results("Subway Surfers" to "Open"), "subway surfers"))
        assertNull(Store.find(results("Subway Surfers" to "Update"), "subway surfers"))
        assertNull(Store.find(results("Temple Run" to "Install", "Ludo King" to "Install"), "subway surfers"))
        assertNull(Store.find(results("Subway Surfers" to "Install"), "su"))
        val priced = listOf(Item("", -1), Item("Subway Surfers", 0), Item("₹99", 0), Item("Install", 0))
        assertNull(Store.find(priced, "subway surfers"))
    }

    @Test
    fun theSearchBoxAloneIsNotProof() {
        // The typed words match, but the buttons belong to other apps.
        assertNull(Store.find(results("Other game" to "Install", "Another" to "Install"), "subway surfers"))
    }

    @Test
    fun readsAnAppPageAndLocalButtons() {
        val page = listOf(Item("", -1), Item("", 0), Item("Ludo King", 1), Item("Install", 1), Item("इंस्टॉल करें", 3))
        assertEquals("Ludo King", Store.find(page, "ludo king")!!.name)
        val hindi = listOf(Item("", -1), Item("लूडो किंग", 0), Item("इंस्टॉल करें", 0))
        assertEquals(2, Store.find(hindi, "लूडो किंग")!!.button)
    }
}
