# Android Staff App – Plan (`apps/staff-android`)

Status: **DRAFT – waiting for "go"**. Android only. No iOS.

## 0. What I found in the repo today

| Item | Current state | Impact |
|---|---|---|
| Android toolchain on this PC | **No JDK, no Android SDK, no `adb`, no Gradle.** `winget` is available. | Nothing can be built until a JDK 17 and the Android SDK are installed (see §9, decision D1). |
| Web portals | `/login` (any role), `/manager`, `/staff`, `/kitchen`. After login the server returns `redirectUrl`: manager/owner/reception → `/`, waiter → `/pos`, cook → `/kitchen-kds`, housekeeping → `/housekeeping`. | The WebView reuses these as-is. |
| Session | HttpOnly cookie `coastal_session`; idle timeouts: manager/reception 15 min, waiter/housekeeping 45 min, cook 8 h. | A locked phone may ring **after** the web session idled out, so Accept/Reject cannot rely on the web cookie alone (see §4.3). |
| Alarms API | `GET /api/v1/alarms/active`, `POST /api/v1/alarms`, `POST /api/v1/alarms/:id/claim` (accept only, no reason), `POST /api/v1/alarms/:id/resolve`, SSE `/api/v1/alarms/stream`. Categories: `order, housekeeping, front_desk, emergency, name_mismatch`. | Claim must be extended with `action` + `reason`; a `type` field is needed for the role-specific types. |
| Push / devices | `/api/v1/auth/devices*` exists but is for **shared-device PIN login**, not push. No FCM, no push device registry, no heartbeat. | New endpoints needed (§6). |
| API prefix | Everything is under `/api/v1`. | I will use `/api/v1/...` instead of the `/api/...` paths in the brief. |

## 1. Approach

Native **Kotlin** app, single module, thin shell:

- **WebView shell** loads the existing web app for the user's role. No screens are rebuilt.
- **Native parts only where a web page cannot work:** FCM push, the ringing alarm (foreground service + full-screen lock-screen activity), readiness checks, heartbeat, update check.
- `BASE_URL` comes from `buildConfigField` per build type, fed by `apps/staff-android/config.properties` (git-ignored; a `config.properties.example` is committed). It is never hard-coded in the source.

### Versions (I will re-verify each against official docs at Milestone 1)

- Kotlin + Android Gradle Plugin + Gradle wrapper: latest stable at build time.
- `compileSdk` / `targetSdk`: latest stable API level (expected 36); `minSdk` **26** (Android 8.0) so notification channels are always available.
- Libraries: AndroidX Core/AppCompat/Activity, `androidx.webkit`, `androidx.swiperefreshlayout`, WorkManager, Firebase BoM (`firebase-messaging`), OkHttp, kotlinx-coroutines. No Compose (keeps the shell small).

### Repo layout

```
apps/staff-android/
  settings.gradle.kts, build.gradle.kts, gradle/ (wrapper), gradlew(.bat)
  config.properties.example          # BASE_URL=https://...
  keystore.properties.example        # M7
  app/
    google-services.json.example     # placeholder only
    src/main/AndroidManifest.xml
    src/main/java/.../staff/
      ShellActivity.kt               # WebView
      net/ApiClient.kt, CookieBridge.kt
      push/StaffMessagingService.kt, TokenRegistrar.kt
      alarm/AlarmState.kt            # pure Kotlin state machine (unit-tested)
      alarm/AlarmService.kt, AlarmActivity.kt, AlarmNotifier.kt, Tones.kt
      ready/ReadinessChecker.kt, ReadinessActivity.kt, OemAutostart.kt
      work/HeartbeatWorker.kt, TokenRefreshWorker.kt, BootReceiver.kt
      settings/SettingsActivity.kt
    src/main/res/raw/                # alarm tones (royalty-free, committed)
    src/test/...                     # JVM unit tests
```

`.gitignore` additions: `google-services.json`, `config.properties`, `keystore.properties`, `*.jks`, `*.keystore`, `local.properties`, `build/`, `.gradle/`.

## 2. WebView shell (Milestone 1)

