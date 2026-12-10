package com.studyhtml.app

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MainActivityLifecycleTest {
    @Test
    fun stopCallbackHandsOffWithoutWaitingOnUiThread() {
        val source = File("src/main/java/com/studyhtml/app/MainActivity.kt").readText()
        val onStop = source
            .substringAfter("override fun onStop() {")
            .substringBefore("\n    }")

        assertTrue(onStop.contains("requestFinalSave(\"stop\")"))
        assertTrue(onStop.contains("super.onStop()"))
        assertFalse(onStop.contains("await("))
        assertFalse(onStop.contains("CountDownLatch"))
    }

    @Test
    fun platformIdentityUsesTheActualWebViewPackage() {
        val source = File("src/main/java/com/studyhtml/app/MainActivity.kt").readText()

        assertTrue(source.contains("WebView.getCurrentWebViewPackage()"))
        assertFalse(source.contains("\"provider\" to \"Android System WebView\""))
    }

    @Test
    fun destroyDefersWebViewDestructionUntilLifecycleSavesSettle() {
        val source = File("src/main/java/com/studyhtml/app/MainActivity.kt").readText()
        val onDestroy = source
            .substringAfter("override fun onDestroy() {")
            .substringBefore("\n    }")

        assertTrue(onDestroy.contains("closeWhenLifecycleIdle"))
        assertFalse(onDestroy.contains("nativeBridge?.close()"))
        assertTrue(onDestroy.contains("finally"))
        assertTrue(onDestroy.contains("super.onDestroy()"))
    }

    @Test
    fun lifecycleAcknowledgementRepliesBeforeCompletingTheSaveTracker() {
        val source = File("src/main/java/com/studyhtml/app/NativeBridge.kt").readText()
        val acknowledge = source
            .substringAfter("private fun acknowledgeLifecycle(")
            .substringBefore("\n    }")

        val replyIndex = acknowledge.indexOf("reply.send(")
        val trackerIndex = acknowledge.indexOf("lifecycleSaves.acknowledge(")
        assertTrue(replyIndex >= 0)
        assertTrue(trackerIndex > replyIndex)
    }

    @Test
    fun fatalStateClosesAndClearsTheBridgeBeforeDestroyingTheWebView() {
        val source = File("src/main/java/com/studyhtml/app/MainActivity.kt").readText()
        val fatal = source
            .substringAfter("private fun showFatalMessage(")
            .substringBefore("\n    }")

        val closeIndex = fatal.indexOf("nativeBridge?.close()")
        val clearIndex = fatal.indexOf("nativeBridge = null")
        val destroyIndex = fatal.indexOf("webView?.destroy()")
        assertTrue(closeIndex >= 0)
        assertTrue(clearIndex > closeIndex)
        assertTrue(destroyIndex > clearIndex)
    }

    @Test
    fun pauseAndStopAlwaysCallTheirSuperclassMethods() {
        val source = File("src/main/java/com/studyhtml/app/MainActivity.kt").readText()
        val onPause = source
            .substringAfter("override fun onPause() {")
            .substringBefore("\n    }")
        val onStop = source
            .substringAfter("override fun onStop() {")
            .substringBefore("\n    }")

        assertTrue(onPause.contains("finally"))
        assertTrue(onPause.contains("super.onPause()"))
        assertTrue(onStop.contains("finally"))
        assertTrue(onStop.contains("super.onStop()"))
    }
}
