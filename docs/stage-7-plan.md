# Stage 7 Plan: Android Staff Alarm App (Capacitor / Offline Mobile APK)

## Goal
Deliver the dedicated Staff Mobile Client for Android phones and tablets, designed specifically for Waiters, Cooks, and Housekeeping staff at Hotel Coastal View Mandarmani.

## Key Capabilities & Architecture

1. **Role-Tailored Staff Views:**
   - **Waiter View:** Live room service orders, KOT ready alerts, delivery confirmation, audio alert for kitchen dispatch.
   - **Cook View:** Incoming KOT tickets, 1-tap "Start Cooking" / "Mark Ready", audible chime on new order punch.
   - **Housekeeping View:** Live dirty room list (e.g. rooms turned dirty upon check-out), 1-tap "Mark Clean", guest service calls (water, towels, luggage).
   - **Manager View:** Full escalation oversight, override controls, staff claim logs.

2. **Full-Volume Audio Alarm & DND Bypass Receiver:**
   - Background push / SSE persistent event receiver.
   - Distinct siren/chime frequencies per role.
   - 1-tap atomic "Claim Task" button to silence alarm and lock assignment to current staff member.

3. **Offline Sync Queue for Coastal Resilience:**
   - Local IndexedDB / SQLite cache for room statuses and active orders.
   - Automatic retry with exponential backoff when staff moves into Wi-Fi dead zones on the beach property.

4. **1-Tap Photo Proof / Camera Verification:**
   - Integrated camera capture for Housekeeping post-cleaning room verification or luggage drop.

## Verification
- Vitest suite for staff mobile authentication and offline sync queue.
- Mobile viewport responsive verification across Android resolutions (360x800 to 800x1280).
- Monorepo build and test pass.
