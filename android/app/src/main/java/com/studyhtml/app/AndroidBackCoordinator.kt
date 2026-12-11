package com.studyhtml.app

internal class AndroidBackCoordinator(
    private val evaluate: ((Boolean) -> Unit) -> Unit,
    private val finish: () -> Unit,
) {
    private var requestInFlight = false

    fun handleBackPressed() {
        if (requestInFlight) return
        requestInFlight = true
        try {
            evaluate { prevented ->
                requestInFlight = false
                if (!prevented) finish()
            }
        } catch (_: Exception) {
            requestInFlight = false
            finish()
        }
    }
}
