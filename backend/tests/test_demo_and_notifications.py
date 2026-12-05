# demo mode, owner notification delivery (email + sms dry run), and
# report-to-vehicle routing
import pytest

from app.database import get_connection
from app.notifications import http as notify_http
from tests.conftest import make_client


def notification_rows():
    with get_connection() as connection, connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT notification_preference, notification_contact, notification_status,
                   provider, provider_message_id, error_message, sent_at
            FROM notifications ORDER BY notification_id;
            """
        )
        return cursor.fetchall()


@pytest.fixture
def captured_posts(monkeypatch):
    # replace the real HTTP call: no network, no real email/sms
    calls = []

    def fake_post(url, **kwargs):
        calls.append({"url": url, **kwargs})
        if "resend" in url:
            return 200, {"id": "email-123"}
        if "brevo" in url:
            return 201, {"messageId": "<brevo-1>"}
        return 201, {"sid": "SM123"}

    monkeypatch.setattr(notify_http, "post", fake_post)
    return calls


# ---------------------------------------------------------------------------
# demo mode
# ---------------------------------------------------------------------------

@pytest.fixture
def demo_mode(monkeypatch):
    monkeypatch.setenv("DEMO_MODE", "true")
    monkeypatch.setenv("DEMO_OWNER_EMAIL", "demo-inbox@example.com")
    monkeypatch.setenv("DEMO_OWNER_PHONE", "4155550199")


def test_demo_mode_off_still_requires_login(client):
    assert client.get("/api/auth/session").json() == {"owner": None}
    assert client.get("/api/vehicles").status_code == 401


def test_demo_mode_opens_dashboard_with_one_owner_and_vehicle(client, demo_mode):
    owner = client.get("/api/auth/session").json()["owner"]
    assert owner is not None
    assert owner["name"] == "Demo Owner"
    assert owner["notificationPreference"] == "Email"
    assert len(owner["vehicles"]) == 1

    # repeated visits reuse the same demo owner and vehicle
    again = make_client().get("/api/auth/session").json()["owner"]
    assert again["ownerID"] == owner["ownerID"]
    with get_connection() as connection, connection.cursor() as cursor:
        cursor.execute("SELECT COUNT(*) FROM owners WHERE is_demo;")
        assert cursor.fetchone()[0] == 1
        cursor.execute("SELECT COUNT(*) FROM vehicles;")
        assert cursor.fetchone()[0] == 1

    vehicle_id = owner["vehicles"][0]["vehicleID"]
    qr = client.get(f"/api/vehicles/{vehicle_id}/qr").json()
    assert qr["status"] == "active"
    assert qr["qrURL"] == f"http://reachme.test/report/{qr['qrCode']}"
    assert client.get(f"/api/vehicles/{vehicle_id}/qr.png").status_code == 200


def test_demo_mode_real_login_still_wins(demo_mode, owner_factory):
    real = owner_factory(name="Real Person")
    session = real["client"].get("/api/auth/session").json()["owner"]
    assert session["name"] == "Real Person"


def test_demo_mode_password_login_cannot_use_demo_owner(client, demo_mode):
    client.get("/api/auth/session")
    r = make_client().post("/api/auth/login", json={"identifier": "4155550199", "password": "x"})
    assert r.status_code == 401


def test_demo_mode_reporter_stays_anonymous_and_private(client, demo_mode, captured_posts):
    owner = client.get("/api/auth/session").json()["owner"]
    vehicle_id = owner["vehicles"][0]["vehicleID"]
    token = client.get(f"/api/vehicles/{vehicle_id}/qr").json()["qrCode"]

    reporter = make_client()
    public = reporter.get(f"/api/qr/{token}").json()
    receipt = reporter.post("/api/reports", json={"qrCode": token, "category": "Lights"})
    assert receipt.status_code == 201
    for payload in (public, receipt.json()):
        text = str(payload).lower()
        assert "demo-inbox@example.com" not in text and "4155550199" not in text
        assert "ownerid" not in text and "vehicleid" not in text and "reportid" not in text

    history = client.get(f"/api/vehicles/{vehicle_id}/reports").json()
    assert [r["category"] for r in history["reports"]] == ["Lights"]


# ---------------------------------------------------------------------------
# reports stay attached to the right vehicle
# ---------------------------------------------------------------------------

def test_reports_go_to_the_scanned_vehicle_only(client, owner_factory):
    first = owner_factory(vehicle_name="Car A")
    vehicle_a = first["vehicle"]["vehicleID"]
    # a second vehicle on the same owner, and another owner's vehicle
    r = first["client"].post("/api/vehicles", json={"licensePlate": "SECOND1", "vehicleName": "Car B"})
    vehicle_b, token_b = r.json()["vehicle"]["vehicleID"], r.json()["qr"]["qrCode"]
    other = owner_factory(vehicle_name="Car C")

    client.post("/api/reports", json={"qrCode": first["qr"]["qrCode"], "category": "Break-In"})
    client.post("/api/reports", json={"qrCode": token_b, "category": "Blocked Car"})
    client.post("/api/reports", json={"qrCode": token_b, "category": "Lights"})

    def categories(owner_client, vid):
        return sorted(r["category"] for r in owner_client.get(f"/api/vehicles/{vid}/reports").json()["reports"])

    assert categories(first["client"], vehicle_a) == ["Break-In"]
    assert categories(first["client"], vehicle_b) == ["Blocked Car", "Lights"]
    assert categories(other["client"], other["vehicle"]["vehicleID"]) == []
    # the other owner cannot read these vehicles' histories
    assert other["client"].get(f"/api/vehicles/{vehicle_b}/reports").status_code == 404


# ---------------------------------------------------------------------------
# email
# ---------------------------------------------------------------------------

def test_email_sent_through_resend_api(client, owner_factory, captured_posts, monkeypatch):
    monkeypatch.setenv("EMAIL_PROVIDER", "resend")
    monkeypatch.setenv("EMAIL_API_KEY", "re_test_key")
    monkeypatch.setenv("EMAIL_FROM", "alerts@reachme.test")
    owner = owner_factory(vehicle_name="Silver Sedan")
    owner["client"].post(f"/api/owners/{owner['owner']['ownerID']}/notification-preferences",
                         json={"notificationPreference": "Email"})

    r = client.post("/api/reports", json={
        "qrCode": owner["qr"]["qrCode"], "category": "Hit-and-Run",
        "reporterContact": "witness@example.net",
    })
    assert r.status_code == 201

    assert len(captured_posts) == 1
    call = captured_posts[0]
    assert call["url"] == "https://api.resend.com/emails"
    assert call["headers"]["Authorization"] == "Bearer re_test_key"
    assert call["json_body"]["to"] == [owner["email"]]
    assert "Hit-and-Run" in call["json_body"]["subject"]
    assert "Silver Sedan" in call["json_body"]["subject"]
    # the reporter's contact details stay inside the authenticated app
    assert "witness@example.net" not in str(call["json_body"])

    [row] = notification_rows()
    assert row[0:5] == ("Email", owner["email"], "sent", "resend", "email-123")
    assert row[6] is not None

    details = owner["client"].get(f"/api/vehicles/{owner['vehicle']['vehicleID']}/reports").json()
    report_id = details["reports"][0]["reportID"]
    shown = owner["client"].get(f"/api/reports/{report_id}").json()["notification"]
    assert shown["status"] == "sent" and shown["method"] == "Email"


def test_email_through_brevo_api(client, owner_factory, captured_posts, monkeypatch):
    monkeypatch.setenv("EMAIL_PROVIDER", "brevo")
    monkeypatch.setenv("EMAIL_API_KEY", "xkeysib-test")
    monkeypatch.setenv("EMAIL_FROM", "alerts@reachme.test")
    owner = owner_factory()
    owner["client"].post(f"/api/owners/{owner['owner']['ownerID']}/notification-preferences",
                         json={"notificationPreference": "Email"})
    client.post("/api/reports", json={"qrCode": owner["qr"]["qrCode"], "category": "Other"})
    assert captured_posts[0]["url"] == "https://api.brevo.com/v3/smtp/email"
    assert captured_posts[0]["headers"]["api-key"] == "xkeysib-test"
    assert notification_rows()[0][2:5] == ("sent", "brevo", "<brevo-1>")


def test_email_without_api_key_is_dry_run(client, owner_factory, captured_posts):
    owner = owner_factory()
    owner["client"].post(f"/api/owners/{owner['owner']['ownerID']}/notification-preferences",
                         json={"notificationPreference": "Email"})
    client.post("/api/reports", json={"qrCode": owner["qr"]["qrCode"], "category": "Other"})
    assert captured_posts == []
    assert notification_rows()[0][2] == "dry_run"


def test_email_provider_failure_keeps_report_and_records_failure(client, owner_factory, monkeypatch):
    monkeypatch.setenv("EMAIL_API_KEY", "re_bad")
    monkeypatch.setenv("EMAIL_FROM", "alerts@reachme.test")

    def failing_post(url, **kwargs):
        raise notify_http.ProviderError("HTTP 403: invalid api key")

    monkeypatch.setattr(notify_http, "post", failing_post)
    owner = owner_factory()
    owner["client"].post(f"/api/owners/{owner['owner']['ownerID']}/notification-preferences",
                         json={"notificationPreference": "Email"})
    r = client.post("/api/reports", json={"qrCode": owner["qr"]["qrCode"], "category": "Other"})
    assert r.status_code == 201
    row = notification_rows()[0]
    assert row[2] == "failed" and "403" in row[5]
    assert "re_bad" not in (row[5] or "")


# ---------------------------------------------------------------------------
# sms
# ---------------------------------------------------------------------------

def enable_sms(owner):
    c, oid = owner["client"], owner["owner"]["ownerID"]
    c.post(f"/api/owners/{oid}/sms-consent", json={"smsConsent": True})
    assert c.post(f"/api/owners/{oid}/notification-preferences",
                  json={"notificationPreference": "SMS"}).status_code == 200


def test_sms_dry_run_by_default(client, owner_factory, captured_posts, monkeypatch):
    # even with credentials present, nothing is sent while SMS_DRY_RUN is on
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", "AC123")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "secret")
    monkeypatch.setenv("TWILIO_FROM_NUMBER", "+15005550006")
    owner = owner_factory(phone="4155550142")
    enable_sms(owner)
    client.post("/api/reports", json={"qrCode": owner["qr"]["qrCode"], "category": "Blocked Car"})

    assert captured_posts == []
    row = notification_rows()[0]
    assert row[0:4] == ("SMS", "4155550142", "dry_run", "twilio")
    assert row[6] is None


def test_sms_live_mode_uses_twilio_with_e164(client, owner_factory, captured_posts, monkeypatch):
    monkeypatch.setenv("SMS_DRY_RUN", "false")
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", "AC123")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "secret")
    monkeypatch.setenv("TWILIO_FROM_NUMBER", "+15005550006")
    owner = owner_factory(phone="4155550142")
    enable_sms(owner)
    client.post("/api/reports", json={"qrCode": owner["qr"]["qrCode"], "category": "Blocked Car"})

    [call] = captured_posts
    assert call["url"].endswith("/Accounts/AC123/Messages.json")
    assert call["form_body"]["To"] == "+14155550142"
    assert call["basic_auth"] == ("AC123", "secret")
    assert notification_rows()[0][2:5] == ("sent", "twilio", "SM123")


def test_sms_live_mode_without_credentials_fails_safely(client, owner_factory, captured_posts, monkeypatch):
    monkeypatch.setenv("SMS_DRY_RUN", "false")
    for name in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"):
        monkeypatch.delenv(name, raising=False)
    owner = owner_factory()
    enable_sms(owner)
    r = client.post("/api/reports", json={"qrCode": owner["qr"]["qrCode"], "category": "Other"})
    assert r.status_code == 201 and captured_posts == []
    assert notification_rows()[0][2] == "failed"


# ---------------------------------------------------------------------------
# deployment plumbing
# ---------------------------------------------------------------------------

def test_cors_preflight_allows_public_app_origin(client):
    r = client.options("/api/reports", headers={
        "Origin": "http://reachme.test", "Access-Control-Request-Method": "POST",
    })
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "http://reachme.test"
    assert r.headers["access-control-allow-credentials"] == "true"


def test_cors_rejects_unknown_origin(client):
    r = client.options("/api/reports", headers={
        "Origin": "https://evil.example", "Access-Control-Request-Method": "POST",
    })
    assert "access-control-allow-origin" not in r.headers


# ---------------------------------------------------------------------------
# demo owner alerts follow DEMO_OWNER_EMAIL (production: vehicle 2 / owner 2)
# ---------------------------------------------------------------------------

@pytest.fixture
def live_resend(monkeypatch, captured_posts):
    monkeypatch.setenv("EMAIL_PROVIDER", "resend")
    monkeypatch.setenv("EMAIL_API_KEY", "re_test_key")
    monkeypatch.setenv("EMAIL_FROM", "alerts@reachme.test")
    return captured_posts


def _seed_production_layout(owner_factory, monkeypatch, first_demo_email):
    # owner 1 / vehicle 1 is a registered account; the demo owner is created
    # afterwards, so it is owner 2 with vehicle 2, as in production
    owner_factory(vehicle_name="Someone Else's Car")
    monkeypatch.setenv("DEMO_MODE", "true")
    monkeypatch.setenv("DEMO_OWNER_EMAIL", first_demo_email)
    demo = make_client()
    owner = demo.get("/api/auth/session").json()["owner"]
    assert owner["ownerID"] == 2
    assert owner["vehicles"][0]["vehicleID"] == 2
    return demo, owner


def _trace_vehicle_2():
    # report -> qr code -> vehicle -> owner -> preference -> recipient
    with get_connection() as connection, connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT r.vehicle_id, qr.vehicle_id, v.owner_id, s.notification_preference,
                   n.notification_contact
            FROM reports r
            JOIN qr_codes qr ON qr.vehicle_id = r.vehicle_id AND qr.qr_status = 'active'
            JOIN vehicles v ON v.vehicle_id = r.vehicle_id
            JOIN notification_settings s ON s.owner_id = v.owner_id
            JOIN notifications n ON n.report_id = r.report_id
            WHERE r.vehicle_id = 2;
            """
        )
        return cursor.fetchall()


