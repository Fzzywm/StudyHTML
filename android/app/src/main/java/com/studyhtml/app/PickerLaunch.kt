package com.studyhtml.app

internal class BridgeException(
    val code: String,
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause)

internal fun launchSystemPicker(
    clearPending: () -> Unit,
    launch: () -> Unit,
    unavailableMessage: String,
) {
    try {
        launch()
    } catch (error: Exception) {
        clearPending()
        throw BridgeException("picker_unavailable", unavailableMessage, error)
    }
}
