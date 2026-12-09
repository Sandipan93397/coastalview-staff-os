package com.coastalview.staff

import android.content.Context
import android.webkit.CookieManager
import okhttp3.Request

/**
 * Central place for server addresses used by native (non-WebView) HTTP calls.
 * All values come from apps/staff-android/config.properties at build time (see build.gradle.kts),
 * never from source code.
 */
object ApiConfig {
    /** API base URL for native calls (push registration, heartbeat, alarm claim). */
    fun apiBase(): String = BuildConfig.API_URL.trimEnd('/')

    /** WebView origin URL (where interactive login stores coastal_session). */
    fun baseOrigin(): String = BuildConfig.BASE_URL.trimEnd('/')

    /**
     * Picks the base URL that currently holds the WebView `coastal_session` cookie so
     * split-host dev setups (`dev-app` vs `dev-api`) still authenticate native calls.
     */
    fun resolveSessionBaseUrl(): String {
        val cm = runCatching { CookieManager.getInstance() }.getOrNull()
        val api = apiBase()
        val web = baseOrigin()
        val apiCookie = runCatching { cm?.getCookie(api) }.getOrNull()
        if (!apiCookie.isNullOrEmpty() && apiCookie.contains("coastal_session")) {
            return api
        }
        val webCookie = runCatching { cm?.getCookie(web) }.getOrNull()
        if (!webCookie.isNullOrEmpty() && webCookie.contains("coastal_session")) {
            return web
        }
        return api
    }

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

/**
 * Attaches the Cookie for `targetOrigin` (if present) PLUS persisted per-device credentials
 * (`X-Device-Id`, `X-Device-Credential`) so background FCM calls stay authenticated even
 * when WebView cookies live on `BASE_URL` rather than `API_URL`.
 */
fun Request.Builder.withDeviceAuth(context: Context, targetOrigin: String): Request.Builder {
    val cookie = runCatching { CookieManager.getInstance().getCookie(targetOrigin) }.getOrNull()
    if (!cookie.isNullOrEmpty()) {
        header("Cookie", cookie)
    }
    val prefs = context.getSharedPreferences(CoastalFirebaseMessagingService.PREFS_NAME, Context.MODE_PRIVATE)
    val deviceKey = prefs.getString(CoastalFirebaseMessagingService.KEY_DEVICE_KEY, "") ?: ""
    val deviceId = prefs.getString(CoastalFirebaseMessagingService.KEY_DEVICE_ID, "") ?: ""
    val deviceCred = prefs.getString(CoastalFirebaseMessagingService.KEY_DEVICE_CREDENTIAL, "") ?: ""
    val effectiveId = if (deviceKey.isNotEmpty()) deviceKey else deviceId
    if (effectiveId.isNotEmpty()) {
        header("X-Device-Id", effectiveId)
    }
    if (deviceCred.isNotEmpty()) {
        header("X-Device-Credential", deviceCred)
    }
    return this
}
