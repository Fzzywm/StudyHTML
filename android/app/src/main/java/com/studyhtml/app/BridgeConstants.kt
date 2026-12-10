package com.studyhtml.app

object BridgeConstants {
    const val APP_ORIGIN = "https://appassets.androidplatform.net"
    const val APP_URL = "$APP_ORIGIN/assets/www/index.html"

    const val CHUNK_BYTES = 256 * 1024
    const val MAX_BASE64_CHUNK_CHARS = 349_528
    const val MAX_MESSAGE_BYTES = 384 * 1024
    const val MAX_REQUESTS_PER_MINUTE = 600

    const val MAX_HTML_BYTES = 50L * 1024 * 1024
    const val MAX_BACKUP_BYTES = 100L * 1024 * 1024
    const val MAX_LEGACY_BYTES = 10L * 1024 * 1024
    const val MAX_DIAGNOSTIC_BYTES = 100L * 1024 * 1024
    const val MAX_EXPORT_BYTES = 100L * 1024 * 1024

    const val SESSION_TIMEOUT_MS = 5 * 60 * 1000L
    const val LIFECYCLE_TIMEOUT_MS = 5_000L
}
