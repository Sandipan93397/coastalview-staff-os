# Coastal View OS — Hotel Website Integration Guide

This guide details how the existing hotel website (`mandarmaniproject`) connects to the Coastal View OS PMS backend.

---

## 1. Security & Authentication

All server-to-server requests from the website to Coastal View OS must include the following headers:

| Header | Description | Example |
|---|---|---|
| `X-Api-Key` | Integration API Key | `cv_live_sec_...` |
| `X-Timestamp` | Current Unix timestamp in seconds | `1764312800` |
| `X-Signature` | HMAC-SHA256 hex digest of `${timestamp}.${JSON.stringify(body)}` | `a3b8c9...` |
| `X-Idempotency-Key` | Unique request UUID for safe retries | `idem_98f4-2c9b...` |

### HMAC Signature Generation in Node.js
```javascript
const crypto = require('crypto');

function generateSignature(secret, timestamp, payload) {
  const payloadString = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  const message = `${timestamp}.${payloadString}`;
  return crypto.createHmac('sha256', secret).update(message).digest('hex');
}
```

*Replay Guard:* Coastal View OS rejects any request where `|currentTime - X-Timestamp| > 300 seconds` (5 minutes).

---

## 2. API Endpoints

### Endpoint A: Live Availability & Dynamic Quote
- **Method:** `GET`
- **Path:** `/api/v1/integrations/website/availability`
- **Query Parameters:**
  - `checkIn`: `YYYY-MM-DD` (e.g. `2026-12-24`)
  - `checkOut`: `YYYY-MM-DD` (e.g. `2026-12-26`)
  - `guests`: (optional) integer pax count
  - `roomTypeId`: (optional) `rt_deluxe` or `rt_suite`

#### Sample Response (`200 OK`):
```json
{
  "success": true,
  "checkInDate": "2026-12-24",
  "checkOutDate": "2026-12-26",
  "nights": 2,
  "roomTypes": [
    {
      "roomTypeId": "rt_deluxe",
      "roomTypeName": "Deluxe Room",
      "availableRoomsCount": 6,
      "baseRatePaise": 250000,
      "ratePerNightRupees": 2500,
      "gstPercent": 12,
      "totalRoomRentPaise": 500000,
      "gstAmountPaise": 60000,
      "grandTotalPaise": 560000,
      "grandTotalRupees": 5600,
      "requiredAdvancePaise": 280000,
      "requiredAdvanceRupees": 2800
    },
    {
      "roomTypeId": "rt_suite",
      "roomTypeName": "Executive Suite",
      "availableRoomsCount": 7,
      "baseRatePaise": 300000,
      "ratePerNightRupees": 3000,
      "gstPercent": 12,
      "totalRoomRentPaise": 600000,
      "gstAmountPaise": 72000,
      "grandTotalPaise": 672000,
      "grandTotalRupees": 6720,
      "requiredAdvancePaise": 336000,
      "requiredAdvanceRupees": 3360
    }
  ]
}
```

---

### Endpoint B: Booking Intake
- **Method:** `POST`
- **Path:** `/api/v1/integrations/website/bookings`

#### Sample Request:
```json
{
  "externalReference": "CV-2026-000108",
  "roomTypeId": "rt_deluxe",
  "checkInDate": "2026-12-24",
  "checkOutDate": "2026-12-26",
  "guestName": "Sourav Mukherjee",
  "guestPhone": "9830012345",
  "guestEmail": "sourav@example.com",
  "adults": 2,
  "children": 1,
  "roomsCount": 1,
  "specialRequests": "Late check-in around 6 PM",
  "payment": null
}
```

#### Sample Response (`201 Created`):
```json
{
  "success": true,
  "bookingReference": "BK-20261224-0042",
  "externalReference": "CV-2026-000108",
  "status": "pending_confirmation",
  "source": "website",
  "allocatedRoomNumber": "104",
  "roomTypeName": "Deluxe Room",
  "checkInDate": "2026-12-24",
  "checkOutDate": "2026-12-26",
  "nights": 2,
  "grandTotalPaise": 560000,
  "advancePaidPaise": 0,
  "balanceDuePaise": 560000,
  "voucherUrl": "/api/v1/integrations/website/vouchers/BK-20261224-0042.pdf"
}
```

#### Concurrency Conflict Response (`409 Conflict`):
When the last room was booked at the exact same millisecond by Reception:
```json
{
  "success": false,
  "code": "ROOM_UNAVAILABLE",
  "message": "The selected room type is no longer available for the requested dates.",
  "alternativeSuggestions": [
    {
      "roomTypeId": "rt_suite",
      "roomTypeName": "Executive Suite",
      "availableRoomsCount": 7,
      "ratePerNightRupees": 3000
    }
  ]
}
```

---

## 3. Minimal Website Code Change (Copy/Branch Only)

Inside `server.js` of the website after `newBooking` is recorded:

```javascript
// Forward booking to Coastal View OS
async function forwardBookingToCoastalViewOS(booking) {
  const OS_BASE_URL = process.env.COASTAL_VIEW_OS_URL || 'http://localhost:3000';
  const OS_API_KEY = process.env.COASTAL_VIEW_OS_API_KEY;
  const OS_WEBHOOK_SECRET = process.env.COASTAL_VIEW_OS_WEBHOOK_SECRET;

  const timestamp = Math.floor(Date.now() / 1000);
  const idempotencyKey = `idem_${booking.bookingId}_${timestamp}`;

  const payload = {
    externalReference: booking.bookingId,
    roomTypeId: booking.roomId.includes('suite') ? 'rt_suite' : 'rt_deluxe',
    checkInDate: booking.checkIn,
    checkOutDate: booking.checkOut,
    guestName: booking.guestName,
    guestPhone: booking.guestPhone,
    guestEmail: booking.guestEmail,
    adults: booking.adults || 2,
    children: booking.children || 0,
    roomsCount: booking.roomsCount || 1,
    specialRequests: booking.specialRequests || ''
  };

  const signature = crypto.createHmac('sha256', OS_WEBHOOK_SECRET)
    .update(`${timestamp}.${JSON.stringify(payload)}`)
    .digest('hex');

  const response = await fetch(`${OS_BASE_URL}/api/v1/integrations/website/bookings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': OS_API_KEY,
      'X-Timestamp': String(timestamp),
      'X-Signature': signature,
      'X-Idempotency-Key': idempotencyKey
    },
    body: JSON.stringify(payload)
  });

  return await response.json();
}
```

*Note:* This code will be applied only to a copy/branch of the website project after explicit approval.
