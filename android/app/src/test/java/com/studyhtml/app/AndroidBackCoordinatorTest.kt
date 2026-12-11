package com.studyhtml.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AndroidBackCoordinatorTest {
    @Test
    fun consumesBackWhenTheTrustedPagePreventsTheEvent() {
        var finished = false
        var complete: ((Boolean) -> Unit)? = null
        val coordinator = AndroidBackCoordinator(
            evaluate = { callback -> complete = callback },
            finish = { finished = true },
        )

        coordinator.handleBackPressed()

        assertFalse(finished)
        complete!!.invoke(true)
        assertFalse(finished)
    }

    @Test
    fun finishesWhenTheTrustedPageDoesNotPreventTheEvent() {
        var finished = false
        var complete: ((Boolean) -> Unit)? = null
        val coordinator = AndroidBackCoordinator(
            evaluate = { callback -> complete = callback },
            finish = { finished = true },
        )

        coordinator.handleBackPressed()
        complete!!.invoke(false)

        assertTrue(finished)
    }

    @Test
    fun ignoresRepeatedBackWhileEvaluationIsPending() {
        var evaluations = 0
        var finishes = 0
        var complete: ((Boolean) -> Unit)? = null
        val coordinator = AndroidBackCoordinator(
            evaluate = { callback ->
                evaluations += 1
                complete = callback
            },
            finish = { finishes += 1 },
        )

        coordinator.handleBackPressed()
        coordinator.handleBackPressed()

        assertEquals(1, evaluations)
        assertEquals(0, finishes)
        complete!!.invoke(false)
        assertEquals(1, finishes)
    }

    @Test
    fun finishesWhenWebViewEvaluationFails() {
        var finished = false
        val coordinator = AndroidBackCoordinator(
            evaluate = { throw IllegalStateException("WebView unavailable") },
            finish = { finished = true },
        )

        coordinator.handleBackPressed()

        assertTrue(finished)
    }
}
