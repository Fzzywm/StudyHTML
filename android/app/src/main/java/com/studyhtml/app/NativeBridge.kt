package com.studyhtml.app

import android.app.Activity
import android.database.Cursor
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.WebView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebMessageCompat
import androidx.webkit.JavaScriptReplyProxy
import org.json.JSONObject
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest
import java.security.SecureRandom

class NativeBridge(
    private val activity: Activity,
    private val webView: WebView,
    private val launchImport: (Array<String>) -> Unit,
    private val launchExport: (String) -> Unit,
) {
    private val policy = BridgePolicy()
    private val random = SecureRandom()
    private var pendingImport: PendingImport? = null
    private var pendingExport: PendingExport? = null
    private var importSession: ImportSession? = null
    private var exportSession: ExportSession? = null
    private val lifecycleSaves = LifecycleSaveTracker()
    private val closeCompletion = CloseCompletion()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var closeRunnable: Runnable? = null

    private data class PendingImport(
        val id: String,
        val op: String,
        val reply: JavaScriptReply,
    )

    private data class PendingExport(
        val id: String,
        val fileName: String,
        val size: Long,
        val reply: JavaScriptReply,
    )

    private data class ImportSession(
        val token: String,
        val stream: InputStream,
        val digest: MessageDigest,
        val maxBytes: Long,
        val expectedSize: Long?,
        var bytesRead: Long = 0,
        var lastAccess: Long = SystemClock.elapsedRealtime(),
    )

    private data class ExportSession(
        val token: String,
        val uri: Uri,
        val stream: OutputStream,
        val digest: MessageDigest,
        val expectedSize: Long,
        var bytesWritten: Long = 0,
        var lastAccess: Long = SystemClock.elapsedRealtime(),
    )

    private class JavaScriptReply(private val proxy: JavaScriptReplyProxy) {
        fun send(json: JSONObject) {
            proxy.postMessage(json.toString())
        }
    }

    fun install() {
        WebViewCompat.addWebMessageListener(
            webView,
            LISTENER_NAME,
            setOf(BridgeConstants.APP_ORIGIN),
        ) { view, message, sourceUri, isMainFrame, replyProxy ->
            if (view !== webView) {
                replyProxy.postMessage(errorJson(null, "stale_view", "通信视图已失效。").toString())
                return@addWebMessageListener
            }
            handleMessage(message, sourceUri, isMainFrame, JavaScriptReply(replyProxy))
        }
    }

    private fun handleMessage(
        message: WebMessageCompat,
        sourceUri: Uri,
        isMainFrame: Boolean,
        reply: JavaScriptReply,
    ) {
        val request = try {
            policy.validate(sourceUri.toString(), isMainFrame, webView.url, message.data ?: "")
        } catch (error: SecurityException) {
            reply.send(errorJson(null, "forbidden", error.message ?: "桥接请求被拒绝。"))
            return
        }

        try {
            when (request.op) {
                "ping" -> reply.send(success(request.id, JSONObject().put("platform", "android")))
                "pickHtml", "pickBackup", "pickLegacy", "pickRevision" -> startImport(request, reply)
                "exportStart" -> startExport(request, reply)
                "exportWrite" -> writeExport(request, reply)
                "exportEnd" -> finishExport(request, reply)
                "exportAbort" -> abortExport(request, reply)
                "importRead" -> readImport(request, reply)
                "importFinish" -> finishImport(request, reply)
                "importAbort" -> abortImport(request, reply)
                "lifecycleAck" -> acknowledgeLifecycle(request, reply)
            }
        } catch (error: BridgeException) {
            reply.send(errorJson(request.id, error.code, error.message ?: "原生文件操作失败。"))
        } catch (error: Exception) {
            reply.send(errorJson(request.id, "bridge_failure", "原生文件操作失败。"))
        }
    }

    private fun startImport(request: BridgeRequest, reply: JavaScriptReply) {
        ensureIdle()
        pendingImport = PendingImport(request.id, request.op, reply)
        val mimeTypes = if (request.op == "pickHtml" || request.op == "pickRevision") {
            arrayOf("text/html", "application/octet-stream", "text/plain")
        } else {
            arrayOf("application/json", "text/plain", "application/octet-stream")
        }
        launchSystemPicker(
            clearPending = { pendingImport = null },
            launch = { launchImport(mimeTypes) },
            unavailableMessage = "系统文件选择器不可用。",
        )
    }

    fun onImportPicked(uri: Uri?) {
        val pending = pendingImport ?: return
        pendingImport = null
        if (uri == null) {
            pending.reply.send(errorJson(pending.id, "cancelled", "已取消文件选择。"))
            return
        }
        try {
            val metadata = queryMetadata(uri)
            val maxBytes = when (pending.op) {
                "pickHtml", "pickRevision" -> BridgeConstants.MAX_HTML_BYTES
                "pickLegacy" -> BridgeConstants.MAX_LEGACY_BYTES
                else -> BridgeConstants.MAX_BACKUP_BYTES
            }
            val size = metadata.second
            if (size != null && size > maxBytes) {
                throw BridgeException("file_too_large", "文件超过本阶段允许的大小。")
            }
            val stream = activity.contentResolver.openInputStream(uri)
                ?: throw BridgeException("file_unreadable", "无法读取所选文件。")
            val token = newToken()
            importSession = ImportSession(
                token = token,
                stream = stream,
                digest = MessageDigest.getInstance("SHA-256"),
                maxBytes = maxBytes,
                expectedSize = size,
            )
            pending.reply.send(
                success(
                    pending.id,
                    JSONObject()
                        .put("token", token)
                        .put("name", metadata.first)
                        .put("mimeType", activity.contentResolver.getType(uri) ?: "application/octet-stream")
                        .put("size", size ?: -1L),
                ),
            )
        } catch (error: BridgeException) {
            pending.reply.send(errorJson(pending.id, error.code, error.message ?: "原生文件操作失败。"))
        } catch (_: Exception) {
            pending.reply.send(errorJson(pending.id, "file_unreadable", "无法读取所选文件。"))
        }
    }

    private fun startExport(request: BridgeRequest, reply: JavaScriptReply) {
        ensureIdle()
        val payload = request.payload
        val fileName = payload.getString("fileName")
        pendingExport = PendingExport(
            id = request.id,
            fileName = fileName,
            size = payload.getLong("size"),
            reply = reply,
        )
        launchSystemPicker(
            clearPending = { pendingExport = null },
            launch = { launchExport(fileName) },
            unavailableMessage = "系统文件保存窗口不可用。",
        )
    }

    fun onExportCreated(uri: Uri?) {
        val pending = pendingExport ?: return
        pendingExport = null
        if (uri == null) {
            pending.reply.send(errorJson(pending.id, "cancelled", "已取消文件保存。"))
            return
        }
        val firstByte = try {
            activity.contentResolver.openInputStream(uri)?.use { it.read() }
                ?: throw BridgeException("export_unwritable", "无法检查所选文件。")
        } catch (error: BridgeException) {
            pending.reply.send(errorJson(pending.id, error.code, error.message ?: "原生文件操作失败。"))
            return
        } catch (_: Exception) {
            pending.reply.send(errorJson(pending.id, "export_unwritable", "无法检查所选文件。"))
            return
        }
        if (!ExportDestinationPolicy.isEmpty(firstByte)) {
            pending.reply.send(errorJson(
                pending.id,
                "export_exists",
                "所选文件已存在且非空。请选择新文件名，避免覆盖现有数据。",
            ))
            return
        }
        try {
            val stream = activity.contentResolver.openOutputStream(uri, "wt")
                ?: throw BridgeException("export_unwritable", "无法写入所选文件。")
            val token = newToken()
            exportSession = ExportSession(
                token = token,
                uri = uri,
                stream = stream,
                digest = MessageDigest.getInstance("SHA-256"),
                expectedSize = pending.size,
            )
            pending.reply.send(success(pending.id, JSONObject().put("token", token)))
        } catch (error: BridgeException) {
            deletePartial(uri)
            pending.reply.send(errorJson(pending.id, error.code, error.message ?: "原生文件操作失败。"))
        } catch (_: Exception) {
            deletePartial(uri)
            pending.reply.send(errorJson(pending.id, "export_unwritable", "无法写入所选文件。"))
        }
    }

    private fun readImport(request: BridgeRequest, reply: JavaScriptReply) {
        val session = importSession ?: throw BridgeException("unknown_session", "导入会话不存在。")
        val token = request.payload.getString("token")
        if (session.token != token) throw BridgeException("invalid_session", "导入会话无效。")
        touchImport(session)
        val buffer = ByteArray(BridgeConstants.CHUNK_BYTES)
        var total = 0
        while (total < buffer.size) {
            val read = session.stream.read(buffer, total, buffer.size - total)
            if (read < 0) break
            total += read
            session.bytesRead += read
            if (session.bytesRead > session.maxBytes) {
                abortImportSession(session)
                throw BridgeException("file_too_large", "文件超过本阶段允许的大小。")
            }
        }
        session.digest.update(buffer, 0, total)
        reply.send(
            success(
                request.id,
                JSONObject()
                    .put("token", token)
                    .put("data", Base64.encodeToString(buffer.copyOf(total), Base64.NO_WRAP))
                    .put("eof", total < buffer.size)
                    .put("bytesRead", session.bytesRead),
            ),
        )
    }

    private fun finishImport(request: BridgeRequest, reply: JavaScriptReply) {
        val session = importSession ?: throw BridgeException("unknown_session", "导入会话不存在。")
        val token = request.payload.getString("token")
        if (session.token != token) throw BridgeException("invalid_session", "导入会话无效。")
        touchImport(session)
        if (session.expectedSize != null && session.expectedSize != session.bytesRead) {
            abortImportSession(session)
            throw BridgeException("size_mismatch", "文件大小与系统报告不一致。")
        }
        val digest = hex(session.digest.digest())
        session.stream.close()
        importSession = null
        reply.send(
            success(
                request.id,
                JSONObject().put("token", token).put("size", session.bytesRead).put("sha256", digest),
            ),
        )
    }

    private fun abortImport(request: BridgeRequest, reply: JavaScriptReply) {
        val session = importSession ?: throw BridgeException("unknown_session", "导入会话不存在。")
        if (session.token != request.payload.getString("token")) {
            throw BridgeException("invalid_session", "导入会话无效。")
        }
        abortImportSession(session)
        reply.send(success(request.id, JSONObject()))
    }

    private fun writeExport(request: BridgeRequest, reply: JavaScriptReply) {
        val session = exportSession ?: throw BridgeException("unknown_session", "导出会话不存在。")
        if (session.token != request.payload.getString("token")) {
            throw BridgeException("invalid_session", "导出会话无效。")
        }
        touchExport(session)
        val data = Base64.decode(request.payload.getString("data"), Base64.NO_WRAP)
        if (data.size > BridgeConstants.CHUNK_BYTES || session.bytesWritten + data.size > session.expectedSize) {
            abortExportSession(session)
            throw BridgeException("export_too_large", "导出数据超过声明大小。")
        }
        session.stream.write(data)
        session.digest.update(data)
        session.bytesWritten += data.size
        reply.send(
            success(
                request.id,
                JSONObject().put("token", session.token).put("bytesWritten", session.bytesWritten),
            ),
        )
    }

    private fun finishExport(request: BridgeRequest, reply: JavaScriptReply) {
        val session = exportSession ?: throw BridgeException("unknown_session", "导出会话不存在。")
        if (session.token != request.payload.getString("token")) {
            throw BridgeException("invalid_session", "导出会话无效。")
        }
        touchExport(session)
        if (session.bytesWritten != session.expectedSize) {
            abortExportSession(session)
            throw BridgeException("size_mismatch", "导出数据不完整，已删除未完成文件。")
        }
        session.stream.close()
        val digest = hex(session.digest.digest())
        exportSession = null
        reply.send(
            success(
                request.id,
                JSONObject().put("token", session.token).put("size", session.bytesWritten).put("sha256", digest),
            ),
        )
    }

    private fun abortExport(request: BridgeRequest, reply: JavaScriptReply) {
        val session = exportSession ?: throw BridgeException("unknown_session", "导出会话不存在。")
        if (session.token != request.payload.getString("token")) {
            throw BridgeException("invalid_session", "导出会话无效。")
        }
        abortExportSession(session)
        reply.send(success(request.id, JSONObject()))
    }

    private fun ensureIdle() {
        if (pendingImport != null || pendingExport != null || importSession != null || exportSession != null) {
            throw BridgeException("bridge_busy", "已有文件传输正在进行。")
        }
    }

    private fun touchImport(session: ImportSession) {
        if (SystemClock.elapsedRealtime() - session.lastAccess > BridgeConstants.SESSION_TIMEOUT_MS) {
            abortImportSession(session)
            throw BridgeException("session_timeout", "导入会话已超时。")
        }
        session.lastAccess = SystemClock.elapsedRealtime()
    }

    private fun touchExport(session: ExportSession) {
        if (SystemClock.elapsedRealtime() - session.lastAccess > BridgeConstants.SESSION_TIMEOUT_MS) {
            abortExportSession(session)
            throw BridgeException("session_timeout", "导出会话已超时。")
        }
        session.lastAccess = SystemClock.elapsedRealtime()
    }

    private fun abortImportSession(session: ImportSession) {
        runCatching { session.stream.close() }
        if (importSession === session) importSession = null
    }

    private fun abortExportSession(session: ExportSession) {
        runCatching { session.stream.close() }
        deletePartial(session.uri)
        if (exportSession === session) exportSession = null
    }

    private fun deletePartial(uri: Uri) {
        runCatching { android.provider.DocumentsContract.deleteDocument(activity.contentResolver, uri) }
    }

    private fun queryMetadata(uri: Uri): Pair<String, Long?> {
        activity.contentResolver.query(
            uri,
            arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
            null,
            null,
            null,
        )?.use { cursor: Cursor ->
            if (!cursor.moveToFirst()) throw BridgeException("file_unreadable", "无法读取文件信息。")
            val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
            val name = if (nameIndex >= 0 && !cursor.isNull(nameIndex)) cursor.getString(nameIndex) else "imported-file"
            val size = if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) cursor.getLong(sizeIndex) else null
            return name.replace(Regex("[\\u0000-\\u001f]"), "") to size
        }
        return "imported-file" to null
    }

    private fun acknowledgeLifecycle(request: BridgeRequest, reply: JavaScriptReply) {
        try {
            reply.send(success(request.id, JSONObject()))
        } finally {
            lifecycleSaves.acknowledge(request.payload.getString("requestId"))
        }
    }

    fun requestFinalSave(reason: String) {
        val webView = webView
        if (webView.url != BridgeConstants.APP_URL) return
        val requestId = newToken()
        lifecycleSaves.request(requestId)
        val detail = JSONObject().put("type", "final-save").put("reason", reason).put("requestId", requestId)
        val script = "window.dispatchEvent(new CustomEvent('studyhtml-native-event',{detail:$detail}));"
        webView.evaluateJavascript(script, null)
    }

    fun closeWhenLifecycleIdle(onClosed: () -> Unit) {
        if (!closeCompletion.registerOrRun(onClosed)) return
        if (lifecycleSaves.isIdle) {
            close()
            return
        }
        val close = Runnable { close() }
        closeRunnable = close
        mainHandler.postDelayed(close, BridgeConstants.LIFECYCLE_TIMEOUT_MS)
        lifecycleSaves.whenIdle {
            if (closeRunnable !== close) return@whenIdle
            mainHandler.removeCallbacks(close)
            closeRunnable = null
            mainHandler.post(close)
        }
    }

    fun revoke() {
        runCatching { lifecycleSaves.revoke() }
        runCatching { pendingImport?.reply?.send(errorJson(pendingImport?.id, "revoked", "通信已撤销。")) }
        runCatching { pendingExport?.reply?.send(errorJson(pendingExport?.id, "revoked", "通信已撤销。")) }
        pendingImport = null
        pendingExport = null
        runCatching { importSession?.let { abortImportSession(it) } }
        runCatching { exportSession?.let { abortExportSession(it) } }
        runCatching { WebViewCompat.removeWebMessageListener(webView, LISTENER_NAME) }
    }

    fun close() {
        closeRunnable?.let { mainHandler.removeCallbacks(it) }
        closeRunnable = null
        closeCompletion.complete { revoke() }
    }

    private fun newToken(): String {
        val bytes = ByteArray(16)
        random.nextBytes(bytes)
        return hex(bytes)
    }

    private fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }

    private fun success(id: String?, result: JSONObject): JSONObject = JSONObject()
        .put("v", 1)
        .put("id", id)
        .put("ok", true)
        .put("result", result)

    private fun errorJson(id: String?, code: String, message: String): JSONObject = JSONObject()
        .put("v", 1)
        .put("id", id)
        .put("ok", false)
        .put("error", JSONObject().put("code", code).put("message", message))

    companion object {
        private const val LISTENER_NAME = "StudyHTMLNative"
    }
}