def test_vehicle_2_alert_goes_to_current_demo_owner_email(
    owner_factory, live_resend, monkeypatch
):
    demo, owner = _seed_production_layout(owner_factory, monkeypatch, "old-inbox@example.com")
    # the inbox is changed in Render after the demo owner already exists
    monkeypatch.setenv("DEMO_OWNER_EMAIL", "Owner-Inbox@Example.com ")

    # a report arrives before anyone reopens the owner pages
    token = demo.get("/api/vehicles/2/qr").json()["qrCode"]
    r = make_client().post("/api/reports", json={"qrCode": token, "category": "Lights"})
    assert r.status_code == 201

    assert [call["json_body"]["to"] for call in live_resend] == [["owner-inbox@example.com"]]
    assert _trace_vehicle_2() == [(2, 2, 2, "Email", "owner-inbox@example.com")]
    # the stored copy was refreshed too, so the settings page shows the real recipient
    assert demo.get("/api/auth/session").json()["owner"]["emailAddress"] == "owner-inbox@example.com"


def test_vehicle_2_saved_preference_then_report_uses_demo_owner_email(
    owner_factory, live_resend, monkeypatch
):
    demo, owner = _seed_production_layout(owner_factory, monkeypatch, "owner-inbox@example.com")
    # a demo visitor edits the demo account's email in settings
    assert demo.patch("/api/owners/me", json={"emailAddress": "visitor@example.org"}).status_code == 200
    r = demo.post("/api/owners/2/notification-preferences", json={"notificationPreference": "Email"})
    assert r.status_code == 200

    token = demo.get("/api/vehicles/2/qr").json()["qrCode"]
    assert make_client().post("/api/reports", json={"qrCode": token, "category": "Lights"}).status_code == 201

    # alerts never follow an anonymous visitor's edit
    assert [call["json_body"]["to"] for call in live_resend] == [["owner-inbox@example.com"]]
    assert _trace_vehicle_2() == [(2, 2, 2, "Email", "owner-inbox@example.com")]


