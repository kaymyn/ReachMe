# public reporter flow: qr lookup, submission, privacy
from app.database import get_connection

PRIVATE_FIELDS = ("phone", "email", "owner", "password", "contact")


def assert_no_private_data(payload: dict, owner: dict):
    text = str(payload).lower()
    for key in payload:
        assert not any(word in key.lower() for word in PRIVATE_FIELDS), key
    assert owner["phoneNumber"] not in text
    if owner["emailAddress"]:
        assert owner["emailAddress"].lower() not in text
    assert "vehicleid" not in text


def only_report_id(owner):
    # the reporter never receives the internal id; the owner looks it up
    history = owner["client"].get(f"/api/vehicles/{owner['vehicle']['vehicleID']}/reports").json()
    assert len(history["reports"]) == 1
    return history["reports"][0]["reportID"]


def test_valid_qr_resolves_to_correct_vehicle(client, owner_factory):
    first = owner_factory(plate="AAA111", vehicle_name="Silver Sedan")
    second = owner_factory(plate="BBB222", vehicle_name="Blue Truck")

    r = client.get(f"/api/qr/{first['qr']['qrCode']}")
    assert r.status_code == 200
    assert r.json()["licensePlate"] == "AAA111"
    assert r.json()["vehicleName"] == "Silver Sedan"

    r = client.get(f"/api/qr/{second['qr']['qrCode']}")
    assert r.json()["licensePlate"] == "BBB222"


def test_public_qr_response_has_no_private_owner_data(client, owner_factory):
    owner = owner_factory()
    r = client.get(f"/api/qr/{owner['qr']['qrCode']}")
    assert set(r.json()) == {"qrCode", "status", "vehicleName", "licensePlate", "bodyType", "color"}
    assert_no_private_data(r.json(), owner["owner"])


def test_qr_url_is_public_app_url_with_random_token(owner_factory):
    owner = owner_factory()
    qr = owner["qr"]
    assert qr["qrURL"] == f"http://reachme.test/report/{qr['qrCode']}"
    assert len(qr["qrCode"]) >= 20
    for secret in (owner["phone"], owner["email"]):
        assert secret not in qr["qrURL"]
    # the path is exactly /report/<token>: no owner or vehicle ids
    assert qr["qrURL"].split("/")[-2:] == ["report", qr["qrCode"]]


def test_unknown_qr_is_404(client):
    r = client.get("/api/qr/not-a-real-token")
    assert r.status_code == 404
    assert r.json()["code"] == "qr_not_found"


def test_replaced_and_inactive_qr_are_410(client, owner_factory):
    owner = owner_factory()
    old = owner["qr"]["qrCode"]
    owner["client"].post(f"/api/vehicles/{owner['vehicle']['vehicleID']}/qr/replace")
    r = client.get(f"/api/qr/{old}")
    assert r.status_code == 410 and r.json()["code"] == "qr_replaced"

    other = owner_factory()
    other["client"].post(f"/api/vehicles/{other['vehicle']['vehicleID']}/qr/deactivate")
    r = client.get(f"/api/qr/{other['qr']['qrCode']}")
    assert r.status_code == 410 and r.json()["code"] == "qr_inactive"


def test_anonymous_report_without_contact(client, owner_factory):
    owner = owner_factory()
    r = client.post("/api/reports", json={
        "qrCode": owner["qr"]["qrCode"], "category": "Blocked Car",
    })
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["status"] == "received" and body["category"] == "Blocked Car"
    assert_no_private_data(body, owner["owner"])

    history = owner["client"].get(f"/api/vehicles/{owner['vehicle']['vehicleID']}/reports").json()
    assert len(history["reports"]) == 1
    assert history["reports"][0]["status"] == "new"


def test_report_with_optional_contact_and_details(client, owner_factory):
    owner = owner_factory()
    r = client.post("/api/reports", json={
        "qrCode": owner["qr"]["qrCode"], "category": "Lights",
        "details": "  Headlights left on  ", "reporterContact": "witness@example.net",
    })
    assert r.status_code == 201
    details = owner["client"].get(f"/api/reports/{only_report_id(owner)}").json()
    assert details["details"] == "Headlights left on"
    assert details["reporterContact"] == "witness@example.net"
    assert details["category"] == "Lights"


def test_category_validation(client, owner_factory):
    owner = owner_factory()
    for bad in ("Parking", "Damage", "hit-and-run", ""):
        r = client.post("/api/reports", json={"qrCode": owner["qr"]["qrCode"], "category": bad})
        assert r.status_code == 422, bad
    for good in ("Hit-and-Run", "Blocked Car", "Break-In", "Other", "Lights"):
        r = client.post("/api/reports", json={"qrCode": owner["qr"]["qrCode"], "category": good})
        assert r.status_code == 201, good


def test_self_reported_damage_requires_name_and_contact(client, owner_factory):
    owner = owner_factory()
    base = {"qrCode": owner["qr"]["qrCode"], "category": "Self-Reported Damage"}
    assert client.post("/api/reports", json=base).status_code == 422
    assert client.post("/api/reports", json={**base, "reporterName": "Sam"}).status_code == 422
    r = client.post("/api/reports", json={
        **base, "reporterName": "Sam Driver", "reporterContact": "555-0100",
        "insuranceCompany": "Acme Mutual", "policyNumber": "PN-1",
    })
    assert r.status_code == 201
    details = owner["client"].get(f"/api/reports/{only_report_id(owner)}").json()
    assert details["insuranceCompany"] == "Acme Mutual" and details["policyNumber"] == "PN-1"


