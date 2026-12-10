package com.studyhtml.app

import org.json.JSONObject

data class BridgeRequest(
    val id: String,
    val op: String,
    val payload: JSONObject,
)

class BridgePolicy(private val clock: () -> Long = System::currentTimeMillis) {
    private val requestTimes = ArrayDeque<Long>()
    private val idPattern = Regex("[A-Za-z0-9_-]{1,64}")
    private val tokenPattern = Regex("[a-f0-9]{32}")
    private val base64Pattern = Regex("[A-Za-z0-9+/]*={0,2}")

    fun validate(origin: String?, mainFrame: Boolean, currentUrl: String?, message: String): BridgeRequest {
        if (!mainFrame || origin != BridgeConstants.APP_ORIGIN || currentUrl != BridgeConstants.APP_URL) {
            throw SecurityException("Untrusted bridge source")
        }
        if (message.toByteArray(Charsets.UTF_8).size > BridgeConstants.MAX_MESSAGE_BYTES) {
            throw SecurityException("Bridge message too large")
        }

        val now = clock()
        while (requestTimes.isNotEmpty() && now - requestTimes.first() >= 60_000L) {
            requestTimes.removeFirst()
        }
        if (requestTimes.size >= BridgeConstants.MAX_REQUESTS_PER_MINUTE) {
            throw SecurityException("Bridge rate limit exceeded")
        }
        requestTimes.addLast(now)

        val json = try {
            JSONObject(message)
        } catch (_: Exception) {
            throw SecurityException("Malformed bridge message")
        }
        requireKeys(json, setOf("v", "id", "op", "payload"))
        if (json.optInt("v", -1) != 1) throw SecurityException("Unsupported bridge version")

        val id = json.optString("id", "")
        if (!idPattern.matches(id)) throw SecurityException("Invalid bridge request id")
        val op = json.optString("op", "")
        if (op !in OPERATIONS) throw SecurityException("Unsupported bridge operation")
        val payload = json.optJSONObject("payload") ?: throw SecurityException("Invalid bridge payload")
        validatePayload(op, payload)
        return BridgeRequest(id, op, payload)
    }

    private fun validatePayload(op: String, payload: JSONObject) {
        when (op) {
            "ping", "pickHtml", "pickBackup", "pickLegacy", "pickRevision" -> {
                requireKeys(payload, emptySet())
            }
            "lifecycleAck" -> {
                requireKeys(payload, setOf("requestId"))
                requireToken(payload, "requestId")
            }
            "exportStart" -> {
                requireKeys(payload, setOf("kind", "fileName", "mimeType", "size"))
                val kind = payload.optString("kind", "")
                if (kind !in setOf("backup", "diagnostics")) throw SecurityException("Invalid export kind")
                if (payload.optString("mimeType", "") != "application/json") {
                    throw SecurityException("Invalid export MIME type")
                }
                val fileName = payload.optString("fileName", "")
                if (
                    fileName.isBlank() ||
                    fileName.length > 120 ||
                    fileName == "." ||
                    fileName == ".." ||
                    fileName.contains('/') ||
                    fileName.contains('\\') ||
                    fileName.any { it.code < 32 } ||
                    !fileName.endsWith(".json", ignoreCase = true)
                ) {
                    throw SecurityException("Unsafe export file name")
                }
                val size = payload.optLong("size", -1L)
                if (size < 0L || size > BridgeConstants.MAX_EXPORT_BYTES) {
                    throw SecurityException("Invalid export size")
                }
            }
            "exportWrite" -> {
                requireKeys(payload, setOf("token", "data"))
                requireToken(payload, "token")
                val data = payload.optString("data", "")
                if (
                    data.length > BridgeConstants.MAX_BASE64_CHUNK_CHARS ||
                    data.length % 4 != 0 ||
                    !base64Pattern.matches(data)
                ) {
                    throw SecurityException("Invalid export chunk")
                }
            }
            "exportEnd", "exportAbort", "importRead", "importFinish", "importAbort" -> {
                requireKeys(payload, setOf("token"))
                requireToken(payload, "token")
            }
        }
    }

    private fun requireToken(payload: JSONObject, key: String) {
        if (!tokenPattern.matches(payload.optString(key, ""))) {
            throw SecurityException("Invalid bridge token")
        }
    }

    private fun requireKeys(json: JSONObject, expected: Set<String>) {
        val actual = buildSet {
            val keys = json.keys()
            while (keys.hasNext()) add(keys.next())
        }
        if (actual != expected) throw SecurityException("Unexpected bridge fields")
    }

    companion object {
        private val OPERATIONS = setOf(
            "ping",
            "pickHtml",
            "pickBackup",
            "pickLegacy",
            "pickRevision",
            "exportStart",
            "exportWrite",
            "exportEnd",
            "exportAbort",
            "importRead",
            "importFinish",
            "importAbort",
            "lifecycleAck",
        )
    }
}
