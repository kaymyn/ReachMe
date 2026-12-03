# owner flows: registration, login, authorization, preferences, qr management
from fastapi.testclient import TestClient

from app.database import get_connection
from app.main import app
from tests.conftest import make_client


def submit(client, qr, category="Other", **extra):
    r = client.post("/api/reports", json={"qrCode": qr, "category": category, **extra})
    assert r.status_code == 201, r.text
    # reporters only get an opaque reference; find the internal id server-side
    with get_connection() as connection, connection.cursor() as cursor:
        cursor.execute("SELECT report_id FROM reports WHERE submission_id = %s;",
                       (r.json()["reference"],))
        return cursor.fetchone()[0]


# --- registration and login -------------------------------------------------

def test_register_sets_session_and_hashes_password(owner_factory):
    owner = owner_factory(phone="(415) 555-0142", password="s3cret-pass")
    session = owner["client"].get("/api/auth/session")
    assert session.status_code == 200
    assert session.json()["owner"]["phoneNumber"] == "4155550142"
    with get_connection() as connection, connection.cursor() as cursor:
        cursor.execute("SELECT password_hash FROM owners;")
        stored = cursor.fetchone()[0]
    assert stored.startswith("scrypt$") and "s3cret-pass" not in stored


def test_register_validation_and_duplicates(client, owner_factory):
    base = {"name": "A", "phoneNumber": "4155550199", "password": "longenough"}
    assert client.post("/api/owners/register", json={**base, "password": "short"}).status_code == 400
    assert client.post("/api/owners/register", json={**base, "phoneNumber": "12"}).status_code == 400
    assert client.post("/api/owners/register",
                       json={**base, "emailAddress": "not-an-email"}).status_code == 400
    assert client.post("/api/owners/register", json=base).status_code == 201
    dup = make_client().post("/api/owners/register", json={**base, "phoneNumber": "(415) 555-0199"})
    assert dup.status_code == 409


def test_login_with_phone_or_email(owner_factory):
    owner = owner_factory(phone="4155550111", email="Alex@Example.com", password="pass-word-1")
    for identifier in ("(415) 555-0111", "alex@example.com", "ALEX@example.com"):
        c = make_client()
        r = c.post("/api/auth/login", json={"identifier": identifier, "password": "pass-word-1"})
        assert r.status_code == 200, identifier
        assert c.get("/api/auth/session").json()["owner"]["ownerID"] == owner["owner"]["ownerID"]


def test_login_wrong_password_and_lockout(owner_factory):
    owner_factory(phone="4155550112", password="pass-word-1")
    c = make_client()
    for _ in range(5):
        r = c.post("/api/auth/login", json={"identifier": "4155550112", "password": "wrong"})
        assert r.status_code == 401
    r = c.post("/api/auth/login", json={"identifier": "4155550112", "password": "pass-word-1"})
    assert r.status_code == 401 and "Too many" in r.json()["detail"]


def test_login_unknown_account(client):
    r = client.post("/api/auth/login", json={"identifier": "nobody@example.com", "password": "x"})
    assert r.status_code == 401


def test_logout_revokes_session(owner_factory):
    owner = owner_factory()
    c = owner["client"]
    assert c.get("/api/auth/session").status_code == 200
    stolen_cookie = c.cookies.get("reachme_session")
    assert c.post("/api/auth/logout").status_code == 200
    replay = TestClient(app, cookies={"reachme_session": stolen_cookie})
    assert replay.get("/api/auth/session").json() == {"owner": None}
    assert replay.get("/api/vehicles").status_code == 401


def test_cross_origin_post_rejected(owner_factory):
    owner = owner_factory()
    r = owner["client"].post(
        f"/api/vehicles/{owner['vehicle']['vehicleID']}/qr/replace",
        headers={"Origin": "https://evil.example"},
    )
    assert r.status_code == 403


# --- authorization and cross-vehicle access ---------------------------------

def test_unauthenticated_owner_routes_are_401(client, owner_factory):
    owner = owner_factory()
    vid = owner["vehicle"]["vehicleID"]
    report_id = submit(client, owner["qr"]["qrCode"])
    anon = TestClient(app)
    for method, path in (
        ("get", f"/api/vehicles/{vid}/reports"), ("get", f"/api/reports/{report_id}"),
        ("get", f"/api/vehicles/{vid}/qr"), ("get", f"/api/vehicles/{vid}/qr.png"),
        ("get", "/api/vehicles"),
    ):
        assert getattr(anon, method)(path).status_code == 401, path
    assert anon.get("/api/auth/session").json() == {"owner": None}


