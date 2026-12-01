package com.coastalview.staff

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.os.BatteryManager
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

class HeartbeatWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    companion object {
        const val TAG = "HeartbeatWorker"
        const val WORK_NAME = "coastal_device_heartbeat"

        fun getBatteryInfo(context: Context): Pair<Int, Boolean> {
            val ifilter = IntentFilter(Intent.ACTION_BATTERY_CHANGED)
            val batteryStatus: Intent? = context.registerReceiver(null, ifilter)
            val level = batteryStatus?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
            val scale = batteryStatus?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
            val pct = if (level >= 0 && scale > 0) (level * 100 / scale) else -1
            val status = batteryStatus?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
            val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                    status == BatteryManager.BATTERY_STATUS_FULL
            return Pair(pct, isCharging)
        }

        fun getAlarmVolume(context: Context): Int {
            return try {
                val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                val current = audioManager.getStreamVolume(AudioManager.STREAM_ALARM)
                val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_ALARM)
                if (max > 0) (current * 100 / max) else 100
            } catch (e: Exception) {
                -1
            }
        }
    }

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val prefs = applicationContext.getSharedPreferences(
            CoastalFirebaseMessagingService.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        val fcmToken = prefs.getString(CoastalFirebaseMessagingService.KEY_FCM_TOKEN, "")
        val deviceId = prefs.getString(CoastalFirebaseMessagingService.KEY_DEVICE_ID, "")

        if (fcmToken.isNullOrEmpty() && deviceId.isNullOrEmpty()) {
            Log.d(TAG, "No registered device info; skipping heartbeat")
            return@withContext Result.success()
        }

        val (batteryPct, isCharging) = getBatteryInfo(applicationContext)
        val alarmVolume = getAlarmVolume(applicationContext)

        val baseUrl = ApiConfig.apiBase()
        val endpoint = "$baseUrl/api/v1/devices/push/heartbeat"

        val json = JSONObject().apply {
            put("deviceId", deviceId)
            put("fcmToken", fcmToken)
            if (batteryPct >= 0) put("batteryLevel", batteryPct)
            put("isCharging", isCharging)
            if (alarmVolume >= 0) put("alarmVolume", alarmVolume)
        }

        try {
            val client = OkHttpClient()
            val mediaType = "application/json; charset=utf-8".toMediaType()
            val requestBody = json.toString().toRequestBody(mediaType)
            val request = Request.Builder().withApiAccess()
                .url(endpoint)
                .post(requestBody)
                .build()

            val response = client.newCall(request).execute()
            response.use {
                if (it.isSuccessful) {
                    Log.i(TAG, "Heartbeat successfully delivered to server. Battery: $batteryPct%, Vol: $alarmVolume%")
                    Result.success()
                } else {
                    Log.w(TAG, "Server heartbeat response: ${it.code}")
                    Result.retry()
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Heartbeat network failure: ${e.message}")
            Result.retry()
        }
    }
}
