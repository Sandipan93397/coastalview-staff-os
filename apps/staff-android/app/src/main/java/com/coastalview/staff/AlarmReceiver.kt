package com.coastalview.staff

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.content.ContextCompat

class AlarmReceiver : BroadcastReceiver() {

    companion object {
        const val ACTION_SCHEDULED_TEST_ALARM = "com.coastalview.staff.SCHEDULED_TEST_ALARM"
    }

    override fun onReceive(context: Context, intent: Intent?) {
        Log.i("AlarmReceiver", "Scheduled test alarm fired! Starting AlarmService.")

        val serviceIntent = Intent(context, AlarmService::class.java).apply {
            action = AlarmService.ACTION_START_ALARM
            putExtra(AlarmService.EXTRA_IS_TEST, true)
            putExtra(AlarmService.EXTRA_ROOM, "TEST (LOCAL ONLY)")
            putExtra(AlarmService.EXTRA_GUEST_NAME, "Scheduled Test Check")
            putExtra(AlarmService.EXTRA_CATEGORY, "TEST ALARM · 10s LOCAL")
            putExtra(AlarmService.EXTRA_ITEMS, "Local lock-screen test.\nNo server record created.")
            putExtra(AlarmService.EXTRA_PAYMENT, "TEST ONLY")
            putExtra(AlarmService.EXTRA_VERIFICATION, "verified")
        }

        ContextCompat.startForegroundService(context, serviceIntent)
    }
}
