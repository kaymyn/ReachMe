-- 003: demo owner flag and notification delivery tracking (additive, idempotent)

-- marks the single owner used when DEMO_MODE=true
ALTER TABLE owners ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

-- delivery results for each notification
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS provider VARCHAR(30);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS provider_message_id VARCHAR(255);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS error_message VARCHAR(500);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;

-- 'dry_run' = message was built and logged but deliberately not sent
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_notification_status_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_notification_status_check
    CHECK (notification_status IN ('pending', 'sent', 'failed', 'dry_run'));
