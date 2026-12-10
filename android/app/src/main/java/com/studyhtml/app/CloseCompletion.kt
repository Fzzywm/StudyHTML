package com.studyhtml.app

class CloseCompletion {
    private var callback: (() -> Unit)? = null
    private var completed = false

    val hasPendingCallback: Boolean
        get() = callback != null

    fun register(callback: () -> Unit): Boolean {
        if (completed || this.callback != null) return false
        this.callback = callback
        return true
    }

    fun registerOrRun(callback: () -> Unit): Boolean {
        if (completed) {
            callback()
            return false
        }
        return register(callback)
    }

    fun complete(action: () -> Unit): Boolean {
        if (completed) return false
        val callback = this.callback
        this.callback = null
        completed = true
        try {
            action()
        } finally {
            callback?.invoke()
        }
        return true
    }
}
