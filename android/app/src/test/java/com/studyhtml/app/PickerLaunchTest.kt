package com.studyhtml.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class PickerLaunchTest {
    @Test
    fun `clears pending state for any picker launch failure`() {
        var cleared = false

        val error = assertThrows(BridgeException::class.java) {
            launchSystemPicker(
                clearPending = { cleared = true },
                launch = { throw IllegalStateException("activity unavailable") },
                unavailableMessage = "picker unavailable",
            )
        }

        assertTrue(cleared)
        assertEquals("picker_unavailable", error.code)
    }

    @Test
    fun `keeps pending state when the picker launches`() {
        var cleared = false
        var launched = false

        launchSystemPicker(
            clearPending = { cleared = true },
            launch = { launched = true },
            unavailableMessage = "picker unavailable",
        )

        assertTrue(launched)
        assertFalse(cleared)
    }
}
