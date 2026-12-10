package com.studyhtml.app

class LifecycleSaveTracker {
    private val pending = LinkedHashSet<String>()
    private val idleCallbacks = mutableListOf<() -> Unit>()

    val isIdle: Boolean
        get() = pending.isEmpty()

    fun request(requestId: String) {
        pending.add(requestId)
    }

    fun acknowledge(requestId: String) {
        pending.remove(requestId)
        notifyIfIdle()
    }

    fun revoke() {
        pending.clear()
        notifyIfIdle()
    }

    fun whenIdle(callback: () -> Unit) {
        if (pending.isEmpty()) {
            callback()
            return
        }
        idleCallbacks.add(callback)
    }

    private fun notifyIfIdle() {
        if (pending.isNotEmpty()) return
        val callbacks = idleCallbacks.toList()
        idleCallbacks.clear()
        callbacks.forEach { it() }
    }
}
