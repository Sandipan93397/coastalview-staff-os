package com.coastalview.staff

import okhttp3.Request

/**
 * Central place for server addresses used by native (non-WebView) HTTP calls.
 * All values come from apps/staff-android/config.properties at build time (see build.gradle.kts),
 * never from source code.
 */
object ApiConfig {
    /** API base URL for native calls (push registration, heartbeat, alarm claim). */
    fun apiBase(): String = BuildConfig.API_URL.trimEnd('/')

    /** Hosts the WebView may open in-app (app host, API host, Cloudflare Access login). */
    fun isTrustedHost(host: String?): Boolean {
        if (host.isNullOrEmpty()) return false
        val own = listOf(BuildConfig.BASE_URL, BuildConfig.API_URL)
            .mapNotNull { runCatching { java.net.URI(it).host }.getOrNull() }
        return host in own || host.endsWith(".cloudflareaccess.com")
    }
}

/**
 * Adds Cloudflare Access service-token headers when configured (dev tunnel only).
 * Needed because background native calls cannot complete an interactive Access login.
 */
fun Request.Builder.withApiAccess(): Request.Builder {
    if (BuildConfig.CF_ACCESS_CLIENT_ID.isNotEmpty() && BuildConfig.CF_ACCESS_CLIENT_SECRET.isNotEmpty()) {
        header("CF-Access-Client-Id", BuildConfig.CF_ACCESS_CLIENT_ID)
        header("CF-Access-Client-Secret", BuildConfig.CF_ACCESS_CLIENT_SECRET)
    }
    return this
}
