# owner notifications: email and sms delivery
#   config.py      environment variables (all keys and secrets live there)
#   http.py        tiny stdlib HTTP helper shared by the providers
#   email.py       email API providers (Resend, Brevo) + dry run
#   sms.py         sms providers (Twilio) + dry run
#   dispatcher.py  loads a queued notification, sends it, records the result
from app.notifications.dispatcher import deliver_notification

__all__ = ["deliver_notification"]
