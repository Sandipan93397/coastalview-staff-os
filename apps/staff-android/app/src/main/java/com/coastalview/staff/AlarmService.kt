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
        const val EXTRA_IS_TEST = "is_test"
        const val EXTRA_DELIVERY_MODE = "delivery_mode"

        var isAlarmRunning = false
            private set

        fun stopAlarm(context: Context) {
            try {
                context.stopService(Intent(context, AlarmService::class.java))
            } catch (e: Exception) {
                Log.w(TAG, "stopService failed cleanly: ${e.message}")
            }
        }
    }

    private var mediaPlayer: MediaPlayer? = null
    private var vibrator: Vibrator? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var currentDeliveryMode: String = ""
    private val autoSilenceHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private val autoSilenceRunnable = Runnable {
        Log.i(TAG, "Max alarm ring duration reached; silencing loud ring.")
        stopSelf()
    }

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

        val alarmId = intent?.getStringExtra(EXTRA_ALARM_ID) ?: ""
        val room = intent?.getStringExtra(EXTRA_ROOM) ?: "ROOM"
        val guest = intent?.getStringExtra(EXTRA_GUEST_NAME) ?: "Guest"
        val category = intent?.getStringExtra(EXTRA_CATEGORY) ?: "NEW ORDER"
        val items = intent?.getStringExtra(EXTRA_ITEMS) ?: "Urgent order requires action"
        val payment = intent?.getStringExtra(EXTRA_PAYMENT) ?: "Pending"
        val verification = intent?.getStringExtra(EXTRA_VERIFICATION) ?: "verified"
        val isTest = intent?.getBooleanExtra(EXTRA_IS_TEST, false) ?: false
        val deliveryMode = intent?.getStringExtra(EXTRA_DELIVERY_MODE) ?: "ring_critical"

        val notification = buildOngoingNotification(alarmId, room, guest, category, items, payment, verification, isTest)

        acquireWakeLock()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        // Explicitly launch AlarmActivity when unlocked or allowed so it does not stay only as a notification
        try {
            val activityIntent = Intent(this, AlarmActivity::class.java).apply {
                putExtra(EXTRA_ALARM_ID, alarmId)
                putExtra(EXTRA_ROOM, room)
                putExtra(EXTRA_GUEST_NAME, guest)
                putExtra(EXTRA_CATEGORY, category)
                putExtra(EXTRA_ITEMS, items)
                putExtra(EXTRA_PAYMENT, payment)
                putExtra(EXTRA_VERIFICATION, verification)
                putExtra(EXTRA_IS_TEST, isTest)
                setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            startActivity(activityIntent)
        } catch (e: Exception) {
            Log.w(TAG, "Direct startActivity blocked by OS (relying on fullScreenIntent): ${e.message}")
        }

        startRinging(isTest, deliveryMode)
        startVibrating()

        // Hard safety limit on loud ringing: 10s for test, 30s for urgent, 120s for critical
        autoSilenceHandler.removeCallbacks(autoSilenceRunnable)
        val maxRingMs = when {
            isTest -> 10_000L
            deliveryMode == "ring_urgent" -> 30_000L
            else -> 120_000L
        }
        autoSilenceHandler.postDelayed(autoSilenceRunnable, maxRingMs)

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

    private fun startRinging(isTest: Boolean = false, deliveryMode: String = "ring_critical") {
        try {
            if (mediaPlayer != null) {
                if (currentDeliveryMode == deliveryMode) return
                try {
                    mediaPlayer?.stop()
                    mediaPlayer?.release()
                } catch (_: Exception) {}
                mediaPlayer = null
            }
            currentDeliveryMode = deliveryMode

            var alertUri: Uri? = if (isTest) {
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            } else {
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            }
            if (alertUri == null) {
                alertUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            }
            if (alertUri == null) {
                alertUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            }

            mediaPlayer = MediaPlayer().apply {
                setDataSource(applicationContext, alertUri!!)
                val audioAttributes = AudioAttributes.Builder()
                    .setUsage(if (isTest) AudioAttributes.USAGE_NOTIFICATION else AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
                setAudioAttributes(audioAttributes)
                isLooping = deliveryMode != "chime_normal" && !isTest
                prepare()
                start()
            }
            Log.i(TAG, "Alarm sound started (isTest=$isTest, mode=$deliveryMode)")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to start looping alarm audio: ${e.message}")
            try {
                val fallbackUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                if (fallbackUri != null) {
                    mediaPlayer = MediaPlayer().apply {
                        setDataSource(applicationContext, fallbackUri)
                        setAudioAttributes(
                            AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_ALARM)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                .build()
                        )
                        isLooping = !isTest
                        prepare()
                        start()
                    }
                }
            } catch (_: Exception) {}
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
        alarmId: String,
        room: String,
        guest: String,
        category: String,
        items: String,
        payment: String,
        verification: String,
        isTest: Boolean
    ): Notification {
        // Intent to launch the full-screen AlarmActivity over lock screen
        val fullScreenIntent = Intent(this, AlarmActivity::class.java).apply {
            data = Uri.parse("coastalalarm://${if (alarmId.isNotEmpty()) alarmId else "local"}")
            putExtra(EXTRA_ALARM_ID, alarmId)
            putExtra(EXTRA_ROOM, room)
            putExtra(EXTRA_GUEST_NAME, guest)
            putExtra(EXTRA_CATEGORY, category)
            putExtra(EXTRA_ITEMS, items)
            putExtra(EXTRA_PAYMENT, payment)
            putExtra(EXTRA_VERIFICATION, verification)
            putExtra(EXTRA_IS_TEST, isTest)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }

        val fullScreenPendingIntent = PendingIntent.getActivity(
            this,
            if (alarmId.isNotEmpty()) alarmId.hashCode() else 101,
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
        autoSilenceHandler.removeCallbacks(autoSilenceRunnable)
        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(NOTIFICATION_ID)
        } catch (_: Exception) {}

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
