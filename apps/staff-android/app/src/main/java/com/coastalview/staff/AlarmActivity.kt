package com.coastalview.staff

import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.WindowManager
import android.webkit.CookieManager
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationManagerCompat
import com.google.android.material.button.MaterialButton
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONObject
import java.io.IOException

class AlarmActivity : AppCompatActivity() {

    private lateinit var tvAlarmCategory: TextView
    private lateinit var tvRoomNumber: TextView
    private lateinit var tvGuestName: TextView
    private lateinit var tvVerificationBadge: TextView
    private lateinit var tvOrderItems: TextView
    private lateinit var tvPaymentChoice: TextView
    private lateinit var tvTimer: TextView
    private lateinit var btnAccept: MaterialButton
    private lateinit var btnReject: MaterialButton

    private var secondsElapsed = 0
    private val handler = Handler(Looper.getMainLooper())
    private val timerRunnable = object : Runnable {
        override fun run() {
            secondsElapsed++
            val minutes = secondsElapsed / 60
            val seconds = secondsElapsed % 60
            tvTimer.text = String.format("%02d:%02d", minutes, seconds)
            handler.postDelayed(this, 1000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setupLockScreenFlags()
        setContentView(R.layout.activity_alarm)

        tvAlarmCategory = findViewById(R.id.tvAlarmCategory)
        tvRoomNumber = findViewById(R.id.tvRoomNumber)
        tvGuestName = findViewById(R.id.tvGuestName)
        tvVerificationBadge = findViewById(R.id.tvVerificationBadge)
        tvOrderItems = findViewById(R.id.tvOrderItems)
        tvPaymentChoice = findViewById(R.id.tvPaymentChoice)
        tvTimer = findViewById(R.id.tvTimer)
        btnAccept = findViewById(R.id.btnAccept)
        btnReject = findViewById(R.id.btnReject)

        bindIntentData(intent)

        btnAccept.setOnClickListener {
            handleAction(accepted = true)
        }

        btnReject.setOnClickListener {
            handleAction(accepted = false)
        }

        handler.post(timerRunnable)
    }

    override fun onNewIntent(newIntent: Intent) {
        super.onNewIntent(newIntent)
        setIntent(newIntent)
        actionInFlight = false
        btnAccept.isEnabled = true
        btnReject.isEnabled = true
        btnAccept.text = "ACCEPT"
        btnReject.text = "REJECT"
        secondsElapsed = 0
        tvTimer.text = "00:00"
        bindIntentData(newIntent)
    }

    private fun bindIntentData(sourceIntent: Intent?) {
        val room = sourceIntent?.getStringExtra(AlarmService.EXTRA_ROOM) ?: "ROOM"
        val guest = sourceIntent?.getStringExtra(AlarmService.EXTRA_GUEST_NAME) ?: "Guest"
        val category = sourceIntent?.getStringExtra(AlarmService.EXTRA_CATEGORY) ?: "NEW GUEST ORDER"
        val items = sourceIntent?.getStringExtra(AlarmService.EXTRA_ITEMS) ?: "Check kitchen display"
        val payment = sourceIntent?.getStringExtra(AlarmService.EXTRA_PAYMENT) ?: "Pending"
        val verification = sourceIntent?.getStringExtra(AlarmService.EXTRA_VERIFICATION) ?: "verified"
        val isTest = sourceIntent?.getBooleanExtra(AlarmService.EXTRA_IS_TEST, false) ?: false

        tvRoomNumber.text = room
        tvGuestName.text = guest
        tvAlarmCategory.text = if (isTest) "TEST ALARM (LOCAL ONLY) · $category" else "🚨 $category"
        tvOrderItems.text = items
        tvPaymentChoice.text = if (isTest) "TEST MODE — No server record" else "💳 Payment: $payment"

        if (isTest) {
            tvVerificationBadge.text = "TEST · LOCAL TO THIS PHONE"
            tvVerificationBadge.setBackgroundColor(0xFF4F46E5.toInt())
        } else if (verification.equals("mismatch", ignoreCase = true) || verification.equals("name_mismatch", ignoreCase = true)) {
            tvVerificationBadge.text = "⚠ NAME MISMATCH"
            tvVerificationBadge.setBackgroundColor(0xFFDC2626.toInt()) // Red
        } else {
            tvVerificationBadge.text = "✓ VERIFIED GUEST"
            tvVerificationBadge.setBackgroundColor(0xFF059669.toInt()) // Green
        }
    }

    private fun setupLockScreenFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
            val keyguardManager = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
            keyguardManager.requestDismissKeyguard(this, null)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private var actionInFlight = false

    private fun handleAction(accepted: Boolean) {
        if (actionInFlight) return
        actionInFlight = true
        btnAccept.isEnabled = false
        btnReject.isEnabled = false
        btnAccept.text = if (accepted) "Accepting..." else btnAccept.text
        btnReject.text = if (!accepted) "Rejecting..." else btnReject.text

        // Stop the alarm sound and foreground service immediately
        AlarmService.stopAlarm(this)
        NotificationManagerCompat.from(this).cancel(AlarmService.NOTIFICATION_ID)
        handler.removeCallbacks(timerRunnable)

        val isTest = intent.getBooleanExtra(AlarmService.EXTRA_IS_TEST, false)
        val alarmId = intent.getStringExtra(AlarmService.EXTRA_ALARM_ID)

        fun completeAndClose() {
            if (accepted) {
                val shellIntent = Intent(this@AlarmActivity, ShellActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                startActivity(shellIntent)
            }
            finish()
        }

        if (!isTest && !alarmId.isNullOrEmpty()) {
            val baseUrl = ApiConfig.resolveSessionBaseUrl()
            val endpoint = if (accepted) {
                "$baseUrl/api/v1/alarms/$alarmId/claim"
            } else {
                "$baseUrl/api/v1/alarms/$alarmId/seen"
            }

            val json = JSONObject().apply {
                put("action", if (accepted) "accept" else "reject")
                put("reason", if (accepted) "Accepted by staff on mobile" else "Staff rejected on mobile")
            }

            val mediaType = "application/json; charset=utf-8".toMediaType()
            val requestBody = json.toString().toRequestBody(mediaType)

            val requestBuilder = Request.Builder()
                .withApiAccess()
                .withDeviceAuth(this, baseUrl)
                .url(endpoint)
                .post(requestBody)

            val client = OkHttpClient()
            client.newCall(requestBuilder.build()).enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    runOnUiThread {
                        Log.w("AlarmActivity", "Claim call failed: ${e.message}")
                        completeAndClose()
                    }
                }

                override fun onResponse(call: Call, response: Response) {
                    response.use {
                        val body = response.body?.string() ?: ""
                        runOnUiThread {
                            if (response.code == 409) {
                                try {
                                    val errJson = JSONObject(body)
                                    val claimant = errJson.optString("alreadyClaimedBy", "another staff member")
                                    Toast.makeText(this@AlarmActivity, "Already handled by $claimant", Toast.LENGTH_LONG).show()
                                } catch (e: Exception) {
                                    Toast.makeText(this@AlarmActivity, "Already handled by another staff member", Toast.LENGTH_LONG).show()
                                }
                            } else if (response.isSuccessful) {
                                if (accepted) {
                                    Toast.makeText(this@AlarmActivity, "Order Claimed & Accepted!", Toast.LENGTH_SHORT).show()
                                }
                            } else {
                                Toast.makeText(
                                    this@AlarmActivity,
                                    "Could not accept alarm (HTTP ${response.code}). Please refresh Kitchen.",
                                    Toast.LENGTH_LONG
                                ).show()
                            }
                            completeAndClose()
                        }
                    }
                }
            })
        } else {
            if (!isTest && accepted) {
                Toast.makeText(
                    this@AlarmActivity,
                    "Missing alarm ID — please tap Accept on the Kitchen screen.",
                    Toast.LENGTH_LONG
                ).show()
            }
            completeAndClose()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        handler.removeCallbacks(timerRunnable)
    }

    override fun onBackPressed() {
        Toast.makeText(this, "Please Accept or Reject the order", Toast.LENGTH_SHORT).show()
    }
}