def test_demo_email_never_taken_from_a_registered_owner(owner_factory, monkeypatch, live_resend):
    real = owner_factory(email="shared@example.com")
    monkeypatch.setenv("DEMO_MODE", "true")
    monkeypatch.setenv("DEMO_OWNER_EMAIL", "first@example.com")
    demo = make_client()
    demo.get("/api/auth/session")
    monkeypatch.setenv("DEMO_OWNER_EMAIL", "shared@example.com")

    owner = demo.get("/api/auth/session").json()["owner"]
    assert owner["emailAddress"] == "first@example.com"
    session = real["client"].get("/api/auth/session").json()["owner"]
    assert session["emailAddress"] == "shared@example.com"


# ---------------------------------------------------------------------------
# twilio trial accounts and safe sms diagnostics
# ---------------------------------------------------------------------------

@pytest.fixture
def live_twilio(monkeypatch):
    monkeypatch.setenv("SMS_DRY_RUN", "false")
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", "AC123")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "secret-token")
    monkeypatch.setenv("TWILIO_FROM_NUMBER", "+17372324091")


def _sms_log_lines(caplog):
    return [r.getMessage() for r in caplog.records if r.name == "reachme.notifications.sms"]


def test_sms_trial_template_replaces_custom_body(
    client, owner_factory, captured_posts, monkeypatch, live_twilio, caplog
):
    monkeypatch.setenv("TWILIO_TRIAL_TEMPLATE", "sms_account_alerts")
    owner = owner_factory(phone="6505556972")
    enable_sms(owner)
    caplog.set_level("INFO", logger="reachme.notifications.sms")
    client.post("/api/reports", json={"qrCode": owner["qr"]["qrCode"], "category": "Lights"})

    [call] = captured_posts
    assert call["form_body"] == {
        "To": "+16505556972", "From": "+17372324091", "Body": "sms_account_alerts",
    }
    assert notification_rows()[0][2:5] == ("sent", "twilio", "SM123")
    [line] = _sms_log_lines(caplog)
    assert "provider=twilio" in line and "dry_run=False" in line
    assert "to=+1 ***6972" in line and "outcome=sent" in line and "http_status=201" in line
    assert "6505556972" not in line and "secret-token" not in line and "AC123" not in line


