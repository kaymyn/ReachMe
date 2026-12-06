-- 005: one-time cleanup so test case TC-02 ("Create New Account" as Alex
-- Johnson) can be run on the live app. removes the practice account created
-- with those test details, if there is one, and everything that belongs to it:
-- sessions, consent and notification settings, vehicles, QR codes, reports and
-- notifications. matches only phone 6060606060 or alex.johnson@example.com;
-- no other account is touched. runs once (recorded in schema_migrations).

CREATE TEMP TABLE practice_owners ON COMMIT DROP AS
SELECT owner_id FROM owners
WHERE regexp_replace(phone_number, '[^0-9]', '', 'g') = '6060606060'
   OR lower(email_address) = 'alex.johnson@example.com';

DELETE FROM notifications
WHERE owner_id IN (SELECT owner_id FROM practice_owners)
   OR report_id IN (
       SELECT r.report_id FROM reports r
       JOIN vehicles v ON v.vehicle_id = r.vehicle_id
       WHERE v.owner_id IN (SELECT owner_id FROM practice_owners)
   );

DELETE FROM reports
WHERE vehicle_id IN (SELECT vehicle_id FROM vehicles WHERE owner_id IN (SELECT owner_id FROM practice_owners));

DELETE FROM qr_codes
WHERE vehicle_id IN (SELECT vehicle_id FROM vehicles WHERE owner_id IN (SELECT owner_id FROM practice_owners));

DELETE FROM vehicles WHERE owner_id IN (SELECT owner_id FROM practice_owners);
DELETE FROM owner_sessions WHERE owner_id IN (SELECT owner_id FROM practice_owners);
DELETE FROM consent_records WHERE owner_id IN (SELECT owner_id FROM practice_owners);
DELETE FROM notification_settings WHERE owner_id IN (SELECT owner_id FROM practice_owners);
DELETE FROM owners WHERE owner_id IN (SELECT owner_id FROM practice_owners);
