package com.coastalview.staff

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import androidx.core.app.NotificationCompat

class AlarmService : Service() {

    companion object {
        const val TAG = "AlarmService"
        const val CHANNEL_ID = "coastal_staff_alarm_channel"
        const val CHANNEL_NAME = "Critical Hotel Alarms"
        const val NOTIFICATION_ID = 9999

        const val ACTION_START_ALARM = "com.coastalview.staff.START_ALARM"
        const val ACTION_STOP_ALARM = "com.coastalview.staff.STOP_ALARM"

        const val EXTRA_ALARM_ID = "alarm_id"
        const val EXTRA_ROOM = "room_number"
        const val EXTRA_GUEST_NAME = "guest_name"
        const val EXTRA_ITEMS = "order_items"
        const val EXTRA_PAYMENT = "payment_choice"
        const val EXTRA_CATEGORY = "category"
        const val EXTRA_VERIFICATION = "verification"

        var isAlarmRunning = false
            private set

        fun stopAlarm(context: Context) {
            val intent = Intent(context, AlarmService::class.java).apply {
                action = ACTION_STOP_ALARM
            }
            context.startService(intent)
        }
    }

    private var mediaPlayer: MediaPlayer? = null
    private var vibrator: Vibrator? = null
    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        acquireWakeLock()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACTION_START_ALARM

        if (action == ACTION_STOP_ALARM) {
            Log.i(TAG, "Stopping alarm requested")
            stopSelf()
            return START_NOT_STICKY
        }

        isAlarmRunning = true

        val room = intent?.getStringExtra(EXTRA_ROOM) ?: "ROOM 204"
        val guest = intent?.getStringExtra(EXTRA_GUEST_NAME) ?: "Rohan Sharma"
        val category = intent?.getStringExtra(EXTRA_CATEGORY) ?: "NEW GUEST ORDER"
        val items = intent?.getStringExtra(EXTRA_ITEMS) ?: "2x Prawn Malai Curry\n1x Steamed Basmati Rice\n2x Mineral Water 1L"
        val payment = intent?.getStringExtra(EXTRA_PAYMENT) ?: "Pay at Delivery (Cash)"
        val verification = intent?.getStringExtra(EXTRA_VERIFICATION) ?: "verified"

        val notification = buildOngoingNotification(room, guest, category, items, payment, verification)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        startRinging()
        startVibrating()

        return START_STICKY
    }

    private fun acquireWakeLock() {
        try {
            val powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = powerManager.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                "CoastalStaff:AlarmWakeLock"
            ).apply {
                acquire(10 * 60 * 1000L) // 10 minutes max safety limit
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to acquire WakeLock: ${e.message}")
        }
    }

    private fun startRinging() {
        try {
            if (mediaPlayer != null) return

            var alertUri: Uri? = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            if (alertUri == null) {
                alertUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            }
            if (alertUri == null) {
                alertUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            }

            mediaPlayer = MediaPlayer().apply {
                setDataSource(applicationContext, alertUri!!)
                val audioAttributes = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
                setAudioAttributes(audioAttributes)
                isLooping = true
                prepare()
                start()
            }
            Log.i(TAG, "Alarm sound looping started on USAGE_ALARM stream")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to start looping alarm audio: ${e.message}")
        }
    }

    private fun startVibrating() {
        try {
            vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                vm.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }

            val pattern = longArrayOf(0, 800, 400, 800, 400)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator?.vibrate(VibrationEffect.createWaveform(pattern, 0)) // 0 = repeat from start
            } else {
                @Suppress("DEPRECATION")
                vibrator?.vibrate(pattern, 0)
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to start looping vibration: ${e.message}")
        }
    }

    private fun buildOngoingNotification(
        room: String,
        guest: String,
        category: String,
        items: String,
        payment: String,
        verification: String
    ): Notification {
        // Intent to launch the full-screen AlarmActivity over lock screen
        val fullScreenIntent = Intent(this, AlarmActivity::class.java).apply {
            putExtra(EXTRA_ROOM, room)
            putExtra(EXTRA_GUEST_NAME, guest)
            putExtra(EXTRA_CATEGORY, category)
            putExtra(EXTRA_ITEMS, items)
            putExtra(EXTRA_PAYMENT, payment)
            putExtra(EXTRA_VERIFICATION, verification)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }

        val fullScreenPendingIntent = PendingIntent.getActivity(
            this,
            101,
            fullScreenIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        // Stop Action for ongoing notification
        val stopIntent = Intent(this, AlarmService::class.java).apply {
            action = ACTION_STOP_ALARM
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            102,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher)
            .setLargeIcon(android.graphics.BitmapFactory.decodeResource(resources, R.drawable.logo))
            .setContentTitle("🚨 $room - $category")
            .setContentText("$guest • $items")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setContentIntent(fullScreenPendingIntent)
            .setFullScreenIntent(fullScreenPendingIntent, true)
            .addAction(R.drawable.ic_launcher, "ACCEPT", fullScreenPendingIntent)
            .addAction(R.drawable.ic_launcher, "REJECT", stopPendingIntent)
            .build()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val audioAttributes = AudioAttributes.Builder()
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .setUsage(AudioAttributes.USAGE_ALARM)
                .build()

            val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)

            val channel = NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Urgent Coastal View alarms that play aloud on lock screen"
                enableLights(true)
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 800, 400, 800, 400)
                setSound(soundUri, audioAttributes)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setBypassDnd(true)
            }

            val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            notificationManager.createNotificationChannel(channel)
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        isAlarmRunning = false

        try {
            mediaPlayer?.stop()
            mediaPlayer?.release()
            mediaPlayer = null
        } catch (e: Exception) {
            Log.e(TAG, "Error stopping media player: ${e.message}")
        }

        try {
            vibrator?.cancel()
            vibrator = null
        } catch (e: Exception) {
            Log.e(TAG, "Error stopping vibrator: ${e.message}")
        }

        try {
            if (wakeLock?.isHeld == true) {
                wakeLock?.release()
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error releasing wakeLock: ${e.message}")
        }

        Log.i(TAG, "AlarmService stopped completely")
    }
}
