# reporter functions
import os
from secrets import token_urlsafe
from typing import Callable, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.database import get_connection
from app.functions.common import clean_text, get_latest_sms_consent
from app.functions.demo_mode import demo_notification_email
from app.functions.qr_codes import get_qr_status
from app.notifications import deliver_notification


class QrUnavailableError(Exception):
    def __init__(self, status: str):
        self.status = status
        messages = {
            "not_found": "This QR code was not recognized.",
            "replaced": "This QR code has been replaced by the vehicle owner.",
            "inactive": "This QR code is no longer active.",
        }
        super().__init__(messages.get(status, "This QR code is not available."))


class ReportRateLimitedError(Exception):
    def __init__(self):
        super().__init__(
            "Too many reports were sent for this vehicle in the last few minutes. "
            "Please try again later."
        )


def _int_setting(name: str, default: int):
    try:
        return max(1, int(os.getenv(name, "").strip() or default))
    except ValueError:
        return default


# A3 - limit spam: at most REPORT_LIMIT_PER_QR reports per vehicle within
# REPORT_LIMIT_WINDOW_MINUTES (defaults: 10 per 10 minutes)
def report_limit_settings():
    return (
        _int_setting("REPORT_LIMIT_PER_QR", 10),
        _int_setting("REPORT_LIMIT_WINDOW_MINUTES", 10),
    )


def _check_report_rate_limit(cursor, vehicle_id: int):
    limit, window_minutes = report_limit_settings()
    # lock the vehicle row so simultaneous submits are counted one at a time
    cursor.execute("SELECT 1 FROM vehicles WHERE vehicle_id = %s FOR UPDATE;", (vehicle_id,))
    cursor.execute(
        """
        SELECT COUNT(*) FROM reports
        WHERE vehicle_id = %s
          AND created_at > CURRENT_TIMESTAMP - make_interval(mins => %s);
        """,
        (vehicle_id, window_minutes),
    )
    if cursor.fetchone()[0] >= limit:
        raise ReportRateLimitedError()


# R1, R5 - public vehicle information for a scanned qr code
# never includes owner phone, email, name, or internal ids
def get_public_qr_info(qr_code: str):
    result = get_qr_status(qr_code)

    if result["status"] != "active":
        raise QrUnavailableError(result["status"])

    vehicle = result["vehicle"]
    return {
        "qrCode": qr_code,
        "status": "active",
        "vehicleName": vehicle["vehicleName"],
        "licensePlate": vehicle["licensePlate"],
        "bodyType": vehicle["bodyType"],
        "color": vehicle["color"],
    }


# R2-R5 - collect the reporter's submission
# fr 40-fr 53 - support categories, details, contact, and private submission
class ReportSubmission(BaseModel):
    qrCode: str = Field(min_length=1, max_length=128)
    category: Literal[
        "Hit-and-Run",
        "Blocked Car",
        "Break-In",
        "Other",
        "Lights",
        "Self-Reported Damage",
    ]
    details: str | None = Field(default=None, max_length=2000)
    reporterContact: str | None = Field(default=None, max_length=255)
    reporterName: str | None = Field(default=None, max_length=100)
    insuranceCompany: str | None = Field(default=None, max_length=100)
    policyNumber: str | None = Field(default=None, max_length=60)
    # random id from the browser so a retried or double-clicked submit
    # creates only one report
    submissionID: str | None = Field(
        default=None, min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$"
    )

    @field_validator(
        "details", "reporterContact", "reporterName", "insuranceCompany", "policyNumber"
    )
    @classmethod
    def strip_blank(cls, value):
        return clean_text(value)

    @model_validator(mode="after")
    def check_self_reported_damage(self):
        if self.category == "Self-Reported Damage":
            if not self.reporterName or not self.reporterContact:
                raise ValueError(
                    "Name and contact information are required when reporting "
                    "damage you caused"
                )
        else:
            # insurance details only belong to self-reported damage
            self.insuranceCompany = None
            self.policyNumber = None
        return self


def _existing_submission(cursor, submission_id: str):
    cursor.execute(
        "SELECT submission_id, category, created_at FROM reports WHERE submission_id = %s;",
        (submission_id,),
    )
    return cursor.fetchone()


