package com.studyhtml.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LifecycleSaveTrackerTest {
    @Test
    fun waitsForEveryRequestedSaveBeforeRunningCloseCallbacks() {
        val tracker = LifecycleSaveTracker()
        var closed = false
        tracker.request("a")
        tracker.request("b")
        tracker.whenIdle { closed = true }

        tracker.acknowledge("a")
        assertFalse(closed)
        tracker.acknowledge("b")
        assertTrue(closed)
    }

    @Test
    fun revocationReleasesIdleWaiters() {
        val tracker = LifecycleSaveTracker()
        var closed = false
        tracker.request("a")
        tracker.whenIdle { closed = true }

        tracker.revoke()

        assertTrue(closed)
    }
}
