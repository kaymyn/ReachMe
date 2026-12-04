-- 002: vehicle body type and color chosen by the owner (additive, idempotent)
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS body_type VARCHAR(10);
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS color VARCHAR(12);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicles_body_type_check') THEN
        ALTER TABLE vehicles ADD CONSTRAINT vehicles_body_type_check
            CHECK (body_type IS NULL OR body_type IN ('Sedan', 'SUV', 'Coupe', 'Truck', 'Van'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicles_color_check') THEN
        ALTER TABLE vehicles ADD CONSTRAINT vehicles_color_check
            CHECK (color IS NULL OR color IN
                ('Silver', 'White', 'Black', 'Gray', 'Red', 'Blue', 'Green', 'Beige'));
    END IF;
END $$;
