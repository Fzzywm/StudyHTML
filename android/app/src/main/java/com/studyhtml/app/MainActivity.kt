package com.studyhtml.app

import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewFeature
import java.io.ByteArrayInputStream

class MainActivity : ComponentActivity() {
    private var webView: WebView? = null
    private var nativeBridge: NativeBridge? = null
    private var backCoordinator: AndroidBackCoordinator? = null
    private lateinit var importLauncher: androidx.activity.result.ActivityResultLauncher<Array<String>>
    private lateinit var exportLauncher: androidx.activity.result.ActivityResultLauncher<String>

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            showFatalMessage(getString(R.string.unsafe_webview))
            return
        }

        val view = WebView(this)
        webView = view
        setContentView(view)
        configureWebView(view)
        importLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            nativeBridge?.onImportPicked(uri)
        }
        exportLauncher = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
            nativeBridge?.onExportCreated(uri)
        }
        nativeBridge = NativeBridge(
            activity = this,
            webView = view,
            launchImport = { importLauncher.launch(it) },
            launchExport = { exportLauncher.launch(it) },
        ).also { it.install() }
        backCoordinator = AndroidBackCoordinator(
            evaluate = { callback ->
                view.evaluateJavascript(
                    "(function(){var event=new CustomEvent('studyhtml:back',{cancelable:true});window.dispatchEvent(event);return event.defaultPrevented;})()",
                ) { result -> callback(result == "true") }
            },
            finish = { this@MainActivity.finish() },
        )
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val coordinator = backCoordinator
                if (coordinator == null) finish() else coordinator.handleBackPressed()
            }
        })
        view.loadUrl(APP_URL)
    }

    private fun configureWebView(view: WebView) {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        view.setBackgroundColor(Color.WHITE)
        view.overScrollMode = View.OVER_SCROLL_NEVER
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            @Suppress("DEPRECATION")
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_NO_CACHE
            mediaPlaybackRequiresUserGesture = false
            builtInZoomControls = false
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
            textZoom = 100
            setSupportMultipleWindows(false)
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val url = request.url
                if (NavigationPolicy.isAssetUrl(url.toString())) {
                    return assetLoader.shouldInterceptRequest(url)
                }
                return blockedResponse()
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (NavigationPolicy.isAppUrl(request.url.toString())) return false
                view.stopLoading()
                nativeBridge?.revoke()
                showFatalMessage("已阻止非应用导航：${request.url.host ?: request.url.scheme}")
                return true
            }

            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                if (!NavigationPolicy.isAppUrl(url)) {
                    view.stopLoading()
                    nativeBridge?.revoke()
                    showFatalMessage("已阻止非应用页面加载。")
                    return
                }
                injectPlatformIdentity(view)
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (NavigationPolicy.isAppUrl(url)) injectPlatformIdentity(view)
            }
        }
    }

    private fun injectPlatformIdentity(view: WebView) {
        val webViewPackage = webViewPackageInfo()
        val payload = mapOf(
            "provider" to (webViewPackage?.packageName ?: "unavailable"),
            "version" to (webViewPackage?.versionName ?: "unavailable"),
            "packageName" to BuildConfig.APPLICATION_ID,
            "versionName" to BuildConfig.VERSION_NAME,
            "versionCode" to BuildConfig.VERSION_CODE,
            "manufacturer" to android.os.Build.MANUFACTURER,
            "model" to android.os.Build.MODEL,
            "systemSdk" to android.os.Build.VERSION.SDK_INT,
        )
        val json = org.json.JSONObject(payload).toString()
        val script = "window.StudyHTMLPlatform=Object.assign(window.StudyHTMLPlatform||{},{webView:$json,android:$json});"
        view.evaluateJavascript(script, null)
    }

    private fun webViewPackageInfo(): android.content.pm.PackageInfo? {
        val current = runCatching { WebView.getCurrentWebViewPackage() }.getOrNull()
        if (current != null) return current
        return runCatching { packageManager.getPackageInfo("com.google.android.webview", 0) }.getOrNull()
            ?: runCatching { packageManager.getPackageInfo("com.android.webview", 0) }.getOrNull()
    }

    private fun blockedResponse(): WebResourceResponse = WebResourceResponse(
        "text/plain",
        "utf-8",
        403,
        "Forbidden",
        mapOf("Cache-Control" to "no-store"),
        ByteArrayInputStream(ByteArray(0)),
    )

    private fun showFatalMessage(message: String) {
        runCatching { nativeBridge?.close() }
        nativeBridge = null
        backCoordinator = null
        webView?.destroy()
        webView = null
        val container = FrameLayout(this).apply {
            setBackgroundColor(Color.WHITE)
            setPadding(32, 32, 32, 32)
        }
        container.addView(TextView(this).apply {
            text = message
            textSize = 18f
            setTextColor(Color.BLACK)
        })
        setContentView(container)
    }

    override fun onDestroy() {
        val bridge = nativeBridge
        val view = webView
        nativeBridge = null
        backCoordinator = null
        webView = null
        try {
            if (bridge != null && view != null) {
                bridge.closeWhenLifecycleIdle { view.destroy() }
            } else {
                view?.destroy()
            }
        } finally {
            super.onDestroy()
        }
    }

    override fun onPause() {
        try {
            nativeBridge?.requestFinalSave("pause")
        } finally {
            super.onPause()
        }
    }

    override fun onStop() {
        try {
            nativeBridge?.requestFinalSave("stop")
        } finally {
            super.onStop()
        }
    }

    companion object {
        const val APP_URL = "https://appassets.androidplatform.net/assets/www/index.html"
    }
}
