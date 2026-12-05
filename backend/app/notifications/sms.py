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


def mask_number(e164: str):
    # country code and last four digits only, e.g. "+1 ***6972"; never the full number
    digits = re.sub(r"\D", "", e164 or "")
    if len(digits) < 5:
        return "(invalid)"
    country = digits[:-10] if len(digits) > 10 else "?"
    return f"+{country} ***{digits[-4:]}"


def _redact_numbers(text: str):
    # provider messages can quote the phone number; keep only its last four digits
    return re.sub(r"\+?\d[\d\s().-]{5,}\d", lambda m: "***" + re.sub(r"\D", "", m.group())[-4:], text)


def _send_twilio(settings, to_number, text):
    sid = settings["account_sid"]
    status, body = http.post(
        f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
        form_body={"To": to_number, "From": settings["from_number"], "Body": text},
        basic_auth=(sid, settings["auth_token"]),
    )
    return status, body.get("sid")


PROVIDERS = {"twilio": _send_twilio}


def _log(level, provider, dry_run, to_number, outcome, http_status=None, provider_code=None):
    # the only SMS diagnostics ever logged: no keys, tokens, bodies or full numbers
    logger.log(
        level,
        "[sms] provider=%s dry_run=%s to=%s outcome=%s http_status=%s provider_code=%s",
        provider, dry_run, mask_number(to_number), outcome, http_status, provider_code,
    )


# returns {"status": "sent" | "dry_run" | "failed", "provider", "messageID", "error"}
def send_sms(phone: str, text: str):
    settings = sms_settings()
    provider = settings["provider"]
    dry_run = settings["dry_run"]
    to_number = to_e164(phone, settings["default_country_code"])

    if dry_run:
        _log(logging.INFO, provider, dry_run, to_number, "dry_run")
        return {"status": "dry_run", "provider": provider, "messageID": None, "error": None}

    sender = PROVIDERS.get(provider)
    if sender is None:
        _log(logging.WARNING, provider, dry_run, to_number, "unknown_provider")
        return {"status": "failed", "provider": provider, "messageID": None,
                "error": f"Unknown SMS_PROVIDER '{provider}'"}
    if not (settings["account_sid"] and settings["auth_token"] and settings["from_number"]):
        _log(logging.WARNING, provider, dry_run, to_number, "missing_credentials")
        return {"status": "failed", "provider": provider, "messageID": None,
                "error": "SMS provider credentials are not configured"}

    # a Twilio trial account only accepts one of its template names as the body
    body = settings["trial_template"] or text

    try:
        http_status, message_id = sender(settings, to_number, body)
    except ProviderError as error:
        _log(logging.WARNING, provider, dry_run, to_number, "failed",
             error.http_status, error.provider_code)
        return {"status": "failed", "provider": provider, "messageID": None,
                "error": _redact_numbers(str(error))}

    _log(logging.INFO, provider, dry_run, to_number, "sent", http_status)
    return {"status": "sent", "provider": provider, "messageID": message_id, "error": None}