- JavaScript on, DOM storage on, `MIXED_CONTENT_NEVER_ALLOW`, file access off.
- **HTTPS only**: `network_security_config.xml` with `cleartextTrafficPermitted="false"`; navigation outside `BASE_URL`'s host opens in the external browser.
- Cookies: `CookieManager.setAcceptCookie(true)` + `setAcceptThirdPartyCookies(webView, false)`, `CookieManager.flush()` on pause so the session survives restarts.
- Camera for the ID-scan page: request `CAMERA` at runtime, then grant in `WebChromeClient.onPermissionRequest` **only** for `RESOURCE_VIDEO_CAPTURE` and only for our origin.
- File upload: `onShowFileChooser` → `ActivityResultContracts` (gallery or camera capture).
- Pull-to-refresh: `SwipeRefreshLayout`, enabled only when the page is scrolled to top.
- Offline: `onReceivedError` for the main frame → native offline screen with **Retry**.
- Back button: `OnBackPressedDispatcher` → `webView.goBack()` if possible, else leave the app.
- **Start page / role**: the app never offers a role choice. First launch opens `/login`. After the server sets the session, the app calls `GET /api/v1/auth/me`, stores the role, and on later launches opens the role's portal: manager/owner/reception → `/manager`, cook → `/kitchen`, waiter and housekeeping → `/staff`. Those portals forward an already-signed-in user to their home (`/`, `/kitchen-kds`, `/pos`, `/housekeeping`).

## 3. Push registration (Milestone 2)

- Firebase project and `app/google-services.json` are supplied by you and never committed. If the file is missing, the build still succeeds with push disabled and a warning in Settings.
- After login: get the FCM token → `POST /api/v1/devices/push` (§6). Token refresh (`onNewToken`) re-registers.
- Server sending uses the Firebase Admin SDK with a **service-account JSON path in an env var** (`FIREBASE_SERVICE_ACCOUNT_PATH`). If it is not set, the server logs "push disabled" and the test endpoint returns `503 push_not_configured`. Nothing pretends to work.
- "Send test push": a manager-only button in Settings (and `POST /api/v1/devices/push/test`) sends a normal notification to the caller's own phone so you can see it arrive with the app closed.

## 4. Alarm engine (Milestones 3–5)

### 4.1 Pure state machine (unit-tested)

`AlarmState`: `Idle → Ringing → (Accepted | Rejected | HandledElsewhere | Cancelled | Expired)`. Inputs: `start(alarm)`, `accept()`, `reject(reason)`, `serverClaimed(byName)`, `serverCancelled()`, `tick(now)` (TTL expiry), `startDuplicate()` (ignored), `start()` while ringing a lower-urgency alarm (queue). Every terminal state ⇒ `stopSound = true`. Written in plain Kotlin with no Android imports so it runs as a fast JVM test.

### 4.2 Android pieces (all verified against developer.android.com; re-checked when coded)

| Need | API |
|---|---|
| Keep ringing in background, Android 14+ | Foreground service with `foregroundServiceType="systemExempted"` + `FOREGROUND_SERVICE_SYSTEM_EXEMPTED`. Officially allowed for apps holding `SCHEDULE_EXACT_ALARM` or `USE_EXACT_ALARM` that use an FGS to continue alarms. We declare **`USE_EXACT_ALARM`** (granted at install). The service also declares `mediaPlayback` as a fallback and picks the type at `startForeground()` if the exact-alarm permission is ever missing. |
| Ring in silent mode | `MediaPlayer` looping, `AudioAttributes.USAGE_ALARM` / `CONTENT_TYPE_SONIFICATION` (alarm stream is not muted by the ringer switch). |
| Vibrate | `VibratorManager` (API 31+) / `Vibrator`; `VibrationEffect.createWaveform(pattern, repeat = 0)`; alarm vibration attributes on API 33+. |
| Wake | `PowerManager.PARTIAL_WAKE_LOCK` with a timeout equal to the alarm TTL (never unbounded). |
| Lock-screen screen | `AlarmActivity` with `setShowWhenLocked(true)` + `setTurnScreenOn(true)`, launched via the notification's `setFullScreenIntent`. Requires `USE_FULL_SCREEN_INTENT`; on Android 14+ check `NotificationManager.canUseFullScreenIntent()` and deep-link `Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT`. |
| Backup notification | Channel per tone, `IMPORTANCE_HIGH`, `CATEGORY_ALARM`, `setOngoing(true)`, Accept/Reject actions. Note: since Android 14 users can swipe away most ongoing notifications; I will test `NotificationCompat.CallStyle.forIncomingCall` (which is exempt from that) and use it if it behaves correctly with our FGS. |
| Lock-screen privacy | Notification `VISIBILITY_PRIVATE` + `setPublicVersion(...)` showing only "Room 104 · New order" unless the "Show details on lock screen" setting is on. |