def test_insurance_fields_ignored_for_other_categories(client, owner_factory):
    owner = owner_factory()
    r = client.post("/api/reports", json={
        "qrCode": owner["qr"]["qrCode"], "category": "Other", "policyNumber": "X",
    })
    details = owner["client"].get(f"/api/reports/{only_report_id(owner)}").json()
    assert details["policyNumber"] is None


def test_report_rejected_for_invalid_qr(client, owner_factory):
    r = client.post("/api/reports", json={"qrCode": "nope-nope-nope", "category": "Other"})
    assert r.status_code == 404
    owner = owner_factory()
    owner["client"].post(f"/api/vehicles/{owner['vehicle']['vehicleID']}/qr/deactivate")
    r = client.post("/api/reports", json={"qrCode": owner["qr"]["qrCode"], "category": "Other"})
    assert r.status_code == 410


def test_duplicate_submission_id_creates_one_report(client, owner_factory):
    owner = owner_factory()
    payload = {"qrCode": owner["qr"]["qrCode"], "category": "Break-In",
               "submissionID": "abc123def456ghi"}
    first = client.post("/api/reports", json=payload)
    second = client.post("/api/reports", json=payload)
    assert first.status_code == 201 and second.status_code == 201
    assert first.json()["reference"] == second.json()["reference"]
    assert second.json()["duplicate"] is True
    with get_connection() as connection, connection.cursor() as cursor:
        cursor.execute("SELECT COUNT(*) FROM reports;")
        assert cursor.fetchone()[0] == 1


def test_details_length_limit(client, owner_factory):
    owner = owner_factory()
    r = client.post("/api/reports", json={
        "qrCode": owner["qr"]["qrCode"], "category": "Other", "details": "x" * 2001,
    })
    assert r.status_code == 422


def test_backend_report_page_redirects_to_app(client, owner_factory):
    owner = owner_factory()
    token = owner["qr"]["qrCode"]
    r = client.get(f"/report/{token}", follow_redirects=False)
    assert r.status_code == 307
    assert r.headers["location"] == f"http://reachme.test/report/{token}"


def test_public_qr_includes_vehicle_appearance(client, owner_factory):
    owner = owner_factory()
    vid = owner["vehicle"]["vehicleID"]
    owner["client"].patch(f"/api/vehicles/{vid}", json={
        "licensePlate": owner["vehicle"]["licensePlate"], "vehicleName": "Silver Sedan",
        "bodyType": "SUV", "color": "Red",
    })
    body = client.get(f"/api/qr/{owner['qr']['qrCode']}").json()
    assert (body["bodyType"], body["color"]) == ("SUV", "Red")
    assert_no_private_data(body, owner["owner"])


# A3 - spam limit: reports per QR code within a time window
def _report(client, token, submission_id=None):
    body = {"qrCode": token, "category": "Other"}
    if submission_id:
        body["submissionID"] = submission_id
    return client.post("/api/reports", json=body)


def test_report_rate_limit_per_qr_code(client, owner_factory, monkeypatch):
    monkeypatch.setenv("REPORT_LIMIT_PER_QR", "3")
    monkeypatch.setenv("REPORT_LIMIT_WINDOW_MINUTES", "10")
    owner = owner_factory()
    other = owner_factory()
    token = owner["qr"]["qrCode"]

    for i in range(3):
        assert _report(client, token, f"limit-test-{i}").status_code == 201

    blocked = _report(client, token, "limit-test-3")
    assert blocked.status_code == 429
    assert blocked.json()["code"] == "report_rate_limited"
    assert blocked.headers["Retry-After"] == "600"

    # a retried submit of an accepted report is still recognised, not blocked
    retry = _report(client, token, "limit-test-0")
    assert retry.status_code == 201 and retry.json()["duplicate"] is True

    # other vehicles are not affected
    assert _report(client, other["qr"]["qrCode"]).status_code == 201

    history = owner["client"].get(f"/api/vehicles/{owner['vehicle']['vehicleID']}/reports").json()
    assert len(history["reports"]) == 3


def test_report_rate_limit_window_expires(client, owner_factory, monkeypatch):
    monkeypatch.setenv("REPORT_LIMIT_PER_QR", "1")
    owner = owner_factory()
    token = owner["qr"]["qrCode"]
    assert _report(client, token).status_code == 201
    assert _report(client, token).status_code == 429

    # move the earlier report outside the window
    with get_connection() as connection, connection.cursor() as cursor:
        cursor.execute("UPDATE reports SET created_at = created_at - INTERVAL '11 minutes';")
        connection.commit()
    assert _report(client, token).status_code == 201


def test_report_rate_limit_defaults(monkeypatch):
    from app.functions.reporter import report_limit_settings

    monkeypatch.delenv("REPORT_LIMIT_PER_QR", raising=False)
    monkeypatch.delenv("REPORT_LIMIT_WINDOW_MINUTES", raising=False)
    assert report_limit_settings() == (10, 10)
    monkeypatch.setenv("REPORT_LIMIT_PER_QR", "not-a-number")
    assert report_limit_settings() == (10, 10)
