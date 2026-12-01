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
            // High priority server alarm: start looping AlarmService immediately!
            Log.i(TAG, "Starting urgent server alarm for: ${remoteMessage.data["room"]}")
            val alarmIntent = Intent(applicationContext, AlarmService::class.java).apply {
                action = AlarmService.ACTION_START_ALARM
                putExtra(AlarmService.EXTRA_ALARM_ID, remoteMessage.data["alarmId"] ?: "")
                putExtra(AlarmService.EXTRA_ROOM, remoteMessage.data["room"] ?: "ROOM")
                putExtra(AlarmService.EXTRA_GUEST_NAME, remoteMessage.data["guest"] ?: "Guest")
                putExtra(AlarmService.EXTRA_CATEGORY, remoteMessage.data["category"] ?: "NEW ALARM")
                putExtra(AlarmService.EXTRA_ITEMS, remoteMessage.data["summary"] ?: "Urgent alarm requires action")
                putExtra(AlarmService.EXTRA_PAYMENT, remoteMessage.data["payment"] ?: "Pending")
                putExtra(AlarmService.EXTRA_VERIFICATION, remoteMessage.data["verification"] ?: "verified")
            }
            ContextCompat.startForegroundService(applicationContext, alarmIntent)
            return
        }

        if (kind == "cancel") {
            // Cancel message: another staff member already handled it, silence immediately
            Log.i(TAG, "Alarm cancelled by server: ${remoteMessage.data["alarmId"]}")
            AlarmService.stopAlarm(applicationContext)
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
}