def test_owner_cannot_access_another_owners_vehicle(client, owner_factory):
    alice = owner_factory()
    bob = owner_factory()
    bob_vid = bob["vehicle"]["vehicleID"]
    bob_report = submit(client, bob["qr"]["qrCode"], reporterContact="w@example.net")
    a = alice["client"]

    assert a.get(f"/api/vehicles/{bob_vid}/reports").status_code == 404
    assert a.get(f"/api/reports/{bob_report}").status_code == 404
    assert a.post(f"/api/reports/{bob_report}/viewed").status_code == 404
    assert a.get(f"/api/vehicles/{bob_vid}/qr").status_code == 404
    assert a.get(f"/api/vehicles/{bob_vid}/qr.png").status_code == 404
    assert a.post(f"/api/vehicles/{bob_vid}/qr/replace").status_code == 404
    assert a.post(f"/api/vehicles/{bob_vid}/qr/deactivate").status_code == 404
    assert a.patch(f"/api/vehicles/{bob_vid}", json={"vehicleName": "Mine"}).status_code == 404
    # bob's qr still works
    assert client.get(f"/api/qr/{bob['qr']['qrCode']}").status_code == 200


def test_owner_id_in_url_must_match_session(owner_factory):
    alice = owner_factory()
    bob = owner_factory()
    bob_id = bob["owner"]["ownerID"]
    a = alice["client"]
    assert a.post(f"/api/owners/{bob_id}/notification-preferences",
                  json={"notificationPreference": "Email"}).status_code == 403
    assert a.post(f"/api/owners/{bob_id}/sms-consent", json={"smsConsent": True}).status_code == 403


def test_report_history_is_vehicle_scoped_and_filterable(client, owner_factory):
    owner = owner_factory()
    c = owner["client"]
    second = c.post("/api/vehicles", json={"licensePlate": "SECOND1"}).json()
    submit(client, owner["qr"]["qrCode"], "Break-In")
    submit(client, owner["qr"]["qrCode"], "Other")
    submit(client, second["qr"]["qrCode"], "Lights")

    first_hist = c.get(f"/api/vehicles/{owner['vehicle']['vehicleID']}/reports").json()
    assert sorted(r["category"] for r in first_hist["reports"]) == ["Break-In", "Other"]
    second_hist = c.get(f"/api/vehicles/{second['vehicle']['vehicleID']}/reports").json()
    assert [r["category"] for r in second_hist["reports"]] == ["Lights"]

    filtered = c.get(f"/api/vehicles/{owner['vehicle']['vehicleID']}/reports",
                     params={"category": "Other"}).json()
    assert [r["category"] for r in filtered["reports"]] == ["Other"]
    month = first_hist["availableMonths"][0]
    by_month = c.get(f"/api/vehicles/{owner['vehicle']['vehicleID']}/reports",
                     params={"month": month}).json()
    assert len(by_month["reports"]) == 2
    assert c.get(f"/api/vehicles/{owner['vehicle']['vehicleID']}/reports",
                 params={"category": "Bogus"}).status_code == 400


def test_mark_report_viewed_updates_badge_counts(client, owner_factory):
    owner = owner_factory()
    c = owner["client"]
    rid = submit(client, owner["qr"]["qrCode"])
    assert c.get("/api/auth/session").json()["owner"]["vehicles"][0]["newReportCount"] == 1
    viewed = c.post(f"/api/reports/{rid}/viewed").json()
    assert viewed["status"] == "viewed" and viewed["viewedAt"]
    assert c.get("/api/auth/session").json()["owner"]["vehicles"][0]["newReportCount"] == 0


# --- notification preferences and sms consent -------------------------------

def test_sms_requires_consent_before_activation(owner_factory):
    owner = owner_factory()
    c, oid = owner["client"], owner["owner"]["ownerID"]

    r = c.post(f"/api/owners/{oid}/notification-preferences", json={"notificationPreference": "SMS"})
    assert r.status_code == 400

    assert c.post(f"/api/owners/{oid}/notification-preferences",
                  json={"notificationPreference": "Email"}).status_code == 200
    assert c.post(f"/api/owners/{oid}/sms-consent", json={"smsConsent": True}).status_code == 200
    # consent alone does not switch the method
    assert c.get("/api/auth/session").json()["owner"]["notificationPreference"] == "Email"
    assert c.post(f"/api/owners/{oid}/notification-preferences",
                  json={"notificationPreference": "SMS"}).status_code == 200
    profile = c.get("/api/auth/session").json()["owner"]
    assert profile["smsEnabled"] is True


def test_withdrawing_consent_falls_back_to_email_and_stops_sms(client, owner_factory):
    owner = owner_factory()
    c, oid = owner["client"], owner["owner"]["ownerID"]
    c.post(f"/api/owners/{oid}/sms-consent", json={"smsConsent": True})
    c.post(f"/api/owners/{oid}/notification-preferences", json={"notificationPreference": "SMS"})
    r = c.post(f"/api/owners/{oid}/sms-consent", json={"smsConsent": False})
    assert r.json()["notificationPreference"] == "Email"
    assert c.get("/api/auth/session").json()["owner"]["smsEnabled"] is False


def test_notification_records_respect_consent(client, owner_factory):
    owner = owner_factory(email=None)
    c, oid = owner["client"], owner["owner"]["ownerID"]
    # no preference yet: no notification queued
    submit(client, owner["qr"]["qrCode"])
    c.post(f"/api/owners/{oid}/sms-consent", json={"smsConsent": True})
    c.post(f"/api/owners/{oid}/notification-preferences", json={"notificationPreference": "SMS"})
    rid = submit(client, owner["qr"]["qrCode"])
    details = c.get(f"/api/reports/{rid}").json()
    # sms dry run (the test default): recorded, never claimed as delivered
    assert details["notification"]["status"] == "dry_run"
    assert details["notification"]["method"] == "SMS"
    # email preference impossible without an email
    assert c.post(f"/api/owners/{oid}/notification-preferences",
                  json={"notificationPreference": "Email"}).status_code == 400


