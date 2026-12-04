# vehicle owner functions
# every function takes the authenticated owner id from the session and
# checks ownership in SQL; ids supplied by the browser are never trusted alone
import re
from typing import Literal

import psycopg
from pydantic import BaseModel, Field, field_validator

from app.database import get_connection
from app.functions.common import (
    DUMMY_PASSWORD_HASH,
    REPORT_CATEGORIES,
    clean_text,
    clear_failed_logins,
    create_session,
    get_latest_sms_consent,
    get_notification_preference,
    hash_password,
    is_login_locked,
    is_valid_email,
    is_valid_phone,
    normalize_email,
    normalize_phone,
    record_failed_login,
    require_report_owner,
    require_vehicle_owner,
    revoke_all_sessions,
    validate_new_password,
    vehicle_display_name,
    verify_password,
)
from app.functions.qr_codes import create_vehicle_qr


class AuthenticationError(Exception):
    pass


class ConflictError(Exception):
    pass


# ---------------------------------------------------------------------------
# accounts
# ---------------------------------------------------------------------------

# us 04 - collect owner account information
# fr 12-fr 15 - register the owner
class OwnerRegistration(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    phoneNumber: str = Field(min_length=1, max_length=30)
    emailAddress: str | None = Field(default=None, max_length=255)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("name")
    @classmethod
    def strip_name(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Name is required")
        return value


def _phone_taken(cursor, phone: str, exclude_owner_id: int | None = None):
    cursor.execute(
        """
        SELECT 1 FROM owners
        WHERE regexp_replace(phone_number, '[^0-9]', '', 'g') = %s
          AND owner_id <> %s;
        """,
        (re.sub(r"\D", "", phone), exclude_owner_id or 0),
    )
    return cursor.fetchone() is not None


def _email_taken(cursor, email: str, exclude_owner_id: int | None = None):
    cursor.execute(
        "SELECT 1 FROM owners WHERE lower(email_address) = %s AND owner_id <> %s;",
        (email, exclude_owner_id or 0),
    )
    return cursor.fetchone() is not None


# us 04 - create the owner account and start a session
def register_owner(registration: OwnerRegistration):
    phone = normalize_phone(registration.phoneNumber)
    email = normalize_email(registration.emailAddress)

    if not is_valid_phone(phone):
        raise ValueError("Enter a valid phone number")
    if email is not None and not is_valid_email(email):
        raise ValueError("Enter a valid email address")
    validate_new_password(registration.password)

    with get_connection() as connection:
        with connection.cursor() as cursor:
            if _phone_taken(cursor, phone):
                raise ConflictError("An account with this phone number already exists")
            if email and _email_taken(cursor, email):
                raise ConflictError("An account with this email address already exists")

            try:
                cursor.execute(
                    """
                    INSERT INTO owners (owner_name, phone_number, email_address, password_hash)
                    VALUES (%s, %s, %s, %s)
                    RETURNING owner_id;
                    """,
                    (registration.name, phone, email, hash_password(registration.password)),
                )
            except psycopg.errors.UniqueViolation:
                raise ConflictError("An account with these details already exists")

            owner_id = cursor.fetchone()[0]
            token = create_session(cursor, owner_id)
        connection.commit()

    return {"owner": get_owner_profile(owner_id), "sessionToken": token}


class OwnerLogin(BaseModel):
    identifier: str = Field(min_length=1, max_length=255)
    password: str = Field(min_length=1, max_length=128)


# us 07 - log in with email or phone number and password
def login_owner(login: OwnerLogin):
    identifier = login.identifier.strip()
    throttle_key = identifier.lower()

    if is_login_locked(throttle_key):
        raise AuthenticationError(
            "Too many unsuccessful attempts. Please wait 15 minutes and try again."
        )

    with get_connection() as connection:
        with connection.cursor() as cursor:
            if "@" in identifier:
                cursor.execute(
                    """
                    SELECT owner_id, password_hash FROM owners
                    WHERE lower(email_address) = %s AND account_status = 'active';
                    """,
                    (normalize_email(identifier),),
                )
            else:
                digits = re.sub(r"\D", "", identifier)
                cursor.execute(
                    """
                    SELECT owner_id, password_hash FROM owners
                    WHERE regexp_replace(phone_number, '[^0-9]', '', 'g') = %s
                      AND account_status = 'active';
                    """,
                    (digits or "-",),
                )
            row = cursor.fetchone()

            stored_hash = row[1] if row else None
            # always run a hash so timing does not reveal whether the account exists
            valid = verify_password(login.password, stored_hash or DUMMY_PASSWORD_HASH)

            if row is None or not stored_hash or not valid:
                record_failed_login(throttle_key)
                raise AuthenticationError("Incorrect email/phone number or password")

            clear_failed_logins(throttle_key)
            token = create_session(cursor, row[0])
        connection.commit()

    return {"owner": get_owner_profile(row[0]), "sessionToken": token}


# private profile for the signed-in owner only
def get_owner_profile(owner_id: int):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT owner_name, phone_number, email_address, account_status, created_at
                FROM owners WHERE owner_id = %s;
                """,
                (owner_id,),
            )
            name, phone, email, account_status, created_at = cursor.fetchone()
            preference = get_notification_preference(cursor, owner_id)
            consent = get_latest_sms_consent(cursor, owner_id)
            vehicles = _list_vehicles(cursor, owner_id)

    return {
        "ownerID": owner_id,
        "name": name,
        "phoneNumber": phone,
        "emailAddress": email,
        "accountStatus": account_status,
        "createdAt": created_at,
        "notificationPreference": preference,
        "smsConsent": consent["smsConsent"],
        "smsConsentRecordedAt": consent["recordedAt"],
        "smsEnabled": preference == "SMS" and consent["smsConsent"],
        "vehicles": vehicles,
    }


class AccountUpdate(BaseModel):
    phoneNumber: str | None = Field(default=None, max_length=30)
    emailAddress: str | None = Field(default=None, max_length=255)
    removeEmail: bool = False


# us 08 - update contact information
def update_account(owner_id: int, update: AccountUpdate):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT phone_number, email_address FROM owners WHERE owner_id = %s FOR UPDATE;",
                (owner_id,),
            )
            current_phone, current_email = cursor.fetchone()
            preference = get_notification_preference(cursor, owner_id)

            if update.phoneNumber is not None:
                phone = normalize_phone(update.phoneNumber)
                if not is_valid_phone(phone):
                    raise ValueError("Enter a valid phone number")
                if _phone_taken(cursor, phone, owner_id):
                    raise ConflictError("Another account already uses this phone number")
                if re.sub(r"\D", "", phone) != re.sub(r"\D", "", current_phone):
                    cursor.execute(
                        "UPDATE owners SET phone_number = %s WHERE owner_id = %s;",
                        (phone, owner_id),
                    )
                    # consent belongs to a phone number: a new number needs new consent
                    if get_latest_sms_consent(cursor, owner_id)["smsConsent"]:
                        cursor.execute(
                            "INSERT INTO consent_records (owner_id, sms_consent) VALUES (%s, FALSE);",
                            (owner_id,),
                        )

            if update.removeEmail:
                if preference == "Email":
                    raise ValueError(
                        "Email is your notification method. Choose another method first."
                    )
                cursor.execute(
                    "UPDATE owners SET email_address = NULL WHERE owner_id = %s;",
                    (owner_id,),
                )
            elif update.emailAddress is not None:
                email = normalize_email(update.emailAddress)
                if not is_valid_email(email):
                    raise ValueError("Enter a valid email address")
                if _email_taken(cursor, email, owner_id):
                    raise ConflictError("Another account already uses this email address")
                cursor.execute(
                    "UPDATE owners SET email_address = %s WHERE owner_id = %s;",
                    (email, owner_id),
                )
        connection.commit()

    return get_owner_profile(owner_id)


class PasswordChange(BaseModel):
    currentPassword: str = Field(min_length=1, max_length=128)
    newPassword: str = Field(min_length=1, max_length=128)


def change_password(owner_id: int, change: PasswordChange, keep_token: str | None):
    validate_new_password(change.newPassword)

    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT password_hash FROM owners WHERE owner_id = %s FOR UPDATE;",
                (owner_id,),
            )
            if not verify_password(change.currentPassword, cursor.fetchone()[0]):
                raise AuthenticationError("Current password is incorrect")

            cursor.execute(
                "UPDATE owners SET password_hash = %s WHERE owner_id = %s;",
                (hash_password(change.newPassword), owner_id),
            )
            # sign out every other device
            revoke_all_sessions(cursor, owner_id, keep_token=keep_token)
        connection.commit()

    return {"passwordChanged": True}


class AccountDeactivation(BaseModel):
    password: str = Field(min_length=1, max_length=128)


# deactivates (does not delete) the account, its vehicles, and its qr codes
def deactivate_account(owner_id: int, request: AccountDeactivation):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT password_hash FROM owners WHERE owner_id = %s FOR UPDATE;",
                (owner_id,),
            )
            if not verify_password(request.password, cursor.fetchone()[0]):
                raise AuthenticationError("Password is incorrect")

            cursor.execute(
                """
                UPDATE qr_codes SET qr_status = 'inactive', deactivated_at = CURRENT_TIMESTAMP
                WHERE qr_status = 'active'
                  AND vehicle_id IN (SELECT vehicle_id FROM vehicles WHERE owner_id = %s);
                """,
                (owner_id,),
            )
            cursor.execute(
                "UPDATE vehicles SET vehicle_status = 'inactive' WHERE owner_id = %s;",
                (owner_id,),
            )
            cursor.execute(
                "UPDATE owners SET account_status = 'inactive' WHERE owner_id = %s;",
                (owner_id,),
            )
            revoke_all_sessions(cursor, owner_id)
        connection.commit()

    return {"accountStatus": "inactive"}


# ---------------------------------------------------------------------------
# vehicles
# ---------------------------------------------------------------------------

BodyType = Literal["Sedan", "SUV", "Coupe", "Truck", "Van"]
VehicleColor = Literal["Silver", "White", "Black", "Gray", "Red", "Blue", "Green", "Beige"]


class VehicleRegistration(BaseModel):
    licensePlate: str | None = Field(default=None, max_length=20)
    vehicleName: str | None = Field(default=None, max_length=60)
    # appearance shown in the owner's app; never used to identify the owner
    bodyType: BodyType | None = None
    color: VehicleColor | None = None

    @field_validator("licensePlate")
    @classmethod
    def normalize_plate(cls, value):
        value = clean_text(value)
        if value is None:
            return None
        value = re.sub(r"\s+", " ", value.upper())
        if not re.fullmatch(r"[A-Z0-9 \-]{1,20}", value):
            raise ValueError("License plates may contain only letters, numbers, spaces, and dashes")
        return value

    @field_validator("vehicleName")
    @classmethod
    def strip_name(cls, value):
        return clean_text(value)


def _vehicle_row_to_dict(row):
    (vehicle_id, license_plate, vehicle_name, vehicle_status, created_at,
     qr_status, new_count, total_count, body_type, color) = row
    return {
        "vehicleID": vehicle_id,
        "licensePlate": license_plate,
        "vehicleName": vehicle_name,
        "displayName": vehicle_display_name(vehicle_name, license_plate),
        "status": vehicle_status,
        "qrStatus": qr_status or "none",
        "newReportCount": new_count,
        "reportCount": total_count,
        "bodyType": body_type,
        "color": color,
        "createdAt": created_at,
    }


def _list_vehicles(cursor, owner_id: int, vehicle_id: int | None = None):
    cursor.execute(
        """
        SELECT
            vehicle.vehicle_id,
            vehicle.license_plate,
            vehicle.vehicle_name,
            vehicle.vehicle_status,
            vehicle.created_at,
            (
                SELECT qr.qr_status FROM qr_codes AS qr
                WHERE qr.vehicle_id = vehicle.vehicle_id
                ORDER BY (qr.qr_status = 'active') DESC, qr.created_at DESC
                LIMIT 1
            ),
            (
                SELECT COUNT(*) FROM reports AS report
                WHERE report.vehicle_id = vehicle.vehicle_id
                  AND report.report_status = 'new'
            ),
            (
                SELECT COUNT(*) FROM reports AS report
                WHERE report.vehicle_id = vehicle.vehicle_id
            ),
            vehicle.body_type,
            vehicle.color
        FROM vehicles AS vehicle
        WHERE vehicle.owner_id = %s
          AND (%s::int IS NULL OR vehicle.vehicle_id = %s::int)
        ORDER BY vehicle.created_at, vehicle.vehicle_id;
        """,
        (owner_id, vehicle_id, vehicle_id),
    )
    return [_vehicle_row_to_dict(row) for row in cursor.fetchall()]


def list_vehicles(owner_id: int):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            return _list_vehicles(cursor, owner_id)


# us 04 - register a vehicle and generate its qr code
def register_vehicle(owner_id: int, registration: VehicleRegistration):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            try:
                cursor.execute(
                    """
                    INSERT INTO vehicles (owner_id, license_plate, vehicle_name, body_type, color)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING vehicle_id;
                    """,
                    (
                        owner_id,
                        registration.licensePlate,
                        registration.vehicleName,
                        registration.bodyType,
                        registration.color,
                    ),
                )
            except psycopg.errors.UniqueViolation:
                raise ConflictError("This license plate is already registered")

            vehicle_id = cursor.fetchone()[0]
            qr = create_vehicle_qr(cursor, vehicle_id)
            vehicle = _list_vehicles(cursor, owner_id, vehicle_id)[0]
        connection.commit()

    return {"vehicle": vehicle, "qr": qr}


def update_vehicle(owner_id: int, vehicle_id: int, update: VehicleRegistration):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            require_vehicle_owner(cursor, owner_id, vehicle_id)
            try:
                cursor.execute(
                    """
                    UPDATE vehicles
                    SET license_plate = %s, vehicle_name = %s, body_type = %s, color = %s
                    WHERE vehicle_id = %s AND owner_id = %s;
                    """,
                    (
                        update.licensePlate,
                        update.vehicleName,
                        update.bodyType,
                        update.color,
                        vehicle_id,
                        owner_id,
                    ),
                )
            except psycopg.errors.UniqueViolation:
                raise ConflictError("This license plate is already registered")
            vehicle = _list_vehicles(cursor, owner_id, vehicle_id)[0]
        connection.commit()

    return vehicle


# ---------------------------------------------------------------------------
# reports (owner side)
# ---------------------------------------------------------------------------

def _report_summary(row):
    report_id, category, report_status, created_at, viewed_at = row
    return {
        "reportID": report_id,
        "category": category,
        "status": report_status,
        "createdAt": created_at,
        "viewedAt": viewed_at,
    }


# us 09 - view report history for one vehicle
# fr 31-fr 33 - return reports connected to one vehicle
def get_vehicle_report_history(
    owner_id: int,
    vehicle_id: int,
    category: str | None = None,
    month: str | None = None,
    status: str | None = None,
):
    if category is not None and category not in REPORT_CATEGORIES:
        raise ValueError("Unknown report category")
    if month is not None and not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
        raise ValueError("Month must look like YYYY-MM")
    if status is not None and status not in ("new", "viewed"):
        raise ValueError("Status must be new or viewed")

    with get_connection() as connection:
        with connection.cursor() as cursor:
            require_vehicle_owner(cursor, owner_id, vehicle_id)
            cursor.execute(
                """
                SELECT report_id, category, report_status, created_at, viewed_at
                FROM reports
                WHERE vehicle_id = %s
                  AND (%s::text IS NULL OR category = %s::text)
                  AND (%s::text IS NULL OR to_char(created_at, 'YYYY-MM') = %s::text)
                  AND (%s::text IS NULL OR report_status = %s::text)
                ORDER BY created_at DESC, report_id DESC;
                """,
                (vehicle_id, category, category, month, month, status, status),
            )
            reports = [_report_summary(row) for row in cursor.fetchall()]

            # months that have reports, for the history date filter
            cursor.execute(
                """
                SELECT DISTINCT to_char(created_at, 'YYYY-MM') AS month
                FROM reports WHERE vehicle_id = %s ORDER BY month DESC;
                """,
                (vehicle_id,),
            )
            months = [row[0] for row in cursor.fetchall()]

    return {
        "vehicleID": vehicle_id,
        "reports": reports,
        "availableMonths": months,
        "newCount": sum(1 for r in reports if r["status"] == "new"),
    }


def get_report_details(owner_id: int, report_id: int):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            vehicle_id = require_report_owner(cursor, owner_id, report_id)
            cursor.execute(
                """
                SELECT report_id, category, report_status, created_at, viewed_at,
                       details, reporter_name, reporter_contact,
                       insurance_company, policy_number
                FROM reports WHERE report_id = %s;
                """,
                (report_id,),
            )
            row = cursor.fetchone()
            cursor.execute(
                """
                SELECT notification_preference, notification_status, created_at
                FROM notifications WHERE report_id = %s
                ORDER BY created_at DESC LIMIT 1;
                """,
                (report_id,),
            )
            notification = cursor.fetchone()

    summary = _report_summary(row[:5])
    return {
        **summary,
        "vehicleID": vehicle_id,
        "details": row[5],
        "reporterName": row[6],
        "reporterContact": row[7],
        "insuranceCompany": row[8],
        "policyNumber": row[9],
        "notification": (
            {
                "method": notification[0],
                "status": notification[1],
                "createdAt": notification[2],
            }
            if notification
            else None
        ),
    }


def mark_report_viewed(owner_id: int, report_id: int):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            require_report_owner(cursor, owner_id, report_id)
            cursor.execute(
                """
                UPDATE reports
                SET report_status = 'viewed', viewed_at = COALESCE(viewed_at, CURRENT_TIMESTAMP)
                WHERE report_id = %s;
                """,
                (report_id,),
            )
        connection.commit()

    return get_report_details(owner_id, report_id)


# ---------------------------------------------------------------------------
# notification preferences and sms consent (stored separately)
# ---------------------------------------------------------------------------

# us 05 - collect the owner's notification preference
# fr 16-fr 19 - support sms or email notifications
class NotificationPreference(BaseModel):
    notificationPreference: Literal["SMS", "Email"]


# us 05 - save the owner's notification preference
def set_notification_preference(owner_id: int, preference: NotificationPreference):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT phone_number, email_address
                FROM owners
                WHERE owner_id = %s
                  AND account_status = 'active';
                """,
                (owner_id,),
            )

            owner = cursor.fetchone()

            if owner is None:
                raise ValueError("Owner was not found or is inactive")

            phone_number, email_address = owner

            if preference.notificationPreference == "SMS":
                # sms cannot become the active method without explicit consent
                if not get_latest_sms_consent(cursor, owner_id)["smsConsent"]:
                    raise ValueError("SMS requires your consent before it can be enabled")
                notification_contact = phone_number
            else:
                notification_contact = email_address

            if notification_contact is None:
                raise ValueError(
                    "The selected notification method has no contact information"
                )

            cursor.execute(
                """
                INSERT INTO notification_settings (
                    owner_id,
                    notification_preference
                )
                VALUES (%s, %s)
                ON CONFLICT (owner_id)
                DO UPDATE SET
                    notification_preference = EXCLUDED.notification_preference
                RETURNING settings_id;
                """,
                (
                    owner_id,
                    preference.notificationPreference,
                ),
            )

            settings_id = cursor.fetchone()[0]
            connection.commit()

    return {
        "settingsID": settings_id,
        "ownerID": owner_id,
        "notificationPreference": preference.notificationPreference,
    }


# us 06 - collect sms charge consent
# fr 20-fr 22 - store the owner's consent record
class SmsConsent(BaseModel):
    smsConsent: bool


# us 06 - save the owner's sms consent (an append-only record)
# agreeing does not by itself switch the notification method;
# withdrawing consent moves an SMS preference back to email when possible
def save_sms_consent(owner_id: int, consent: SmsConsent):
    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT email_address FROM owners WHERE owner_id = %s AND account_status = 'active';",
                (owner_id,),
            )
            owner = cursor.fetchone()
            if owner is None:
                raise ValueError("Owner was not found or is inactive")

            cursor.execute(
                """
                INSERT INTO consent_records (
                    owner_id,
                    sms_consent
                )
                VALUES (%s, %s)
                RETURNING consent_id, created_at;
                """,
                (
                    owner_id,
                    consent.smsConsent,
                ),
            )

            row = cursor.fetchone()

            preference = get_notification_preference(cursor, owner_id)
            if not consent.smsConsent and preference == "SMS" and owner[0]:
                cursor.execute(
                    """
                    UPDATE notification_settings SET notification_preference = 'Email'
                    WHERE owner_id = %s;
                    """,
                    (owner_id,),
                )
                preference = "Email"

            connection.commit()

    return {
        "consentID": row[0],
        "ownerID": owner_id,
        "smsConsent": consent.smsConsent,
        "notificationPreference": preference,
        "consentStatus": (
            "SMS consent recorded"
            if consent.smsConsent
            else "SMS not enabled"
        ),
        "createdAt": row[1],
    }
