# email delivery through an HTTPS email API (no SMTP)
import logging

from app.notifications import http
from app.notifications.config import email_settings
from app.notifications.http import ProviderError

logger = logging.getLogger("reachme.notifications.email")


def _send_resend(settings, to_address, subject, text):
    status, body = http.post(
        "https://api.resend.com/emails",
        json_body={
            "from": f"{settings['from_name']} <{settings['from_address']}>",
            "to": [to_address],
            "subject": subject,
            "text": text,
        },
        headers={"Authorization": f"Bearer {settings['api_key']}"},
    )
    return body.get("id")


def _send_brevo(settings, to_address, subject, text):
    status, body = http.post(
        "https://api.brevo.com/v3/smtp/email",
        json_body={
            "sender": {"name": settings["from_name"], "email": settings["from_address"]},
            "to": [{"email": to_address}],
            "subject": subject,
            "textContent": text,
        },
        headers={"api-key": settings["api_key"]},
    )
    return body.get("messageId")


PROVIDERS = {"resend": _send_resend, "brevo": _send_brevo}


# returns {"status": "sent" | "dry_run" | "failed", "provider", "messageID", "error"}
def send_email(to_address: str, subject: str, text: str):
    settings = email_settings()
    provider = settings["provider"]

    if settings["dry_run"]:
        logger.info("[email dry run] provider=%s subject=%r", provider, subject)
        return {"status": "dry_run", "provider": provider, "messageID": None, "error": None}

    sender = PROVIDERS.get(provider)
    if sender is None:
        return {"status": "failed", "provider": provider, "messageID": None,
                "error": f"Unknown EMAIL_PROVIDER '{provider}'"}
    if not settings["from_address"]:
        return {"status": "failed", "provider": provider, "messageID": None,
                "error": "EMAIL_FROM is not set"}

    try:
        message_id = sender(settings, to_address, subject, text)
    except ProviderError as error:
        logger.warning("[email] %s send failed: %s", provider, error)
        return {"status": "failed", "provider": provider, "messageID": None, "error": str(error)}

    return {"status": "sent", "provider": provider, "messageID": message_id, "error": None}
