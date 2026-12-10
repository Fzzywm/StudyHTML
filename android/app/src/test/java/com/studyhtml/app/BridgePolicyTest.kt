package com.studyhtml.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class BridgePolicyTest {
    private fun request(
        id: String = "request-1",
        op: String = "pickHtml",
        payload: JSONObject = JSONObject(),
    ): String = JSONObject()
        .put("v", 1)
        .put("id", id)
        .put("op", op)
        .put("payload", payload)
        .toString()

    @Test
    fun `accepts only the trusted origin and exact main frame URL`() {
        val policy = BridgePolicy()

        val parsed = policy.validate(BridgeConstants.APP_ORIGIN, true, BridgeConstants.APP_URL, request())

        assertEquals("pickHtml", parsed.op)
        assertEquals("request-1", parsed.id)
    }

    @Test
    fun `rejects child frames even when their URL is trusted`() {
        val policy = BridgePolicy()

        assertThrows(SecurityException::class.java) {
            policy.validate(BridgeConstants.APP_ORIGIN, false, BridgeConstants.APP_URL, request())
        }
    }

    @Test
    fun `rejects lookalike origins and non application main frame URLs`() {
        val policy = BridgePolicy()
        val invalidUrls = listOf(
            "https://appassets.androidplatform.net.evil.example/assets/www/index.html",
            "http://appassets.androidplatform.net/assets/www/index.html",
        )

        invalidUrls.forEach { url ->
            assertThrows(SecurityException::class.java) {
                policy.validate(url, true, BridgeConstants.APP_URL, request())
            }
        }
        listOf(
            "https://appassets.androidplatform.net/assets/www/other.html",
            "${BridgeConstants.APP_URL}?next=https://evil.example",
            "${BridgeConstants.APP_URL}#fragment",
        ).forEach { url ->
            assertThrows(SecurityException::class.java) {
                policy.validate(BridgeConstants.APP_ORIGIN, true, url, request())
            }
        }
    }

    @Test
    fun `rejects malformed json unknown operations and extra fields`() {
        val policy = BridgePolicy()

        assertThrows(SecurityException::class.java) {
            policy.validate(BridgeConstants.APP_ORIGIN, true, BridgeConstants.APP_URL, "{")
        }
        assertThrows(SecurityException::class.java) {
            policy.validate(BridgeConstants.APP_ORIGIN, true, BridgeConstants.APP_URL, request(op = "runCommand"))
        }
        assertThrows(SecurityException::class.java) {
            policy.validate(
                BridgeConstants.APP_ORIGIN,
                true,
                BridgeConstants.APP_URL,
                JSONObject(request()).put("allowSameOrigin", true).toString(),
            )
        }
    }

    @Test
    fun `rejects oversized messages and export chunks`() {
        val policy = BridgePolicy()

        assertThrows(SecurityException::class.java) {
            policy.validate(BridgeConstants.APP_ORIGIN, true, BridgeConstants.APP_URL, "x".repeat(BridgeConstants.MAX_MESSAGE_BYTES + 1))
        }
        assertThrows(SecurityException::class.java) {
            policy.validate(
                BridgeConstants.APP_ORIGIN,
                true,
                BridgeConstants.APP_URL,
                request(
                    op = "exportWrite",
                    payload = JSONObject()
                        .put("token", "a".repeat(32))
                        .put("data", "A".repeat(BridgeConstants.MAX_BASE64_CHUNK_CHARS + 1)),
                ),
            )
        }
    }

    @Test
    fun `rejects unsafe file names and invalid export sizes`() {
        val policy = BridgePolicy()

        assertThrows(SecurityException::class.java) {
            policy.validate(
                BridgeConstants.APP_ORIGIN,
                true,
                BridgeConstants.APP_URL,
                request(
                    op = "exportStart",
                    payload = JSONObject()
                        .put("kind", "backup")
                        .put("fileName", "../private.json")
                        .put("mimeType", "application/json")
                        .put("size", 1),
                ),
            )
        }
        assertThrows(SecurityException::class.java) {
            policy.validate(
                BridgeConstants.APP_ORIGIN,
                true,
                BridgeConstants.APP_URL,
                request(
                    op = "exportStart",
                    payload = JSONObject()
                        .put("kind", "backup")
                        .put("fileName", "backup.json")
                        .put("mimeType", "text/plain")
                        .put("size", BridgeConstants.MAX_EXPORT_BYTES + 1),
                ),
            )
        }
    }

    @Test
    fun `rate limits repeated bridge calls`() {
        var now = 0L
        val policy = BridgePolicy { now }

        repeat(BridgeConstants.MAX_REQUESTS_PER_MINUTE) {
            policy.validate(BridgeConstants.APP_ORIGIN, true, BridgeConstants.APP_URL, request(id = "request-$it"))
        }
        assertThrows(SecurityException::class.java) {
            policy.validate(BridgeConstants.APP_ORIGIN, true, BridgeConstants.APP_URL, request(id = "request-over-limit"))
        }

        now = 60_001
        policy.validate(BridgeConstants.APP_ORIGIN, true, BridgeConstants.APP_URL, request(id = "request-after-window"))
    }
}
