# deliver one queued notification and record what happened
# runs after the report is saved, so a provider problem never loses a report
import logging

from app.database import get_connection
from app.functions.common import get_public_app_url, vehicle_display_name
from app.notifications.email import send_email
from app.notifications.sms import send_sms

logger = logging.getLogger("reachme.notifications")


def build_message(category: str, vehicle_name: str, report_id: int):
    # owner-facing only; contains no reporter contact details
    link = f"{get_public_app_url()}/reports/{report_id}"
    subject = f"ReachMe: new {category} report for {vehicle_name}"
    text = (
        f"Someone reported \"{category}\" for {vehicle_name}.\n"
        f"View the report: {link}"
    )
    sms_text = f"ReachMe: new {category} report for {vehicle_name}. View: {link}"
    return subject, text, sms_text


def deliver_notification(notification_id: int):
    try:
        with get_connection() as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT n.notification_preference, n.notification_contact,
                           n.notification_status, r.report_id, r.category,
                           v.vehicle_name, v.license_plate
                    FROM notifications AS n
                    JOIN reports AS r ON r.report_id = n.report_id
                    JOIN vehicles AS v ON v.vehicle_id = r.vehicle_id
                    WHERE n.notification_id = %s;
                    """,
                    (notification_id,),
                )
                row = cursor.fetchone()
        if row is None:
            return None

        method, contact, status, report_id, category, vehicle_name, plate = row
        if status != "pending":
            # already handled (e.g. a retried background task)
            return {"status": status}

        subject, text, sms_text = build_message(
            category, vehicle_display_name(vehicle_name, plate), report_id
        )
        if method == "Email":
            result = send_email(contact, subject, text)
        else:
            result = send_sms(contact, sms_text)
    except Exception as error:  # never let delivery crash the request worker
        logger.exception("notification %s could not be delivered", notification_id)
        result = {"status": "failed", "provider": None, "messageID": None,
                  "error": f"Internal error: {type(error).__name__}"}

    try:
        with get_connection() as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    UPDATE notifications
                    SET notification_status = %s,
                        provider = %s,
                        provider_message_id = %s,
                        error_message = %s,
                        sent_at = CASE WHEN %s = 'sent' THEN CURRENT_TIMESTAMP END
                    WHERE notification_id = %s AND notification_status = 'pending';
                    """,
                    (
                        result["status"],
                        result["provider"],
                        result["messageID"],
                        (result["error"] or None) and result["error"][:500],
                        result["status"],
                        notification_id,
                    ),
                )
            connection.commit()
    except Exception:
        logger.exception("notification %s result could not be saved", notification_id)

    return result
