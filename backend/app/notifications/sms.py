# sms delivery. dry run is the default: real texts need a paid (or trial)
# Twilio account plus a sending number, and SMS_DRY_RUN=false
import logging
import re

from app.notifications import http
from app.notifications.config import sms_settings
from app.notifications.http import ProviderError

logger = logging.getLogger("reachme.notifications.sms")


def to_e164(phone: str, default_country_code: str = "1"):
    # stored numbers are digits (optionally with a leading +); providers need E.164
    if phone.startswith("+"):
        return "+" + re.sub(r"\D", "", phone)
    digits = re.sub(r"\D", "", phone)
    if len(digits) == 10:
        return f"+{default_country_code}{digits}"
    return f"+{digits}"


def _send_twilio(settings, to_number, text):
    sid = settings["account_sid"]
    status, body = http.post(
        f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
        form_body={"To": to_number, "From": settings["from_number"], "Body": text},
        basic_auth=(sid, settings["auth_token"]),
    )
    return body.get("sid")


PROVIDERS = {"twilio": _send_twilio}


# returns {"status": "sent" | "dry_run" | "failed", "provider", "messageID", "error"}
def send_sms(phone: str, text: str):
    settings = sms_settings()
    provider = settings["provider"]
    to_number = to_e164(phone, settings["default_country_code"])

    if settings["dry_run"]:
        # log only the last digits; the full number is private
        logger.info("[sms dry run] provider=%s to=***%s chars=%d", provider, to_number[-4:], len(text))
        return {"status": "dry_run", "provider": provider, "messageID": None, "error": None}

    sender = PROVIDERS.get(provider)
    if sender is None:
        return {"status": "failed", "provider": provider, "messageID": None,
                "error": f"Unknown SMS_PROVIDER '{provider}'"}
    if not (settings["account_sid"] and settings["auth_token"] and settings["from_number"]):
        return {"status": "failed", "provider": provider, "messageID": None,
                "error": "SMS provider credentials are not configured"}

    try:
        message_id = sender(settings, to_number, text)
    except ProviderError as error:
        logger.warning("[sms] %s send failed: %s", provider, error)
        return {"status": "failed", "provider": provider, "messageID": None, "error": str(error)}

    return {"status": "sent", "provider": provider, "messageID": message_id, "error": None}