def test_sms_without_template_keeps_reachme_text(
    client, owner_factory, captured_posts, monkeypatch, live_twilio
):
    monkeypatch.delenv("TWILIO_TRIAL_TEMPLATE", raising=False)
    owner = owner_factory(phone="6505556972")
    enable_sms(owner)
    client.post("/api/reports", json={"qrCode": owner["qr"]["qrCode"], "category": "Lights"})
    assert captured_posts[0]["form_body"]["Body"].startswith("ReachMe: new Lights report")


@pytest.mark.parametrize("http_status,code,message", [
    (422, 572002, "No Twilio trial phone number is assigned for messaging to this destination number."),
    (400, 572006, "Invalid template name. Trial accounts can only use predefined SMS templates."),
    (400, 21211, "The 'To' number +16505556972 is not a valid phone number."),
])
def test_sms_twilio_failure_logs_only_safe_fields(
    client, owner_factory, monkeypatch, live_twilio, caplog, http_status, code, message
):
    def rejecting_post(url, **kwargs):
        raise notify_http.ProviderError(
            f'HTTP {http_status}: {{"code":{code},"message":"{message}"}}',
            http_status=http_status, provider_code=code,
        )

    monkeypatch.setattr(notify_http, "post", rejecting_post)
    owner = owner_factory(phone="6505556972")
    enable_sms(owner)
    caplog.set_level("INFO", logger="reachme.notifications.sms")
    r = client.post("/api/reports", json={"qrCode": owner["qr"]["qrCode"], "category": "Other"})
    assert r.status_code == 201

    [line] = _sms_log_lines(caplog)
    assert f"http_status={http_status}" in line and f"provider_code={code}" in line
    assert "to=+1 ***6972" in line and "outcome=failed" in line
    assert "6505556972" not in line and message not in line and "secret-token" not in line
    row = notification_rows()[0]
    assert row[2] == "failed" and str(code) in row[5]
    assert "6505556972" not in row[5]


def test_http_error_keeps_status_and_provider_code(monkeypatch):
    import io
    import urllib.error

    def fake_urlopen(request, timeout):
        raise urllib.error.HTTPError(
            request.full_url, 400, "Bad Request", {},
            io.BytesIO(b'{"code":572006,"message":"Invalid template name."}'),
        )

    monkeypatch.setattr(notify_http.urllib.request, "urlopen", fake_urlopen)
    with pytest.raises(notify_http.ProviderError) as raised:
        notify_http.post("https://api.twilio.com/x", form_body={"To": "+1"})
    assert raised.value.http_status == 400 and raised.value.provider_code == 572006
