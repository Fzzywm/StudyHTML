package com.studyhtml.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NavigationPolicyTest {
    @Test
    fun `allows only the exact application URL`() {
        assertTrue(NavigationPolicy.isAppUrl(BridgeConstants.APP_URL))
        assertFalse(NavigationPolicy.isAppUrl("${BridgeConstants.APP_URL}?next=https://evil.example"))
        assertFalse(NavigationPolicy.isAppUrl("${BridgeConstants.APP_URL}#fragment"))
        assertFalse(NavigationPolicy.isAppUrl("https://appassets.androidplatform.net/assets/www/other.html"))
        assertFalse(NavigationPolicy.isAppUrl("https://appassets.androidplatform.net.evil.example/assets/www/index.html"))
        assertFalse(NavigationPolicy.isAppUrl(null))
    }

    @Test
    fun `allows only HTTPS assets on the exact local origin`() {
        assertTrue(NavigationPolicy.isAssetUrl("https://appassets.androidplatform.net/assets/www/index.html"))
        assertTrue(NavigationPolicy.isAssetUrl("https://appassets.androidplatform.net/assets/www/assets/app.js"))
        assertFalse(NavigationPolicy.isAssetUrl("http://appassets.androidplatform.net/assets/www/index.html"))
        assertFalse(NavigationPolicy.isAssetUrl("https://appassets.androidplatform.net:444/assets/www/index.html"))
        assertFalse(NavigationPolicy.isAssetUrl("https://user@appassets.androidplatform.net/assets/www/index.html"))
        assertFalse(NavigationPolicy.isAssetUrl("https://appassets.androidplatform.net/assets/../index.html"))
        assertFalse(NavigationPolicy.isAssetUrl("https://appassets.androidplatform.net/other/index.html"))
        assertFalse(NavigationPolicy.isAssetUrl("https://appassets.androidplatform.net.evil.example/assets/www/index.html"))
        assertFalse(NavigationPolicy.isAssetUrl("not a url"))
    }
}
