package com.studyhtml.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ExportDestinationPolicyTest {
    @Test
    fun acceptsAnEmptyDestination() {
        assertTrue(ExportDestinationPolicy.isEmpty(-1))
    }

    @Test
    fun rejectsANonEmptyDestinationWithoutTruncatingIt() {
        assertFalse(ExportDestinationPolicy.isEmpty(65))
    }
}