def test_changing_phone_requires_new_sms_consent(owner_factory):
    owner = owner_factory()
    c, oid = owner["client"], owner["owner"]["ownerID"]
    c.post(f"/api/owners/{oid}/sms-consent", json={"smsConsent": True})
    r = c.patch("/api/owners/me", json={"phoneNumber": "(650) 555-0100"})
    assert r.status_code == 200
    assert r.json()["owner"]["smsConsent"] is False


# --- qr management ----------------------------------------------------------

def test_qr_replacement_invalidates_old_token(client, owner_factory):
    owner = owner_factory()
    c, vid = owner["client"], owner["vehicle"]["vehicleID"]
    old = owner["qr"]["qrCode"]
    new = c.post(f"/api/vehicles/{vid}/qr/replace").json()
    assert new["qrCode"] != old
    assert client.get(f"/api/qr/{old}").status_code == 410
    assert client.get(f"/api/qr/{new['qrCode']}").status_code == 200
    current = c.get(f"/api/vehicles/{vid}/qr").json()
    assert current["qrCode"] == new["qrCode"] and current["status"] == "active"
    png = c.get(f"/api/vehicles/{vid}/qr.png")
    assert png.status_code == 200 and png.content[:8] == b"\x89PNG\r\n\x1a\n"
    with get_connection() as connection, connection.cursor() as cursor:
        cursor.execute("SELECT COUNT(*) FROM qr_codes WHERE vehicle_id = %s AND qr_status = 'active';",
                       (vid,))
        assert cursor.fetchone()[0] == 1


def test_qr_download_header(owner_factory):
    owner = owner_factory()
    r = owner["client"].get(f"/api/vehicles/{owner['vehicle']['vehicleID']}/qr.png?download=1")
    assert "attachment" in r.headers["content-disposition"]


def test_vehicle_plate_optional_and_unique(owner_factory):
    owner = owner_factory(plate="UNIQ1")
    c = owner["client"]
    assert c.post("/api/vehicles", json={"vehicleName": "No Plate"}).status_code == 201
    other = owner_factory(plate=None, vehicle_name="Mystery")
    assert other["vehicle"]["licensePlate"] is None
    assert other["vehicle"]["displayName"] == "Mystery"
    assert other["client"].post("/api/vehicles", json={"licensePlate": "uniq1"}).status_code == 409


# --- account settings -------------------------------------------------------

def test_change_password_signs_out_other_sessions(owner_factory):
    owner = owner_factory(phone="4155550133", password="first-pass-1")
    other = make_client()
    other.post("/api/auth/login", json={"identifier": "4155550133", "password": "first-pass-1"})
    c = owner["client"]
    assert c.post("/api/owners/me/password",
                  json={"currentPassword": "wrong", "newPassword": "second-pass-2"}).status_code == 401
    assert c.post("/api/owners/me/password",
                  json={"currentPassword": "first-pass-1", "newPassword": "second-pass-2"}).status_code == 200
    assert c.get("/api/auth/session").json()["owner"] is not None
    assert other.get("/api/auth/session").json() == {"owner": None}


def test_deactivate_account(client, owner_factory):
    owner = owner_factory(phone="4155550144", password="pass-word-1")
    c = owner["client"]
    assert c.post("/api/owners/me/deactivate", json={"password": "nope"}).status_code == 401
    assert c.post("/api/owners/me/deactivate", json={"password": "pass-word-1"}).status_code == 200
    assert client.get(f"/api/qr/{owner['qr']['qrCode']}").status_code == 410
    r = make_client().post("/api/auth/login",
                           json={"identifier": "4155550144", "password": "pass-word-1"})
    assert r.status_code == 401


# --- vehicle appearance -----------------------------------------------------

def test_vehicle_body_type_and_color(owner_factory):
    owner = owner_factory()
    c = owner["client"]
    r = c.post("/api/vehicles", json={"vehicleName": "Weekend", "bodyType": "SUV", "color": "Red"})
    assert r.status_code == 201
    vehicle = r.json()["vehicle"]
    assert (vehicle["bodyType"], vehicle["color"]) == ("SUV", "Red")

    r = c.patch(f"/api/vehicles/{vehicle['vehicleID']}",
                json={"vehicleName": "Weekend", "bodyType": "Van", "color": "Blue"})
    assert (r.json()["vehicle"]["bodyType"], r.json()["vehicle"]["color"]) == ("Van", "Blue")

    # not chosen = null (the app shows the default silver car photo)
    assert owner["vehicle"]["bodyType"] is None and owner["vehicle"]["color"] is None

    for bad in ({"bodyType": "Tank"}, {"color": "Plaid"}):
        assert c.post("/api/vehicles", json=bad).status_code == 422
