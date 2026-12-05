# notification settings, read from environment variables on every call so a
# changed setting takes effect without code changes. never hard-code secrets.
import os


def _flag(name: str, default: bool):
    value = os.getenv(name)
    if value is None or value.strip() == "":
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


def _text(name: str, default: str = ""):
    return (os.getenv(name) or default).strip()


# --- email ------------------------------------------------------------------
# EMAIL_PROVIDER: resend | brevo
# EMAIL_API_KEY:  the provider's API key
# EMAIL_FROM:     verified sender address (Resend without a domain: onboarding@resend.dev)
# EMAIL_DRY_RUN:  true = build and log the email but do not send it
def email_settings():
    api_key = _text("EMAIL_API_KEY")
    return {
        "provider": _text("EMAIL_PROVIDER", "resend").lower(),
        "api_key": api_key,
        "from_address": _text("EMAIL_FROM"),
        "from_name": _text("EMAIL_FROM_NAME", "ReachMe"),
        # without a key there is nothing to send with, so fall back to a dry run
        "dry_run": _flag("EMAIL_DRY_RUN", False) or not api_key,
    }


# --- sms --------------------------------------------------------------------
# SMS_PROVIDER: twilio
# TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER
# SMS_DRY_RUN: true by default; real texts are sent only when explicitly false
# TWILIO_TRIAL_TEMPLATE: set on a Twilio TRIAL account only. Trials reject custom
#   message text (error 572006) and accept just a Twilio template name as the
#   body, e.g. sms_account_alerts. Leave empty on an upgraded account.
def sms_settings():
    return {
        "provider": _text("SMS_PROVIDER", "twilio").lower(),
        "account_sid": _text("TWILIO_ACCOUNT_SID"),
        "auth_token": _text("TWILIO_AUTH_TOKEN"),
        "from_number": _text("TWILIO_FROM_NUMBER"),
        "default_country_code": _text("SMS_DEFAULT_COUNTRY_CODE", "1"),
        "dry_run": _flag("SMS_DRY_RUN", True),
        "trial_template": _text("TWILIO_TRIAL_TEMPLATE"),
    }


def http_timeout_seconds():
    try:
        return float(_text("NOTIFICATION_HTTP_TIMEOUT", "10"))
    except ValueError:
        return 10.0
