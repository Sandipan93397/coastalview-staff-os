package com.coastalview.staff

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.google.android.material.button.MaterialButton
import com.google.firebase.messaging.FirebaseMessaging
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URI
import java.util.concurrent.TimeUnit

class ShellActivity : AppCompatActivity() {

    private lateinit var swipeRefreshLayout: SwipeRefreshLayout
    private lateinit var webView: WebView
    private lateinit var loadingProgressBar: ProgressBar
    private lateinit var offlineContainer: LinearLayout
    private lateinit var btnRetry: MaterialButton
    private lateinit var readinessBanner: LinearLayout
    private lateinit var tvReadinessWarning: TextView
    private lateinit var btnFixReadiness: MaterialButton

    private val foregroundHeartbeatHandler = Handler(Looper.getMainLooper())
    private val foregroundHeartbeatRunnable = object : Runnable {
        override fun run() {
            sendForegroundHeartbeat()
            foregroundHeartbeatHandler.postDelayed(this, 60_000L)
        }
    }

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermissionRequest: PermissionRequest? = null
    private var lastNativeAlarmId: String = ""
    private var lastNativeCritical: Boolean = false

    private val filePickerLauncher: ActivityResultLauncher<Intent> =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (filePathCallback == null) return@registerForActivityResult
            val results = if (result.resultCode == RESULT_OK && result.data != null) {
                val dataUri = result.data?.data
                val clipData = result.data?.clipData
                if (clipData != null) {
                    Array(clipData.itemCount) { i -> clipData.getItemAt(i).uri }
                } else if (dataUri != null) {
                    arrayOf(dataUri)
                } else {
                    null
                }
            } else {
                null
            }
            filePathCallback?.onReceiveValue(results)
            filePathCallback = null
        }

    private val cameraPermissionLauncher: ActivityResultLauncher<String> =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { isGranted ->
            pendingPermissionRequest?.let { request ->
                if (isGranted) {
                    request.grant(request.resources)
                } else {
                    request.deny()
                    Toast.makeText(this, "Camera permission denied", Toast.LENGTH_SHORT).show()
                }
                pendingPermissionRequest = null
            }
        }

    private val notificationPermissionLauncher: ActivityResultLauncher<String> =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { isGranted ->
            if (isGranted) {
                Log.i("ShellActivity", "Notification permission granted")
                fetchAndRegisterFcmToken()
            } else {
                Toast.makeText(this, "Notification permission is required for alarm pushes", Toast.LENGTH_LONG).show()
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_shell)

        swipeRefreshLayout = findViewById(R.id.swipeRefreshLayout)
        webView = findViewById(R.id.webView)
        loadingProgressBar = findViewById(R.id.loadingProgressBar)
        offlineContainer = findViewById(R.id.offlineContainer)
        btnRetry = findViewById(R.id.btnRetry)
        readinessBanner = findViewById(R.id.readinessBanner)
        tvReadinessWarning = findViewById(R.id.tvReadinessWarning)
        btnFixReadiness = findViewById(R.id.btnFixReadiness)

        btnFixReadiness.setOnClickListener {
            showReadinessDialog()
        }

        setupCookieManager()
        setupWebView()
        setupSwipeRefresh()
        setupBackNavigation()
        setupOfflineRetry()

        CoastalFirebaseMessagingService.createNotificationChannel(this)
        val isRegistered = CoastalFirebaseMessagingService.isDeviceRegistered(this)
        Log.i("ShellActivity", "Native device registration check on launch: registered=$isRegistered")
        checkNotificationPermissionAndFetchToken()
        scheduleBackgroundHeartbeatWorker()
        checkForAppUpdate(manual = false)

        if (savedInstanceState == null) {
            val initialUrl = resolveInitialUrl()
            webView.loadUrl(initialUrl)
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    override fun onResume() {
        super.onResume()
        checkReadinessAndRefreshBanner()
        foregroundHeartbeatHandler.post(foregroundHeartbeatRunnable)
        // Notify WebView to resync live KDS & alarms whenever app returns to foreground
        webView.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('coastal:app-resume'));",
            null
        )
    }

    private fun showTestAlarmDialog() {
        val options = arrayOf(
            "⚡ Test Alarm Now",
            "⏱️ Test Alarm in 10 Seconds (Lock phone to test)",
            "📲 Send Server Push (Test Closed App)",
            "🛡️ Device Alarm Readiness Status",
            "🔄 Check for Online App Update"
        )

        AlertDialog.Builder(this)
            .setTitle("🚨 Alarm & Push Testing")
            .setItems(options) { _, which ->
                when (which) {
                    0 -> triggerLocalAlarmNow()
                    1 -> scheduleLocalAlarmIn10Seconds()
                    2 -> triggerTestPush()
                    3 -> showReadinessDialog()
                    4 -> checkForAppUpdate(manual = true)
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun triggerLocalAlarmNow() {
        val intent = Intent(this, AlarmService::class.java).apply {
            action = AlarmService.ACTION_START_ALARM
            putExtra(AlarmService.EXTRA_IS_TEST, true)
            putExtra(AlarmService.EXTRA_ROOM, "TEST (LOCAL ONLY)")
            putExtra(AlarmService.EXTRA_GUEST_NAME, "Test Device Check")
            putExtra(AlarmService.EXTRA_CATEGORY, "TEST ALARM · LOCAL ONLY")
            putExtra(AlarmService.EXTRA_ITEMS, "Local phone buzzer & lock-screen test.\nNo server record or other device affected.")
            putExtra(AlarmService.EXTRA_PAYMENT, "TEST ONLY")
            putExtra(AlarmService.EXTRA_VERIFICATION, "verified")
        }
        ContextCompat.startForegroundService(this, intent)

        // Also launch full screen activity immediately
        val activityIntent = Intent(this, AlarmActivity::class.java).apply {
            putExtra(AlarmService.EXTRA_IS_TEST, true)
            putExtra(AlarmService.EXTRA_ROOM, "TEST (LOCAL ONLY)")
            putExtra(AlarmService.EXTRA_GUEST_NAME, "Test Device Check")
            putExtra(AlarmService.EXTRA_CATEGORY, "TEST ALARM · LOCAL ONLY")
            putExtra(AlarmService.EXTRA_ITEMS, "Local phone buzzer & lock-screen test.\nNo server record or other device affected.")
            putExtra(AlarmService.EXTRA_PAYMENT, "TEST ONLY")
            putExtra(AlarmService.EXTRA_VERIFICATION, "verified")
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        startActivity(activityIntent)
    }

    private fun scheduleLocalAlarmIn10Seconds() {
        val alarmManager = getSystemService(Context.ALARM_SERVICE) as AlarmManager

        val intent = Intent(this, AlarmReceiver::class.java).apply {
            action = AlarmReceiver.ACTION_SCHEDULED_TEST_ALARM
        }

        val pendingIntent = PendingIntent.getBroadcast(
            this,
            201,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val triggerAtMillis = SystemClock.elapsedRealtime() + 10_000L

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            alarmManager.setExactAndAllowWhileIdle(
                AlarmManager.ELAPSED_REALTIME_WAKEUP,
                triggerAtMillis,
                pendingIntent
            )
        } else {
            alarmManager.setExact(
                AlarmManager.ELAPSED_REALTIME_WAKEUP,
                triggerAtMillis,
                pendingIntent
            )
        }

        Toast.makeText(
            this,
            "Alarm scheduled for 10 seconds from now! Lock your phone now to test.",
            Toast.LENGTH_LONG
        ).show()
    }

    private fun checkNotificationPermissionAndFetchToken() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
                fetchAndRegisterFcmToken()
            } else {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        } else {
            fetchAndRegisterFcmToken()
        }
    }

    private fun fetchAndRegisterFcmToken() {
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            if (task.isSuccessful && task.result != null) {
                val token = task.result
                Log.i("ShellActivity", "FCM token retrieved: $token")
                CoastalFirebaseMessagingService.sendRegistrationToServer(this, token)
            } else {
                Log.w("ShellActivity", "Fetching FCM registration token failed", task.exception)
            }
        }
    }

    private fun resolveInitialUrl(): String {
        val base = BuildConfig.BASE_URL.trimEnd('/')
        val cookie = CookieManager.getInstance().getCookie(base)
        val ver = BuildConfig.VERSION_CODE
        // Versioned entry URL ensures WebView never serves an outdated app shell after update
        return if (cookie?.contains("coastal_session") == true) {
            "$base/?v=$ver"
        } else {
            "$base/login?v=$ver"
        }
    }

    private fun setupCookieManager() {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)
    }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun setupWebView() {
        val prefs = getSharedPreferences("shell_cache_prefs", Context.MODE_PRIVATE)
        val lastVer = prefs.getInt("last_version_code", -1)
        if (lastVer != BuildConfig.VERSION_CODE) {
            webView.clearCache(true)
            prefs.edit().putInt("last_version_code", BuildConfig.VERSION_CODE).apply()
        }

        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.cacheMode = WebSettings.LOAD_NO_CACHE
        settings.allowFileAccess = false
        settings.allowContentAccess = true
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.userAgentString = "${settings.userAgentString} CoastalViewStaffApp/${BuildConfig.VERSION_NAME}"

        webView.addJavascriptInterface(object {
            @JavascriptInterface
            fun triggerAlarmNow() {
                runOnUiThread { triggerLocalAlarmNow() }
            }

            @JavascriptInterface
            fun triggerAlarmIn10Seconds() {
                runOnUiThread { scheduleLocalAlarmIn10Seconds() }
            }

            @JavascriptInterface
            fun sendTestPush() {
                runOnUiThread { triggerTestPush() }
            }

            @JavascriptInterface
            fun onAlarmStateChanged(isRinging: Boolean, isCritical: Boolean, title: String) {
                onAlarmStateChangedV2(isRinging, isCritical, title, "", "", "", "")
            }

            @JavascriptInterface
            fun onAlarmStateChangedV2(
                isRinging: Boolean,
                isCritical: Boolean,
                title: String,
                alarmId: String,
                items: String,
                room: String,
                guest: String
            ) {
                runOnUiThread {
                    if (isRinging) {
                        val isNewAlarm = alarmId != lastNativeAlarmId || isCritical != lastNativeCritical
                        if (!AlarmService.isAlarmRunning || isNewAlarm) {
                            lastNativeAlarmId = alarmId
                            lastNativeCritical = isCritical
                            val intent = Intent(this@ShellActivity, AlarmService::class.java).apply {
                                action = AlarmService.ACTION_START_ALARM
                                if (alarmId.isNotBlank()) putExtra(AlarmService.EXTRA_ALARM_ID, alarmId)
                                putExtra(
                                    AlarmService.EXTRA_ROOM,
                                    if (room.isNotBlank()) room else if (title.isNotBlank()) title else "ACTIVE ALARM"
                                )
                                putExtra(AlarmService.EXTRA_CATEGORY, if (isCritical) "CRITICAL ALARM" else "HOTEL STAFF ALARM")
                                putExtra(AlarmService.EXTRA_DELIVERY_MODE, if (isCritical) "ring_critical" else "ring_urgent")
                                if (items.isNotBlank()) putExtra(AlarmService.EXTRA_ITEMS, items)
                                if (guest.isNotBlank()) putExtra(AlarmService.EXTRA_GUEST_NAME, guest)
                            }
                            ContextCompat.startForegroundService(this@ShellActivity, intent)
                        }
                    } else {
                        lastNativeAlarmId = ""
                        if (AlarmService.isAlarmRunning) {
                            AlarmService.stopAlarm(this@ShellActivity)
                        }
                    }
                }
            }

            @JavascriptInterface
            fun syncDeviceRegistration() {
                runOnUiThread {
                    CookieManager.getInstance().flush()
                    fetchAndRegisterFcmToken()
                }
            }

            @JavascriptInterface
            fun onLoggedOut() {
                CoastalFirebaseMessagingService.clearDeviceAuth(this@ShellActivity)
            }

            @JavascriptInterface
            fun checkAlarmPermissions() {
                runOnUiThread { showReadinessDialog() }
            }

            @JavascriptInterface
            fun stopAlarmNow() {
                runOnUiThread {
                    AlarmService.stopAlarm(this@ShellActivity)
                }
            }

            @JavascriptInterface
            fun getFcmToken(): String {
                val prefs = getSharedPreferences(CoastalFirebaseMessagingService.PREFS_NAME, Context.MODE_PRIVATE)
                return prefs.getString(CoastalFirebaseMessagingService.KEY_FCM_TOKEN, "") ?: ""
            }

            @JavascriptInterface
            fun isDeviceRegistered(): Boolean {
                return CoastalFirebaseMessagingService.isDeviceRegistered(this@ShellActivity)
            }

            @JavascriptInterface
            fun getDeviceId(): String {
                return CoastalFirebaseMessagingService.getRegisteredDeviceId(this@ShellActivity)
            }

            @JavascriptInterface
            fun getDeviceModel(): String {
                return "${Build.MANUFACTURER} ${Build.MODEL}"
            }

            @JavascriptInterface
            fun getReadinessJson(): String {
                val status = getReadinessStatus()
                return JSONObject().apply {
                    put("notificationsGranted", status.notificationsGranted)
                    put("fullScreenGranted", status.fullScreenGranted)
                    put("batteryOptimizationsIgnored", status.batteryOptimizationsIgnored)
                    put("alarmVolumePercent", status.alarmVolumePercent)
                }.toString()
            }

            @JavascriptInterface
            fun checkForAppUpdate() {
                runOnUiThread { checkForAppUpdate(manual = true) }
            }

            @JavascriptInterface
            fun getAppVersionName(): String = BuildConfig.VERSION_NAME

            @JavascriptInterface
            fun getAppVersionCode(): Int = BuildConfig.VERSION_CODE
        }, "CoastalStaffNative")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url ?: return false

                val baseUri = try {
                    URI(BuildConfig.BASE_URL)
                } catch (e: Exception) {
                    null
                }

                val isSameHost = (baseUri != null && url.host == baseUri.host) || ApiConfig.isTrustedHost(url.host)
                val isHttp = url.scheme == "http" || url.scheme == "https"

                if (isHttp && isSameHost) {
                    return false
                }

                return try {
                    val intent = Intent(Intent.ACTION_VIEW, url)
                    startActivity(intent)
                    true
                } catch (e: ActivityNotFoundException) {
                    Toast.makeText(this@ShellActivity, "No app available to handle this link", Toast.LENGTH_SHORT).show()
                    true
                }
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                loadingProgressBar.visibility = View.VISIBLE
                loadingProgressBar.progress = 10
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                loadingProgressBar.visibility = View.GONE
                swipeRefreshLayout.isRefreshing = false
                CookieManager.getInstance().flush()
                fetchAndRegisterFcmToken()
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    showOfflineView()
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                loadingProgressBar.progress = newProgress
                if (newProgress >= 100) {
                    loadingProgressBar.visibility = View.GONE
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val requestedResources = request.resources
                var needsCamera = false
                for (resource in requestedResources) {
                    if (resource == PermissionRequest.RESOURCE_VIDEO_CAPTURE) {
                        needsCamera = true
                        break
                    }
                }

                if (needsCamera) {
                    if (ContextCompat.checkSelfPermission(this@ShellActivity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(request.resources)
                    } else {
                        pendingPermissionRequest = request
                        cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                    }
                } else {
                    request.grant(request.resources)
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@ShellActivity.filePathCallback?.onReceiveValue(null)
                this@ShellActivity.filePathCallback = filePathCallback

                val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                    type = "*/*"
                    addCategory(Intent.CATEGORY_OPENABLE)
                }

                return try {
                    filePickerLauncher.launch(intent)
                    true
                } catch (e: ActivityNotFoundException) {
                    this@ShellActivity.filePathCallback = null
                    Toast.makeText(this@ShellActivity, "Cannot open file picker", Toast.LENGTH_SHORT).show()
                    false
                }
            }
        }
    }

    fun triggerTestPush() {
        val prefs = getSharedPreferences(CoastalFirebaseMessagingService.PREFS_NAME, Context.MODE_PRIVATE)
        val token = prefs.getString(CoastalFirebaseMessagingService.KEY_FCM_TOKEN, "")
        val baseUrl = ApiConfig.apiBase()
        val endpoint = "$baseUrl/api/v1/devices/push/test"

        val json = JSONObject().apply {
            put("fcmToken", token)
        }

        val client = OkHttpClient()
        val mediaType = "application/json; charset=utf-8".toMediaType()
        val requestBody = json.toString().toRequestBody(mediaType)

        val request = Request.Builder().withApiAccess()
            .url(endpoint)
            .post(requestBody)
            .build()

        Toast.makeText(this, "Sending test push... Swipe app to test closed background reception!", Toast.LENGTH_LONG).show()

        client.newCall(request).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                runOnUiThread {
                    Toast.makeText(this@ShellActivity, "Push failed: ${e.message}", Toast.LENGTH_SHORT).show()
                }
            }

            override fun onResponse(call: Call, response: Response) {
                runOnUiThread {
                    if (response.isSuccessful) {
                        Toast.makeText(this@ShellActivity, "Push dispatched from server!", Toast.LENGTH_SHORT).show()
                    } else {
                        Toast.makeText(this@ShellActivity, "Server returned: ${response.code}", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        })
    }

    private fun setupSwipeRefresh() {
        swipeRefreshLayout.setColorSchemeResources(R.color.primary_navy, R.color.teal_accent)
        swipeRefreshLayout.setOnRefreshListener {
            webView.reload()
        }

        swipeRefreshLayout.viewTreeObserver.addOnScrollChangedListener {
            swipeRefreshLayout.isEnabled = (webView.scrollY == 0)
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    private fun setupOfflineRetry() {
        btnRetry.setOnClickListener {
            offlineContainer.visibility = View.GONE
            webView.visibility = View.VISIBLE
            val currentUrl = webView.url ?: resolveInitialUrl()
            webView.loadUrl(currentUrl)
        }
    }

    private fun showOfflineView() {
        webView.visibility = View.GONE
        offlineContainer.visibility = View.VISIBLE
        loadingProgressBar.visibility = View.GONE
        swipeRefreshLayout.isRefreshing = false
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onPause() {
        super.onPause()
        foregroundHeartbeatHandler.removeCallbacks(foregroundHeartbeatRunnable)
        CookieManager.getInstance().flush()
    }

    data class ReadinessStatus(
        val notificationsGranted: Boolean,
        val fullScreenGranted: Boolean,
        val batteryOptimizationsIgnored: Boolean,
        val alarmVolumePercent: Int
    )

    private fun getReadinessStatus(): ReadinessStatus {
        val notifs = NotificationManagerCompat.from(this).areNotificationsEnabled()

        val fullScreen = if (Build.VERSION.SDK_INT >= 34) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.canUseFullScreenIntent()
        } else {
            true
        }

        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        val batteryIgnored = pm.isIgnoringBatteryOptimizations(packageName)

        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val currentVol = am.getStreamVolume(AudioManager.STREAM_ALARM)
        val maxVol = am.getStreamMaxVolume(AudioManager.STREAM_ALARM)
        val volPct = if (maxVol > 0) (currentVol * 100 / maxVol) else 100

        return ReadinessStatus(notifs, fullScreen, batteryIgnored, volPct)
    }

    private fun checkReadinessAndRefreshBanner() {
        val status = getReadinessStatus()
        val issues = mutableListOf<String>()

        if (!status.notificationsGranted) issues.add("Notifications disabled")
        if (!status.fullScreenGranted) issues.add("Full-screen alarms restricted")
        if (!status.batteryOptimizationsIgnored) issues.add("Battery optimization active")
        if (status.alarmVolumePercent == 0) issues.add("Alarm volume muted")
        else if (status.alarmVolumePercent < 40) issues.add("Alarm volume low (${status.alarmVolumePercent}%)")

        if (issues.isNotEmpty()) {
            tvReadinessWarning.text = "⚠️ Alarm Warning: ${issues.joinToString(", ")}"
            readinessBanner.visibility = View.VISIBLE
        } else {
            readinessBanner.visibility = View.GONE
        }
    }

    private fun showReadinessDialog() {
        val status = getReadinessStatus()

        val notifStr = if (status.notificationsGranted) "✅ Notifications: Granted" else "❌ Notifications: Disabled (Tap to Enable)"
        val fullScreenStr = if (status.fullScreenGranted) "✅ Full-Screen Wake-up: Allowed" else "❌ Full-Screen Alarms: Restricted (Tap to Enable)"
        val batteryStr = if (status.batteryOptimizationsIgnored) "✅ Battery Optimizations: Unrestricted" else "⚠️ Battery Optimization: Restricted (Tap to Exempt)"
        val volumeStr = if (status.alarmVolumePercent >= 50) "✅ Alarm Stream Volume: ${status.alarmVolumePercent}%" else if (status.alarmVolumePercent > 0) "⚠️ Alarm Stream Volume: Low (${status.alarmVolumePercent}%) (Tap to Maximize)" else "❌ Alarm Stream Volume: MUTED (Tap to Maximize)"

        val items = arrayOf(notifStr, fullScreenStr, batteryStr, volumeStr)

        AlertDialog.Builder(this)
            .setTitle("🛡️ Staff Device Alarm Readiness")
            .setItems(items) { _, which ->
                when (which) {
                    0 -> openNotificationSettings()
                    1 -> openFullScreenSettings()
                    2 -> requestIgnoreBatteryOptimizations()
                    3 -> maximizeAlarmVolume()
                }
            }
            .setPositiveButton("Done") { _, _ -> checkReadinessAndRefreshBanner() }
            .show()
    }

    private fun openNotificationSettings() {
        try {
            val intent = Intent().apply {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    action = Settings.ACTION_APP_NOTIFICATION_SETTINGS
                    putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                } else {
                    action = "android.settings.APP_NOTIFICATION_SETTINGS"
                    putExtra("app_package", packageName)
                    putExtra("app_uid", applicationInfo.uid)
                }
            }
            startActivity(intent)
        } catch (e: Exception) {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        }
    }

    private fun openFullScreenSettings() {
        if (Build.VERSION.SDK_INT >= 34) {
            try {
                val intent = Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT).apply {
                    data = Uri.parse("package:$packageName")
                }
                startActivity(intent)
                return
            } catch (e: Exception) {
                Log.w("ShellActivity", "Cannot open full screen intent settings: ${e.message}")
            }
        }
        Toast.makeText(this, "Full-screen alarm permission is already granted on your Android version", Toast.LENGTH_SHORT).show()
    }

    @SuppressLint("BatteryLife")
    private fun requestIgnoreBatteryOptimizations() {
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        } catch (e: Exception) {
            try {
                val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                startActivity(intent)
            } catch (e2: Exception) {
                Toast.makeText(this, "Please disable battery optimization in device settings", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun maximizeAlarmVolume() {
        try {
            val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val max = am.getStreamMaxVolume(AudioManager.STREAM_ALARM)
            am.setStreamVolume(AudioManager.STREAM_ALARM, max, AudioManager.FLAG_SHOW_UI)
            Toast.makeText(this, "Alarm volume set to 100%!", Toast.LENGTH_SHORT).show()
            checkReadinessAndRefreshBanner()
        } catch (e: Exception) {
            Toast.makeText(this, "Please raise alarm volume using the phone's volume buttons", Toast.LENGTH_SHORT).show()
        }
    }

    private fun scheduleBackgroundHeartbeatWorker() {
        val workRequest = PeriodicWorkRequestBuilder<HeartbeatWorker>(15, TimeUnit.MINUTES).build()
        WorkManager.getInstance(this).enqueueUniquePeriodicWork(
            HeartbeatWorker.WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            workRequest
        )
    }

    private fun sendForegroundHeartbeat() {
        val prefs = getSharedPreferences(CoastalFirebaseMessagingService.PREFS_NAME, Context.MODE_PRIVATE)
        val token = prefs.getString(CoastalFirebaseMessagingService.KEY_FCM_TOKEN, "") ?: ""
        val serverDeviceId = prefs.getString(CoastalFirebaseMessagingService.KEY_DEVICE_ID, "") ?: ""
        val deviceKey = CoastalFirebaseMessagingService.getOrCreateDeviceKey(this)
        val effectiveDeviceId = if (serverDeviceId.isNotEmpty()) serverDeviceId else deviceKey

        if (token.isEmpty() && serverDeviceId.isEmpty()) return

        val (batteryPct, isCharging) = HeartbeatWorker.getBatteryInfo(this)
        val alarmVolume = HeartbeatWorker.getAlarmVolume(this)
        val issues = HeartbeatWorker.collectReadinessIssues(this, alarmVolume)

        val baseUrl = ApiConfig.resolveSessionBaseUrl()
        val endpoint = "$baseUrl/api/v1/devices/push/heartbeat"

        val json = JSONObject().apply {
            put("deviceId", effectiveDeviceId)
            put("fcmToken", token)
            if (batteryPct >= 0) put("batteryLevel", batteryPct)
            put("isCharging", isCharging)
            if (alarmVolume >= 0) put("alarmVolume", alarmVolume)
            put("readinessOk", issues.isEmpty())
            put("readinessIssues", JSONArray(issues))
        }

        val client = OkHttpClient()
        val mediaType = "application/json; charset=utf-8".toMediaType()
        val requestBody = json.toString().toRequestBody(mediaType)

        val reqBuilder = Request.Builder()
            .withApiAccess()
            .withDeviceAuth(this, baseUrl)
            .url(endpoint)
            .post(requestBody)

        client.newCall(reqBuilder.build()).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                Log.d("ShellActivity", "Foreground heartbeat ping failed: ${e.message}")
            }

            override fun onResponse(call: Call, response: Response) {
                response.close()
            }
        })
    }

    private fun checkForAppUpdate(manual: Boolean) {
        val baseUrl = ApiConfig.apiBase()
        val client = OkHttpClient()
        val req = Request.Builder().withApiAccess()
            .url("$baseUrl/api/v1/app/version")
            .get()
            .build()

        client.newCall(req).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (manual) {
                    runOnUiThread {
                        Toast.makeText(this@ShellActivity, "Could not check for updates.", Toast.LENGTH_SHORT).show()
                    }
                }
            }

            override fun onResponse(call: Call, response: Response) {
                val bodyStr = response.body?.string() ?: "{}"
                val code = response.code
                val ok = response.isSuccessful
                response.close()
                if (!ok) {
                    if (manual) {
                        runOnUiThread {
                            Toast.makeText(this@ShellActivity, "Update check failed (HTTP $code).", Toast.LENGTH_SHORT).show()
                        }
                    }
                    return
                }
                try {
                    val json = JSONObject(bodyStr)
                    val remoteCode = json.optInt("versionCode", BuildConfig.VERSION_CODE)
                    val remoteName = json.optString("versionName", BuildConfig.VERSION_NAME)
                    val apkAvailable = json.optBoolean("apkAvailable", false)
                    val downloadPath = json.optString("downloadUrl", "/download/staff.apk")
                    val remoteEpoch = json.optInt("dataEpoch", 0)

                    if (remoteEpoch > 0) {
                        val epochPrefs = getSharedPreferences("coastal_app_prefs", Context.MODE_PRIVATE)
                        val localEpoch = epochPrefs.getInt("last_data_epoch", 0)
                        if (localEpoch > 0 && remoteEpoch != localEpoch) {
                            epochPrefs.edit().putInt("last_data_epoch", remoteEpoch).apply()
                            runOnUiThread {
                                webView.clearCache(true)
                                android.webkit.WebStorage.getInstance().deleteAllData()
                                webView.reload()
                            }
                        } else if (localEpoch == 0) {
                            epochPrefs.edit().putInt("last_data_epoch", remoteEpoch).apply()
                        }
                    }

                    if (apkAvailable && remoteCode > BuildConfig.VERSION_CODE) {
                        val fullDownloadUrl = if (downloadPath.startsWith("http")) downloadPath else "$baseUrl$downloadPath"
                        runOnUiThread {
                            if (isFinishing || isDestroyed) return@runOnUiThread
                            AlertDialog.Builder(this@ShellActivity)
                                .setTitle("Update Available (v$remoteName)")
                                .setMessage("A newer version of Coastal View Staff is available. Update now to get the latest alarm & app fixes.")
                                .setPositiveButton("Update Now") { _, _ ->
                                    downloadAndInstallApk(fullDownloadUrl)
                                }
                                .setNegativeButton("Later", null)
                                .show()
                        }
                    } else if (manual) {
                        val msg = if (!apkAvailable) {
                            "No APK available on server yet (v$remoteName)."
                        } else {
                            "App is up to date (v${BuildConfig.VERSION_NAME})."
                        }
                        runOnUiThread {
                            Toast.makeText(
                                this@ShellActivity,
                                msg,
                                Toast.LENGTH_SHORT
                            ).show()
                        }
                    }
                } catch (_: Exception) {}
            }
        })
    }

    private fun downloadAndInstallApk(apkUrl: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            Toast.makeText(this, "Please allow app installs from Coastal View Staff, then tap Update again.", Toast.LENGTH_LONG).show()
            try {
                val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                    data = Uri.parse("package:$packageName")
                }
                startActivity(intent)
            } catch (_: Exception) {}
            return
        }

        Toast.makeText(this, "Downloading update...", Toast.LENGTH_SHORT).show()
        val client = OkHttpClient()
        val reqBuilder = Request.Builder().withApiAccess().url(apkUrl).get()
        val cookie = try {
            CookieManager.getInstance().getCookie(ApiConfig.apiBase())
        } catch (_: Exception) {
            null
        }
        if (!cookie.isNullOrEmpty()) {
            reqBuilder.addHeader("Cookie", cookie)
        }

        client.newCall(reqBuilder.build()).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                runOnUiThread {
                    Toast.makeText(this@ShellActivity, "Update download failed: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }

            override fun onResponse(call: Call, response: Response) {
                if (!response.isSuccessful) {
                    val code = response.code
                    response.close()
                    runOnUiThread {
                        Toast.makeText(
                            this@ShellActivity,
                            if (code == 401) "Please sign in first, then tap Update." else "Update download failed (HTTP $code).",
                            Toast.LENGTH_LONG
                        ).show()
                    }
                    return
                }
                try {
                    val updatesDir = java.io.File(cacheDir, "updates").apply { mkdirs() }
                    val apkFile = java.io.File(updatesDir, "coastal-staff.apk")
                    response.body?.byteStream()?.use { input ->
                        apkFile.outputStream().use { output -> input.copyTo(output) }
                    }
                    response.close()

                    val apkUri = FileProvider.getUriForFile(
                        this@ShellActivity,
                        "$packageName.fileprovider",
                        apkFile
                    )
                    val installIntent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(apkUri, "application/vnd.android.package-archive")
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    runOnUiThread {
                        startActivity(installIntent)
                    }
                } catch (e: Exception) {
                    runOnUiThread {
                        Toast.makeText(this@ShellActivity, "Failed to install update: ${e.message}", Toast.LENGTH_LONG).show()
                    }
                }
            }
        })
    }
}
