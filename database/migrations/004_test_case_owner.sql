-- 004: owner account used by the ReachMe test cases (TC-01, TC-08)
--   login:    jordan@example.com
--   password: ReachMe!Test123 (stored only as its scrypt hash)
-- adds one owner with a vehicle, an active QR code, email alerts and unread
-- reports. does nothing if the email or phone number is already taken, so it
-- never changes an existing account.

DO $$
DECLARE
    new_owner_id INTEGER;
    new_vehicle_id INTEGER;
BEGIN
    IF EXISTS (
        SELECT 1 FROM owners
        WHERE lower(email_address) = 'jordan@example.com' OR phone_number = '4085550142'
    ) THEN
        RETURN;
    END IF;

    INSERT INTO owners (owner_name, phone_number, email_address, password_hash)
    VALUES (
        'Jordan Lee',
        '4085550142',
        'jordan@example.com',
        'scrypt$16384$8$1$1e7ad3825c6c4ab87de909365d775ef4$4c5bebc24edec9f2bf856028ae61a1a7009fc7ee6320ea8ef0794eb3d78a8b7d'
    )
    RETURNING owner_id INTO new_owner_id;

    INSERT INTO notification_settings (owner_id, notification_preference)
    VALUES (new_owner_id, 'Email');

    INSERT INTO vehicles (owner_id, license_plate, vehicle_name, body_type, color)
    VALUES (
        new_owner_id,
        CASE WHEN EXISTS (SELECT 1 FROM vehicles WHERE license_plate = '8JRD142')
             THEN NULL ELSE '8JRD142' END,
        'Jordan''s Sedan',
        'Sedan',
        'Silver'
    )
    RETURNING vehicle_id INTO new_vehicle_id;

    INSERT INTO qr_codes (vehicle_id, qr_code)
    VALUES (new_vehicle_id, md5(random()::text || clock_timestamp()::text || new_vehicle_id::text));

    -- unread ("New") reports for TC-08, plus one already viewed
    INSERT INTO reports (vehicle_id, category, details, created_at, report_status, viewed_at)
    VALUES
        (new_vehicle_id, 'Blocked Car', 'Your car is blocking the driveway.',
         CURRENT_TIMESTAMP - INTERVAL '2 hours', 'new', NULL),
        (new_vehicle_id, 'Lights', 'Your headlights are still on.',
         CURRENT_TIMESTAMP - INTERVAL '1 day', 'new', NULL),
        (new_vehicle_id, 'Other', 'Your car alarm went off twice this morning.',
         CURRENT_TIMESTAMP - INTERVAL '3 days', 'viewed', CURRENT_TIMESTAMP - INTERVAL '2 days');
END $$;