The full-screen screen shows: big ROOM number, guest name, items, payment choice, VERIFIED / NAME MISMATCH badge, a running timer, big green **ACCEPT**, red **REJECT** (reject asks for a reason). **No snooze.** Accept/Reject stop sound, vibration, wake lock and the service.

Milestone 3 test path (no server): hidden **Test alarm** (long-press the version label in Settings 5×) with "now" and **"in 10 seconds"** (scheduled with `AlarmManager.setExactAndAllowWhileIdle`, so you can lock the phone first).

### 4.3 Server alarms (Milestone 4)

- FCM **high-priority data** message, payload only: `alarmId`, `type`, `room`, `summary` (≤ 60 chars, e.g. "2 items · Pay at checkout"), `ttlSec`, `kind` (`ring` | `cancel`). No guest name/ID in the push. The guest name and items shown on the full-screen activity are fetched from `GET /api/v1/alarms/:id` once the phone is awake and authenticated; if that fails, the screen shows the push fields only.
- `onMessageReceived` checks `getPriority() == PRIORITY_HIGH` before starting the FGS (Android 12+ background-start exemption applies only to high-priority messages that show something to the user). If it was deprioritized, it still posts the high-importance full-screen notification.
- **Auth for Accept/Reject on a locked phone:** the web cookie may have idled out, so device registration returns a **device credential** (random 256-bit, stored server-side as a hash, bound to user + device, revocable, revoked on logout, account disable or password reset). It is valid **only** for: alarm claim, active alarms, alarm detail, heartbeat, token re-registration. Stored on the phone encrypted with an Android Keystore AES-GCM key. (Alternative from the brief — single-use action token per alarm — can be added on top; I recommend the device credential because one token covers cancel/refresh/heartbeat too. See D3.)
- Claim: `POST /api/v1/alarms/:id/claim {action: "accept"|"reject", reason?}`. First action wins atomically; a loser gets `409 {alreadyHandledBy: "<name>"}` → screen shows **"Already handled by <name>"** and stops ringing.
- Cancel: server sends `kind=cancel` to every registered phone of the target roles the moment an alarm is claimed, resolved or cancelled. Target: other phones stop within ~2 s.
- Stale guard: on app start, on `ConnectivityManager` network-available, and before ringing a push older than its TTL, call `GET /api/v1/alarms/active` and stop anything not listed.
- `BootReceiver` (`BOOT_COMPLETED`) + WorkManager re-register the token. **Heartbeat** — see D4: 60 s is below WorkManager's 15-minute minimum, so true 60 s heartbeats are only possible while the app process is running.

### 4.4 Role-specific alarms (Milestone 5)

| Role | Types | Accept opens |
|---|---|---|
| Manager (owner, reception use manager screens) | `new_guest_order`, `name_mismatch`, `emergency`, `cook_not_accepting`, `online_booking_waiting` | the order / booking / request page in the WebView |
| Cook | `order_for_kitchen` | `/kitchen-kds` (Accept & Start) |
| Waiter | `ready_for_pickup` | the order, to mark Delivered |
| Housekeeping | `housekeeping_request` | the task |