# the reporter gets an opaque reference, never the internal report id
def _public_receipt(reference, category, created_at, duplicate=False):
    return {
        "reference": reference,
        "category": category,
        "createdAt": created_at,
        "status": "received",
        "duplicate": duplicate,
    }


# R5, O4, A4 - submit a report and create a notification record
# fr 48-fr 53 - connect the report to the vehicle owner notification
# schedule(fn, *args) runs delivery after the response (FastAPI background
# task); without it, delivery runs inline once the report is committed
def submit_report(report: ReportSubmission, schedule: Callable | None = None):
    qr_result = get_qr_status(report.qrCode)

    if qr_result["status"] != "active":
        raise QrUnavailableError(qr_result["status"])

    vehicle_id = qr_result["vehicle"]["vehicleID"]
    # every report gets an opaque reference; the browser's id is reused so a
    # retried submit is recognised as the same report
    reference = report.submissionID or token_urlsafe(18)

    with get_connection() as connection:
        with connection.cursor() as cursor:
            if report.submissionID:
                existing = _existing_submission(cursor, report.submissionID)
                if existing is not None:
                    return _public_receipt(*existing, duplicate=True)

            _check_report_rate_limit(cursor, vehicle_id)

            cursor.execute(
                """
                INSERT INTO reports (
                    vehicle_id,
                    category,
                    details,
                    reporter_contact,
                    reporter_name,
                    insurance_company,
                    policy_number,
                    submission_id
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (submission_id) WHERE submission_id IS NOT NULL
                DO NOTHING
                RETURNING report_id, created_at;
                """,
                (
                    vehicle_id,
                    report.category,
                    report.details,
                    report.reporterContact,
                    report.reporterName,
                    report.insuranceCompany,
                    report.policyNumber,
                    reference,
                ),
            )

            report_row = cursor.fetchone()

            if report_row is None:
                # a concurrent request with the same submission id won the race
                connection.rollback()
                existing = _existing_submission(cursor, reference)
                return _public_receipt(*existing, duplicate=True)

            report_id, report_created_at = report_row

            notification_id = queue_owner_notification(cursor, report_id, vehicle_id)
            connection.commit()

    # sent only after the commit, so a provider failure never loses the report
    if notification_id is not None:
        (schedule or (lambda fn, *args: fn(*args)))(deliver_notification, notification_id)

    return _public_receipt(reference, report.category, report_created_at)


# record a pending notification for the owner's chosen method
# app.notifications delivers it and stores the result: sent, failed, or
# dry_run (built and logged but deliberately not sent)
def queue_owner_notification(cursor, report_id: int, vehicle_id: int):
    cursor.execute(
        """
        SELECT
            owner.owner_id,
            owner.phone_number,
            owner.email_address,
            settings.notification_preference,
            owner.is_demo
        FROM vehicles AS vehicle
        JOIN owners AS owner
            ON vehicle.owner_id = owner.owner_id
        LEFT JOIN notification_settings AS settings
            ON owner.owner_id = settings.owner_id
        WHERE vehicle.vehicle_id = %s
          AND owner.account_status = 'active';
        """,
        (vehicle_id,),
    )

    owner_row = cursor.fetchone()

    if owner_row is None:
        return None

    owner_id, phone_number, email_address, notification_preference, is_demo = owner_row

    if notification_preference == "SMS":
        # sms stays disabled until explicit consent is on record
        if not get_latest_sms_consent(cursor, owner_id)["smsConsent"]:
            return None
        notification_contact = phone_number
    elif notification_preference == "Email":
        notification_contact = email_address
        if is_demo:
            # the demo owner's stored address is set once at creation and can
            # be edited by any demo visitor; DEMO_OWNER_EMAIL decides
            notification_contact = demo_notification_email() or email_address
    else:
        return None

    if not notification_contact:
        return None

    cursor.execute(
        """
        INSERT INTO notifications (
            report_id,
            owner_id,
            notification_preference,
            notification_contact
        )
        VALUES (%s, %s, %s, %s)
        RETURNING notification_id;
        """,
        (report_id, owner_id, notification_preference, notification_contact),
    )

    return cursor.fetchone()[0]
