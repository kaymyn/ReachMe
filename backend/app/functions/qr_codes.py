# qr code functions
import io
from secrets import token_urlsafe

import qrcode
from qrcode.constants import ERROR_CORRECT_M

from app.database import get_connection
from app.functions.common import (
    build_report_url,
    require_vehicle_owner,
    vehicle_display_name,
)

# A1 - generate a unique qr code for each registered vehicle
# fr 01-fr 03 - connect the vehicle, owner, and qr code
# the token is random and carries no owner or vehicle information
def generate_qr_code():
    qr_token = token_urlsafe(16)

    return {
        "qr_token": qr_token,
        "qr_url": build_report_url(qr_token),
    }


# render the public report URL as a PNG (generated on request, not stored)
def render_qr_png(qr_url: str, box_size: int = 12):
    qr = qrcode.QRCode(error_correction=ERROR_CORRECT_M, box_size=box_size, border=4)
    qr.add_data(qr_url)
    qr.make(fit=True)
    image = qr.make_image(fill_color="#121d29", back_color="white")

    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


# R1 - scan a vehicle qr code
# fr 37-fr 39 - find the qr and vehicle information
# returns only public, non-identifying vehicle information
def get_qr_info(qr_code: str):
    result = get_qr_status(qr_code)
    return result["vehicle"] if result["status"] == "active" else None


# distinguishes active, replaced, inactive, and unknown tokens
def get_qr_status(qr_code: str):
    if not qr_code or len(qr_code) > 128:
        return {"status": "not_found", "vehicle": None}

    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    qr.qr_status,
                    qr.vehicle_id,
                    vehicle.license_plate,
                    vehicle.vehicle_name,
                    vehicle.vehicle_status,
                    vehicle.body_type,
                    vehicle.color
                FROM qr_codes AS qr
                JOIN vehicles AS vehicle
                    ON qr.vehicle_id = vehicle.vehicle_id
                WHERE qr.qr_code = %s;
                """,
                (qr_code,),
            )

            row = cursor.fetchone()

    if row is None:
        return {"status": "not_found", "vehicle": None}

    (qr_status, vehicle_id, license_plate, vehicle_name, vehicle_status,
     body_type, color) = row

    if qr_status == "replaced":
        return {"status": "replaced", "vehicle": None}

    if qr_status != "active" or vehicle_status != "active":
        return {"status": "inactive", "vehicle": None}

    return {
        "status": "active",
        "vehicle": {
            # internal id is used server-side only; never sent to reporters
            "vehicleID": vehicle_id,
            "vehicleName": vehicle_display_name(vehicle_name, license_plate),
            "licensePlate": license_plate,
            # appearance only (visible on the car itself), for the reporter page
            "bodyType": body_type,
            "color": color,
        },
    }


def _insert_qr(cursor, vehicle_id: int):
    qr_data = generate_qr_code()
    cursor.execute(
        """
        INSERT INTO qr_codes (vehicle_id, qr_code)
        VALUES (%s, %s)
        RETURNING qr_id, created_at;
        """,
        (vehicle_id, qr_data["qr_token"]),
    )
    qr_id, created_at = cursor.fetchone()
    return {
        "qrID": qr_id,
        "qrCode": qr_data["qr_token"],
        "qrURL": qr_data["qr_url"],
        "status": "active",
        "createdAt": created_at,
    }


# create the first qr code for a new vehicle (called inside its transaction)
def create_vehicle_qr(cursor, vehicle_id: int):
    return _insert_qr(cursor, vehicle_id)


# owner view of the current qr code for one of their vehicles
def get_vehicle_qr(owner_id: int, vehicle_id: int):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            require_vehicle_owner(cursor, owner_id, vehicle_id)
            cursor.execute(
                """
                SELECT qr_id, qr_code, qr_status, created_at, deactivated_at
                FROM qr_codes
                WHERE vehicle_id = %s
                ORDER BY (qr_status = 'active') DESC, created_at DESC, qr_id DESC
                LIMIT 1;
                """,
                (vehicle_id,),
            )
            row = cursor.fetchone()

    if row is None:
        return {"status": "none", "qrCode": None, "qrURL": None}

    qr_id, qr_code, qr_status, created_at, deactivated_at = row
    return {
        "qrID": qr_id,
        "qrCode": qr_code if qr_status == "active" else None,
        "qrURL": build_report_url(qr_code) if qr_status == "active" else None,
        "status": qr_status,
        "createdAt": created_at,
        "deactivatedAt": deactivated_at,
    }


# A1, A2 - replace a lost or damaged qr code (the old code stops working)
# the old token stops working immediately, in the same transaction
def replace_vehicle_qr(owner_id: int, vehicle_id: int):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            require_vehicle_owner(cursor, owner_id, vehicle_id)
            cursor.execute(
                "SELECT vehicle_status FROM vehicles WHERE vehicle_id = %s FOR UPDATE;",
                (vehicle_id,),
            )
            if cursor.fetchone()[0] != "active":
                raise ValueError("This vehicle is inactive")

            cursor.execute(
                """
                UPDATE qr_codes
                SET qr_status = 'replaced', deactivated_at = CURRENT_TIMESTAMP
                WHERE vehicle_id = %s AND qr_status = 'active';
                """,
                (vehicle_id,),
            )
            new_qr = _insert_qr(cursor, vehicle_id)
        connection.commit()

    return new_qr


# deactivate without issuing a new code (reports via the old code stop)
def deactivate_vehicle_qr(owner_id: int, vehicle_id: int):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            require_vehicle_owner(cursor, owner_id, vehicle_id)
            cursor.execute(
                """
                UPDATE qr_codes
                SET qr_status = 'inactive', deactivated_at = CURRENT_TIMESTAMP
                WHERE vehicle_id = %s AND qr_status = 'active';
                """,
                (vehicle_id,),
            )
            changed = cursor.rowcount
        connection.commit()

    return {"vehicleID": vehicle_id, "deactivated": changed > 0, "status": "inactive"}