Each type has its own tone (own notification channel, since a channel's sound is fixed once created). **Critical** (`emergency`, `name_mismatch`, `cook_not_accepting`, `order_for_kitchen`, `new_guest_order`) loop until claimed/cancelled/expired; **normal** (`ready_for_pickup`, `housekeeping_request`, `online_booking_waiting`) play once. You can move types between the two lists.

## 5. Readiness (Milestone 6)

Checks with a red banner / green tick, each with a "Fix" button:

| Check | How |
|---|---|
| Notifications | `POST_NOTIFICATIONS` runtime (13+), `areNotificationsEnabled()`, alarm channels not blocked |
| Full-screen intent (14+) | `canUseFullScreenIntent()` → `ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT` |
| Battery "Unrestricted" | `PowerManager.isIgnoringBatteryOptimizations()` → `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` (allowed for sideloaded alarm apps; noted as Play-policy-sensitive) |
| Exact alarms | `AlarmManager.canScheduleExactAlarms()` |
| OEM auto-start (Samsung, Xiaomi, Oppo, Vivo, Realme) | best-effort known component intents, wrapped in try/catch; otherwise written step-by-step instructions. Android cannot report whether auto-start is on, so this is a "confirmed by user" tick. |
| Do Not Disturb | `getCurrentInterruptionFilter()`; warn on "Total silence"/"Alarms off"; `ACCESS_NOTIFICATION_POLICY` + `ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS` |
| Alarm volume | `AudioManager.getStreamVolume(STREAM_ALARM)` ≥ 70 %, "Set to max" button |

Readiness is sent with every heartbeat; the manager dashboard gets a "Phones not alarm-ready" card (small web addition).

## 6. Server changes (API + web) – new or extended

All behind `requireAuth` (web cookie) unless marked *device-cred*. Rate-limited. Audit-logged.

| Method & path | Request | Response |
|---|---|---|
| `POST /api/v1/devices/push` | `{platform:"android", fcmToken, appVersion, appVersionCode, deviceName}` (role taken from session, never from client) | `201 {deviceId, deviceCredential}` |
| `DELETE /api/v1/devices/push/:id` | – (also called on logout) | `204` |
| `POST /api/v1/devices/push/test` (manager/owner; or self) | `{deviceId?}` | `200 {sent:true}` / `503 {error:"push_not_configured"}` |
| `POST /api/v1/devices/push/:id/heartbeat` *device-cred* | `{readiness:{notifications, fullScreen, battery, exactAlarm, dnd, alarmVolumePct, autostartConfirmed}, appVersionCode}` | `200 {serverTime}` |
| `GET /api/v1/devices/push` (manager/owner) | – | `{devices:[{user, role, lastHeartbeatAt, ready, readiness, appVersion}]}` |
| `GET /api/v1/alarms/active` | add *device-cred* auth | unchanged shape |
| `GET /api/v1/alarms/:id` *device-cred* or cookie | – | `{alarm:{id,type,room,guestName?,items?,paymentChoice?,verification:"verified"\|"name_mismatch"\|null,createdAt,ttlSec}}` |
| `POST /api/v1/alarms/:id/claim` (extend) | `{action:"accept"\|"reject", reason?}` (reason required for reject) | `200 {alarm, openPath}` / `409 {alreadyHandledBy}` |
| `GET /api/v1/app/android/latest` | – | `{versionCode, versionName, apkUrl, sha256, mandatory}` |

Plus: alarm `type` field (mapped to the existing `category` for the web UI), `ttl_sec`, FCM fan-out on create and cancel fan-out on claim/resolve/cancel, push device table. Until Firebase credentials are configured these paths return `503 push_not_configured` and are labelled **STUB** in the milestone report.

## 7. Milestones and stop points

After every milestone: build APK, install on emulator or your phone, report **works / stubbed / you must do**, and **stop for approval**.

| # | Deliverable | Server work | Proof |
|---|---|---|---|
| M1 | Skeleton, WebView shell, login → role home | none | debug APK + exact build/install commands |
| M2 | FCM token registration, test push | `devices/push`, `push/test`, Firebase Admin wiring | push arrives with app swiped away |
| M3 | Local alarm: FGS + full-screen + ongoing notification + Test alarm (now / 10 s) | none | locked phone rings, screen lights, stops on Accept |
| M4 | Server alarms, claim, cancel, active sync, boot/WorkManager, heartbeat, lock-screen privacy | claim extension, alarm detail, device-cred, fan-out | two phones: first Accept wins, other stops ≈ 2 s |
| M5 | Role types, tones, critical vs once, deep links | `type` field + emitters | each role receives its own types |
| M6 | Readiness screen + reporting | heartbeat readiness + dashboard card | red/green banner, manager sees not-ready phones |
| M7 | Signed release APK, versioning, update check, install guide | `app/android/latest` | `docs/android-install-guide.md` |

Versioning: `versionCode` = integer bumped every release; `versionName` = `1.MILESTONE.PATCH` until 1.0.

## 8. Tests and docs

- JVM unit tests: `AlarmState` (ringing, accepted, rejected, claimed elsewhere, cancelled, expired, duplicate push, cancel-before-ring, TTL already passed on arrival).
- API vitest: push registration, device-cred scope (cannot call anything outside its allow-list), claim accept/reject race (exactly one winner), cancel fan-out called, readiness listing, 403 for wrong roles.
- `docs/android-alarm-test-checklist.md`: per-phone pass/fail table — locked screen, silent mode, DND, battery saver, app swiped away, phone restarted, two phones at once (other stops ≤ ~2 s).
- `docs/android-install-guide.md` (M7), non-technical, with screenshot placeholders.

Security: no secrets in the repo (templates only); HTTPS only; no guest data in logs (a `SafeLog` wrapper that only logs ids/types); staff use their own accounts; nothing is keyed on IP.

## 9. Approved Decisions (D1–D6)

- **D1 – Toolchain & Disk Space:**
  - Tools to install via `winget` / official archive:
    1. Eclipse Adoptium Temurin JDK 17 (`EclipseAdoptium.Temurin.17.JDK`) (~350 MB)
    2. Android SDK Command-Line Tools & Platform-Tools (`adb`) (~200 MB)
    3. Android SDK Platform (API 34/35) & Build-Tools (~450 MB)
  - Total Disk Space required: **~1.0 GB to 1.5 GB** (Drive C currently has **301.2 GB** free).
  - No emulator or Android Studio needed; real Android phone connected via USB debugging with `adb reverse`.
- **D2 – Network & Host Routing:**
  - **Milestones 1–3**: Localhost / `adb reverse tcp:4000 tcp:4000` and `adb reverse tcp:5173 tcp:5173` via USB cable. Cleartext traffic permitted for `localhost` / `127.0.0.1` in **DEBUG builds only** (`network_security_config.xml`).
  - **Milestone 4 onward**: Temporary Cloudflare quick tunnel (`trycloudflare.com`) to this PC so FCM background push payloads, camera ID scans, and live WebSocket/SSE work over real HTTPS.
  - **Release Build**: Strictly HTTPS-only using the production VPS domain, no cleartext permitted.
- **D3 – Accept/Reject Semantics & Device Authentication:**
  - **ACCEPT**: First action wins. Stops ringing on all phones across the role immediately.
  - **REJECT by Manager on Guest Order**: Final business decision. Requires a reason, resolves the alarm, and notifies the guest.
  - **REJECT by Cook / Waiter / Housekeeping**: Means *"I can't take this right now"*. Requires a reason, silences and dismisses the alarm on **that person's devices only**. The server immediately broadcasts to other staff in that role and the manager. If all eligible staff reject, escalates to Manager with a prominent red banner on the dashboard.
  - **Per-Device Authentication**: Staff sign in on their own personal phone; all active devices registered to that staff member ring. Each account is limited to **3 active devices**. Shared kitchen devices log in using the 4–6 digit registered-device PIN login. Manager dashboard displays device list with instant Revoke.
- **D4 – Heartbeat & Shift Monitoring:**
  - Standard mode: Heartbeat every 60 seconds while the app is in foreground/open; every 15 minutes via WorkManager and on every push event when backgrounded.
  - Server marks device "stale" after 20 minutes and highlights it on the Manager Command Center.
  - **Kitchen Mode**: Toggle setting in the app for dedicated plugged-in kitchen tablets/phones that opts into a continuous 60-second heartbeat holding a low-priority foreground notification.
  - Shift start check: Server sends a silent test push at shift start; any unresponsive device is flagged.
- **D5 – Package Name & Secrets Protection:**
  - Package Name: `com.coastalview.staff` (immutable).
  - `secrets/` directory listed in `.gitignore` holding `google-services.json` and server service-account JSON.
  - Template placeholder files committed (`secrets/google-services.json.example`, `secrets/firebase-service-account.json.example`).
  - Server reads credentials path from `.env` (`FIREBASE_SERVICE_ACCOUNT_PATH`). Zero secret contents printed to logs or stdout.
- **D6 – Distribution & Readiness:**
  - Distributed as a direct signed APK (sideloaded).
  - Full readiness checks included: Notification permission, Full-screen alarm permission, Battery optimization (unrestricted), and Exact alarms.
  - Step-by-step guidance for "Install Unknown Apps" and Play Protect warnings.
  - Working in-app update check against `GET /api/v1/app/android/latest`.
  - Dedicated persistent release keystore with backup documentation.
