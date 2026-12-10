package com.studyhtml.app

import java.net.URI

object NavigationPolicy {
    fun isAppUrl(url: String?): Boolean = url == BridgeConstants.APP_URL

    fun isAssetUrl(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        return try {
            val uri = URI(url)
            val path = uri.path
            uri.scheme == "https" &&
                uri.host == "appassets.androidplatform.net" &&
                uri.port == -1 &&
                uri.rawUserInfo == null &&
                path?.startsWith("/assets/") == true &&
                uri.normalize().path == path
        } catch (_: Exception) {
            false
        }
    }
}
