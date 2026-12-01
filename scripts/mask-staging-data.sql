-- Coastal View OS — Staging Data-Masking Script
-- Run ONLY against `coastalview_staging` after copying/restoring a production snapshot.
-- Safety guard below aborts immediately if executed against `coastalview_prod`.

DO $$
BEGIN
  IF current_database() IN ('coastalview_prod', 'postgres') THEN
    RAISE EXCEPTION 'ABORTED: Refusing to mask database %!', current_database();
  END IF;
END
$$;

BEGIN;

-- 1. Anonymize Guest PII
UPDATE guests
SET
  full_name = 'Staging Guest ' || substr(md5(id), 1, 6),
  mobile = '+919000' || lpad((abs(hashtext(id)) % 1000000)::text, 6, '0'),
  email = 'guest-' || substr(md5(id), 1, 8) || '@staging.invalid',
  id_number = CASE WHEN id_number IS NOT NULL THEN 'XXXX-' || substr(md5(id_number), 1, 4) ELSE NULL END,
  address = CASE WHEN address IS NOT NULL THEN 'Masked Staging Address' ELSE NULL END;

-- 2. Clear real ID document image paths
UPDATE stay_occupants
SET id_document_url = NULL
WHERE id_document_url IS NOT NULL;

-- 3. Anonymize Online Booking Requests
UPDATE online_booking_requests
SET
  guest_name = 'Staging Booking ' || substr(md5(id), 1, 6),
  guest_mobile = '+919100' || lpad((abs(hashtext(id)) % 1000000)::text, 6, '0'),
  guest_email = 'booking-' || substr(md5(id), 1, 8) || '@staging.invalid',
  payload = '{}'::jsonb;

-- 4. Anonymize Email Logs
UPDATE email_logs
SET
  recipient_email = CASE WHEN recipient_email IS NOT NULL THEN 'masked-' || substr(md5(id), 1, 8) || '@staging.invalid' ELSE NULL END,
  recipient_name = CASE WHEN recipient_name IS NOT NULL THEN 'Staging Recipient' ELSE NULL END;

-- 5. Scrub Staff Personal Contact Details & Live 2FA Secrets / Prod Sessions
UPDATE users
SET
  email = username || '@staging.invalid',
  mobile = '+919900' || lpad((abs(hashtext(id)) % 1000000)::text, 6, '0'),
  totp_secret = NULL,
  pending_totp_secret = NULL,
  totp_recovery_codes = '[]'::jsonb,
  totp_enabled = FALSE,
  require_2fa_setup = FALSE;

-- 6. Invalidate all copied production sessions, devices, and FCM push tokens
TRUNCATE TABLE user_sessions, devices, staff_push_devices;

COMMIT;
