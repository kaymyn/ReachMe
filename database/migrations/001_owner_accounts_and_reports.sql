-- 001: owner accounts, sessions, vehicle names, report status, extra categories
-- additive and idempotent: safe to run repeatedly, never drops data

-- tables that exist in the live database but were missing from init.sql
CREATE TABLE IF NOT EXISTS reports (
    report_id SERIAL PRIMARY KEY,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(vehicle_id),
    category VARCHAR(30) NOT NULL,
    details TEXT,
    reporter_contact VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notification_settings (
    settings_id SERIAL PRIMARY KEY,
    owner_id INTEGER NOT NULL UNIQUE REFERENCES owners(owner_id),
    notification_preference VARCHAR(10) NOT NULL
        CHECK (notification_preference IN ('SMS', 'Email')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS consent_records (
    consent_id SERIAL PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES owners(owner_id),
    sms_consent BOOLEAN NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notifications (
    notification_id SERIAL PRIMARY KEY,
    report_id INTEGER NOT NULL REFERENCES reports(report_id),
    owner_id INTEGER NOT NULL REFERENCES owners(owner_id),
    notification_preference VARCHAR(10) NOT NULL
        CHECK (notification_preference IN ('SMS', 'Email')),
    notification_contact VARCHAR(255) NOT NULL,
    notification_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (notification_status IN ('pending', 'sent', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- owner accounts: display name and password login
ALTER TABLE owners ADD COLUMN IF NOT EXISTS owner_name VARCHAR(100);
ALTER TABLE owners ADD COLUMN IF NOT EXISTS password_hash TEXT;

-- vehicles: optional name, plate becomes optional (Figma marks it optional)
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS vehicle_name VARCHAR(60);
ALTER TABLE vehicles ALTER COLUMN license_plate DROP NOT NULL;

-- reports: owner read status, self-reported damage details, duplicate protection
ALTER TABLE reports ADD COLUMN IF NOT EXISTS report_status VARCHAR(20) NOT NULL DEFAULT 'new';
ALTER TABLE reports ADD COLUMN IF NOT EXISTS viewed_at TIMESTAMPTZ;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS reporter_name VARCHAR(100);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS insurance_company VARCHAR(100);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS policy_number VARCHAR(60);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS submission_id VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS reports_submission_id_key
ON reports(submission_id)
WHERE submission_id IS NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'reports_report_status_check'
    ) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_report_status_check
            CHECK (report_status IN ('new', 'viewed'));
    END IF;
END $$;

-- categories: keep the four official values, add Lights and Self-Reported Damage
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_category_check;
ALTER TABLE reports ADD CONSTRAINT reports_category_check CHECK (
    category IN (
        'Hit-and-Run',
        'Blocked Car',
        'Break-In',
        'Other',
        'Lights',
        'Self-Reported Damage'
    )
);

-- owner login sessions (only a hash of the session token is stored)
CREATE TABLE IF NOT EXISTS owner_sessions (
    session_id SERIAL PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES owners(owner_id),
    token_hash CHAR(64) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS owner_sessions_owner_id_idx ON owner_sessions(owner_id);
CREATE INDEX IF NOT EXISTS reports_vehicle_created_idx ON reports(vehicle_id, created_at DESC);
