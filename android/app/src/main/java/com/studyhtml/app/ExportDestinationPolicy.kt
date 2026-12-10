package com.studyhtml.app

internal object ExportDestinationPolicy {
    fun isEmpty(firstByte: Int): Boolean = firstByte == -1
}
