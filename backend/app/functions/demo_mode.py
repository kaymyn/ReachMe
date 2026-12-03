# demo mode (DEMO_MODE=true): owner pages work without logging in by acting as
# one demo owner with one demo vehicle. the normal login/session code is
# unchanged; a real logged-in session always takes precedence over the demo.
# reporter pages are public in every mode and never see demo owner details.
import os

from app.database import get_connection
from app.functions.common import normalize_email, normalize_phone

# fixed advisory-lock key so two first requests cannot create two demo owners
_SEED_LOCK = 7_310_423


def is_demo_mode():
    return os.getenv("DEMO_MODE", "false").strip().lower() in ("1", "true", "yes", "on")


def _demo_settings():
    return {
        "name": os.getenv("DEMO_OWNER_NAME", "Demo Owner").strip() or "Demo Owner",
        # where demo notifications go: set these to an inbox/phone you control
        "email": normalize_email(os.getenv("DEMO_OWNER_EMAIL")) or None,
        "phone": normalize_phone(os.getenv("DEMO_OWNER_PHONE")) or "5550100100",
        "vehicle_name": os.getenv("DEMO_VEHICLE_NAME", "Demo Vehicle").strip() or "Demo Vehicle",
    }


# returns the demo owner's id, creating the owner, vehicle, qr code and
# notification preference the first time. existing data is never deleted.
def get_demo_owner_id():
    from app.functions.qr_codes import create_vehicle_qr  # avoid import cycle

    settings = _demo_settings()
    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT owner_id, account_status FROM owners WHERE is_demo ORDER BY owner_id LIMIT 1;"
            )
            row = cursor.fetchone()
            if row is not None and row[1] == "active" and _has_vehicle(cursor, row[0]):
                return row[0]

            cursor.execute("SELECT pg_advisory_xact_lock(%s);", (_SEED_LOCK,))
            cursor.execute(
                "SELECT owner_id FROM owners WHERE is_demo ORDER BY owner_id LIMIT 1;"
            )
            row = cursor.fetchone()

            if row is None:
                cursor.execute(
                    """
                    INSERT INTO owners (owner_name, phone_number, email_address, is_demo)
                    VALUES (%s, %s, %s, TRUE)
                    RETURNING owner_id;
                    """,
                    (settings["name"], settings["phone"], settings["email"]),
                )
                owner_id = cursor.fetchone()[0]
                if settings["email"]:
                    cursor.execute(
                        """
                        INSERT INTO notification_settings (owner_id, notification_preference)
                        VALUES (%s, 'Email')
                        ON CONFLICT (owner_id) DO NOTHING;
                        """,
                        (owner_id,),
                    )
            else:
                owner_id = row[0]
                # a demo visitor may have deactivated the account; bring it back
                cursor.execute(
                    "UPDATE owners SET account_status = 'active' WHERE owner_id = %s;",
                    (owner_id,),
                )

            if not _has_vehicle(cursor, owner_id):
                cursor.execute(
                    """
                    INSERT INTO vehicles (owner_id, vehicle_name, body_type, color)
                    VALUES (%s, %s, 'Sedan', 'Blue')
                    RETURNING vehicle_id;
                    """,
                    (owner_id, settings["vehicle_name"]),
                )
                create_vehicle_qr(cursor, cursor.fetchone()[0])
        connection.commit()

    return owner_id


def _has_vehicle(cursor, owner_id: int):
    cursor.execute(
        "SELECT 1 FROM vehicles WHERE owner_id = %s AND vehicle_status = 'active' LIMIT 1;",
        (owner_id,),
    )
    return cursor.fetchone() is not None
