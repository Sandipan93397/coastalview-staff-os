package com.coastalview.staff

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.util.Log
import android.webkit.CookieManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONObject
import java.io.IOException

class CoastalFirebaseMessagingService : FirebaseMessagingService() {

    companion object {
        const val TAG = "CoastalFCM"
        const val CHANNEL_ID = "coastal_staff_alerts"
        const val CHANNEL_NAME = "Coastal Staff Alerts"
        const val SILENT_CHANNEL_ID = "coastal_silent_notices"
        const val SILENT_CHANNEL_NAME = "Coastal Silent Updates"
        const val PREFS_NAME = "staff_device_prefs"
        const val KEY_FCM_TOKEN = "fcm_token"
        const val KEY_DEVICE_ID = "device_id"

        fun createNotificationChannel(context: Context) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                val audioAttributes = AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .build()

                val channel = NotificationChannel(
                    CHANNEL_ID,
                    CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "High-priority alarms and order notifications for hotel staff"
                    enableLights(true)
                    enableVibration(true)
                    vibrationPattern = longArrayOf(0, 500, 250, 500)
                    setSound(soundUri, audioAttributes)
                }

                val notificationManager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                notificationManager.createNotificationChannel(channel)

                val silentChannel = NotificationChannel(
                    SILENT_CHANNEL_ID,
                    SILENT_CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Silent taken-by and queue status notices (no sound)"
                    enableLights(false)
                    enableVibration(false)
                    setSound(null, null)
                }
                notificationManager.createNotificationChannel(silentChannel)
            }
        }

        fun sendRegistrationToServer(context: Context, token: String) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(KEY_FCM_TOKEN, token).apply()

            val baseUrl = ApiConfig.apiBase()
            val endpoint = "$baseUrl/api/v1/devices/push"

            val json = JSONObject().apply {
                put("platform", "android")
                put("fcmToken", token)
                put("appVersion", BuildConfig.VERSION_NAME)
                put("appVersionCode", BuildConfig.VERSION_CODE)
                put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}")
            }

            val client = OkHttpClient()
            val mediaType = "application/json; charset=utf-8".toMediaType()
            val requestBody = json.toString().toRequestBody(mediaType)

            val reqBuilder = Request.Builder().withApiAccess()
                .url(endpoint)
                .post(requestBody)

            val cookie = try {
                CookieManager.getInstance().getCookie(baseUrl)
            } catch (e: Exception) {
                null
            }
            if (!cookie.isNullOrEmpty()) {
                reqBuilder.addHeader("Cookie", cookie)
            }

            val request = reqBuilder.build()

            client.newCall(request).enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    Log.w(TAG, "Failed to register FCM token with server: ${e.message}")
                }

                override fun onResponse(call: Call, response: Response) {
                    response.use {
                        if (response.isSuccessful) {
                            val respBody = response.body?.string() ?: ""
                            try {
                                val respJson = JSONObject(respBody)
                                val deviceId = respJson.optString("deviceId")
                                prefs.edit().putString(KEY_DEVICE_ID, deviceId).apply()
                                Log.i(TAG, "FCM token registered with server successfully. Device ID: $deviceId")
                            } catch (e: Exception) {
                                Log.i(TAG, "FCM token registered with server successfully.")
                            }
                        } else {
                            Log.w(TAG, "Server rejected FCM token: HTTP ${response.code}")
                        }
                    }
                }
            })
        }

        fun isDeviceRegistered(context: Context): Boolean {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return !prefs.getString(KEY_DEVICE_ID, null).isNullOrEmpty() &&
                   !prefs.getString(KEY_FCM_TOKEN, null).isNullOrEmpty()
        }

        fun getRegisteredDeviceId(context: Context): String {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return prefs.getString(KEY_DEVICE_ID, "") ?: ""
        }
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Log.i(TAG, "Received new FCM device token: $token")
        sendRegistrationToServer(applicationContext, token)
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        super.onMessageReceived(remoteMessage)
        Log.i(TAG, "FCM message received from: ${remoteMessage.from}")

        val kind = remoteMessage.data["kind"]

        if (kind == "alarm") {
            val alarmId = remoteMessage.data["alarmId"] ?: ""
            val isTest = remoteMessage.data["isTest"] == "true"
            if (isTest || alarmId.isEmpty()) {
                Log.i(TAG, "Ignoring test or empty-id server alarm push")
                return
            }

            // Drop expired pushes using short server TTL
            val sentAtMs = remoteMessage.data["timestamp"]?.toLongOrNull() ?: 0L
            val ttlSec = remoteMessage.data["ttl"]?.toLongOrNull() ?: 60L
            if (sentAtMs > 0L && (System.currentTimeMillis() - sentAtMs) > ttlSec * 1000L) {
                Log.i(TAG, "Dropping expired FCM alarm push $alarmId (age > ${ttlSec}s)")
                return
            }

            // Device-time verification before starting sound so stale/cancelled/off-duty alarms NEVER ring
            val verifyResult = verifyAlarmWithServer(alarmId)
            if (!verifyResult.allowRing) {
                Log.i(TAG, "Server verify denied alarm $alarmId: ${verifyResult.reason}")
                return
            }

            Log.i(TAG, "Verified active server alarm $alarmId (mode=${verifyResult.deliveryMode})")
            val alarmIntent = Intent(applicationContext, AlarmService::class.java).apply {
                action = AlarmService.ACTION_START_ALARM
                putExtra(AlarmService.EXTRA_ALARM_ID, alarmId)
                putExtra(AlarmService.EXTRA_ROOM, remoteMessage.data["room"] ?: "ROOM")
                putExtra(AlarmService.EXTRA_GUEST_NAME, remoteMessage.data["guest"] ?: "Guest")
                putExtra(AlarmService.EXTRA_CATEGORY, remoteMessage.data["category"] ?: "NEW ALARM")
                putExtra(AlarmService.EXTRA_ITEMS, remoteMessage.data["summary"] ?: "Urgent alarm requires action")
                putExtra(AlarmService.EXTRA_PAYMENT, remoteMessage.data["payment"] ?: "Pending")
                putExtra(AlarmService.EXTRA_VERIFICATION, remoteMessage.data["verification"] ?: "verified")
                putExtra(AlarmService.EXTRA_DELIVERY_MODE, verifyResult.deliveryMode)
                putExtra(AlarmService.EXTRA_IS_TEST, false)
            }
            ContextCompat.startForegroundService(applicationContext, alarmIntent)
            return
        }

        if (kind == "cancel") {
            // Cancel message: another staff member already handled it, silence immediately & remove notification
            Log.i(TAG, "Alarm cancelled by server: ${remoteMessage.data["alarmId"]}")
            AlarmService.stopAlarm(applicationContext)
            NotificationManagerCompat.from(applicationContext).cancel(AlarmService.NOTIFICATION_ID)
            return
        }

        if (kind == "taken_notice") {
            // Silent "Taken by <name>" notice: stop any lingering ring, post silent notification only
            AlarmService.stopAlarm(applicationContext)
            NotificationManagerCompat.from(applicationContext).cancel(AlarmService.NOTIFICATION_ID)
            createNotificationChannel(applicationContext)
            val title = remoteMessage.data["title"] ?: "Job taken"
            val body = remoteMessage.data["body"] ?: "Handled by a colleague"
            val intent = Intent(this, ShellActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingIntent = PendingIntent.getActivity(
                this,
                0,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val silentNotif = NotificationCompat.Builder(this, SILENT_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_launcher)
                .setContentTitle(title)
                .setContentText(body)
                .setSilent(true)
                .setAutoCancel(true)
                .setGroup("coastal_taken_notices")
                .setContentIntent(pendingIntent)
                .build()
            try {
                NotificationManagerCompat.from(this).notify(9001, silentNotif)
            } catch (_: SecurityException) {}
            return
        }

        // Standard notification (e.g. test push or general message)
        createNotificationChannel(applicationContext)
        val title = remoteMessage.data["title"]
            ?: remoteMessage.notification?.title
            ?: "Coastal View Staff Alert"

        val body = remoteMessage.data["body"]
            ?: remoteMessage.notification?.body
            ?: "New notification from hotel management system."

        showNotification(title, body)
    }

    private fun showNotification(title: String, body: String) {
        val intent = Intent(this, ShellActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }

        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setSound(soundUri)
            .setVibrate(longArrayOf(0, 500, 250, 500))
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        try {
            val notificationManager = NotificationManagerCompat.from(this)
            notificationManager.notify(System.currentTimeMillis().toInt(), notification)
        } catch (e: SecurityException) {
            Log.e(TAG, "Missing notification permission to post alert: ${e.message}")
        }
    }

    private data class VerifyResult(val allowRing: Boolean, val deliveryMode: String, val reason: String)

    private fun verifyAlarmWithServer(alarmId: String): VerifyResult {
        val baseUrl = ApiConfig.apiBase()
        val endpoint = "$baseUrl/api/v1/alarms/$alarmId/verify"
        val client = OkHttpClient.Builder()
            .connectTimeout(4, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(4, java.util.concurrent.TimeUnit.SECONDS)
            .build()

        val reqBuilder = Request.Builder().withApiAccess().url(endpoint).get()
        val cookie = try {
            CookieManager.getInstance().getCookie(baseUrl)
        } catch (_: Exception) {
            null
        }
        if (!cookie.isNullOrEmpty()) {
            reqBuilder.addHeader("Cookie", cookie)
        } else {
            return VerifyResult(false, "silent", "no_session_cookie")
        }

        return try {
            client.newCall(reqBuilder.build()).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return VerifyResult(false, "silent", "http_${resp.code}")
                }
                val body = resp.body?.string() ?: "{}"
                val json = JSONObject(body)
                VerifyResult(
                    allowRing = json.optBoolean("allowRing", false),
                    deliveryMode = json.optString("deliveryMode", "silent"),
                    reason = json.optString("reason", "unknown")
                )
            }
        } catch (e: Exception) {
            Log.w(TAG, "Failed device-time alarm verify: ${e.message}")
            VerifyResult(false, "silent", "verify_network_error")
        }
    }
}
