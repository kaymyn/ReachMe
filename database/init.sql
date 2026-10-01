CREATE TABLE owners (
    owner_id SERIAL PRIMARY KEY,
    phone_number VARCHAR(20) NOT NULL UNIQUE,
    email_address VARCHAR(255) UNIQUE,
    account_status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE vehicles (
    vehicle_id SERIAL PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES owners(owner_id),
    license_plate VARCHAR(20) NOT NULL UNIQUE,
    vehicle_status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE qr_codes (
    qr_id SERIAL PRIMARY KEY,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(vehicle_id),
    qr_code TEXT NOT NULL UNIQUE,
    qr_status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deactivated_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX one_active_qr_per_vehicle
ON qr_codes(vehicle_id)
WHERE qr_status = 'active';