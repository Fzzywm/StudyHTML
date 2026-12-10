package com.studyhtml.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class CloseCompletionTest {
    @Test
    fun runsTheCloseActionBeforeTheCallbackExactlyOnce() {
        val completion = CloseCompletion()
        val events = mutableListOf<String>()
        assertTrue(completion.register { events += "closed" })

        assertTrue(completion.complete { events += "revoked" })
        assertFalse(completion.complete { events += "duplicate" })

        assertEquals(listOf("revoked", "closed"), events)
    }

    @Test
    fun runsTheCallbackWhenTheCloseActionThrows() {
        val completion = CloseCompletion()
        var closed = false
        completion.register { closed = true }

        try {
            completion.complete { throw IllegalStateException("close failed") }
            fail("Expected the close action to throw")
        } catch (_: IllegalStateException) {
            // Expected.
        }

        assertTrue(closed)
        assertFalse(completion.complete { })
    }

    @Test
    fun rejectsASecondPendingCallback() {
        val completion = CloseCompletion()
        var firstClosed = false
        var secondClosed = false

        assertTrue(completion.register { firstClosed = true })
        assertFalse(completion.register { secondClosed = true })
        completion.complete { }

        assertTrue(firstClosed)
        assertFalse(secondClosed)
    }

    @Test
    fun runsALateCallbackImmediatelyWhenAlreadyCompleted() {
        val completion = CloseCompletion()
        var closed = false
        completion.complete { }

        assertFalse(completion.registerOrRun { closed = true })

        assertTrue(closed)
    }
}
