# deployment: migrations on an empty database, startup hook, CORS settings
import os
import uuid

import psycopg
import pytest
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

from app import main as app_main
from app.database import get_connection
from app.functions import common
from app.migrate import apply_migrations

PRODUCTION = "https://reachme-ten.vercel.app"


# ---------------------------------------------------------------------------
# migrations
# ---------------------------------------------------------------------------

def _admin_connection():
    # same server/credentials as the tests, but the maintenance database
    return psycopg.connect(
        host=os.getenv("POSTGRES_HOST", "localhost"),
        port=int(os.getenv("POSTGRES_PORT", "5432")),
        dbname="postgres",
        user=os.getenv("POSTGRES_USER"),
        password=os.getenv("POSTGRES_PASSWORD"),
        autocommit=True,
    )


@pytest.fixture
def empty_database(monkeypatch):
    # a brand-new, empty *_test database, like a fresh Supabase project
    name = f"reachme_fresh_{uuid.uuid4().hex[:8]}_test"
    with _admin_connection() as admin:
        admin.execute(f'CREATE DATABASE "{name}";')
    monkeypatch.setenv("POSTGRES_DB", name)
    try:
        yield name
    finally:
        # only the throwaway database created above is dropped
        assert name.startswith("reachme_fresh_") and name.endswith("_test")
        with _admin_connection() as admin:
            admin.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE);')


def test_migrations_create_schema_on_empty_database(empty_database):
    applied = apply_migrations(verbose=False)
    assert applied[0] == "init.sql"
    assert "003_demo_owner_and_notification_delivery.sql" in applied

    with get_connection() as connection, connection.cursor() as cursor:
        assert cursor.execute("SELECT current_database();").fetchone()[0] == empty_database
        for table in ("owners", "vehicles", "qr_codes", "reports", "notifications",
                      "notification_settings", "consent_records", "owner_sessions"):
            assert cursor.execute("SELECT to_regclass(%s);", (f"public.{table}",)).fetchone()[0], table


def test_migrations_are_idempotent_and_keep_data(empty_database):
    apply_migrations(verbose=False)
    with get_connection() as connection, connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO owners (phone_number, email_address) VALUES ('4155550123', 'keep@example.com');"
        )
        connection.commit()

    # second and third runs: nothing applied, nothing lost
    assert apply_migrations(verbose=False) == []
    assert apply_migrations(verbose=False) == []
    with get_connection() as connection, connection.cursor() as cursor:
        assert cursor.execute(
            "SELECT email_address FROM owners WHERE email_address = 'keep@example.com';"
        ).fetchall() == [("keep@example.com",)]
        # 004 adds the test-case owner exactly once
        assert cursor.execute(
            "SELECT COUNT(*) FROM owners WHERE email_address = 'jordan@example.com';"
        ).fetchone()[0] == 1
        assert cursor.execute("SELECT COUNT(*) FROM schema_migrations;").fetchone()[0] == 5


def test_test_case_owner_can_log_in_and_has_new_reports(empty_database):
    apply_migrations(verbose=False)
    client = TestClient(app_main.app)
    response = client.post(
        "/api/auth/login", json={"identifier": "Jordan@example.com", "password": "ReachMe!Test123"}
    )
    assert response.status_code == 200, response.text
    owner = response.json()["owner"]
    assert owner["name"] == "Jordan Lee"
    assert len(owner["vehicles"]) == 1
    vehicle_id = owner["vehicles"][0]["vehicleID"]
    reports = client.get(f"/api/vehicles/{vehicle_id}/reports").json()["reports"]
    assert sum(report["status"] == "new" for report in reports) == 2
    assert client.get(f"/api/vehicles/{vehicle_id}/qr").status_code == 200


def test_test_case_owner_migration_never_touches_an_existing_account(empty_database):
    apply_migrations(verbose=False)
    with get_connection() as connection, connection.cursor() as cursor:
        cursor.execute("DELETE FROM schema_migrations WHERE filename = '004_test_case_owner.sql';")
        cursor.execute("UPDATE owners SET owner_name = 'Changed' WHERE email_address = 'jordan@example.com';")
        connection.commit()
    assert apply_migrations(verbose=False) == ["004_test_case_owner.sql"]
    with get_connection() as connection, connection.cursor() as cursor:
        assert cursor.execute(
            "SELECT owner_name FROM owners WHERE email_address = 'jordan@example.com';"
        ).fetchall() == [("Changed",)]


def test_migrations_on_existing_database_change_nothing():
    # the suite's database is already migrated (and may hold rows)
    assert apply_migrations(verbose=False) == []


def test_api_runs_migrations_on_startup(monkeypatch):
    calls = []
    monkeypatch.setattr(app_main, "apply_migrations", lambda **kw: calls.append(kw))
    monkeypatch.setenv("RUN_MIGRATIONS_ON_STARTUP", "true")
    with TestClient(app_main.app) as client:
        assert client.get("/api/health").status_code == 200
    assert calls == [{"verbose": False}]


def test_startup_migrations_can_be_disabled(monkeypatch):
    calls = []
    monkeypatch.setattr(app_main, "apply_migrations", lambda **kw: calls.append(kw))
    monkeypatch.setenv("RUN_MIGRATIONS_ON_STARTUP", "false")
    with TestClient(app_main.app):
        pass
    assert calls == []


# ---------------------------------------------------------------------------
# CORS
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("value", [
    PRODUCTION,
    f"{PRODUCTION}/",
    f'"{PRODUCTION}"',
    f"  {PRODUCTION.upper()}  ",
    f"{PRODUCTION}/dashboard",
    f"http://localhost:5173, {PRODUCTION}",
    f"http://localhost:5173 {PRODUCTION}",
])
def test_cors_origins_parsing(monkeypatch, value):
    monkeypatch.setenv("CORS_ORIGINS", value)
    assert PRODUCTION in common.get_cors_origins()
    assert common.origin_matches(PRODUCTION)


def cors_client():
    # the real CORS middleware, configured exactly as app.main configures it
    inner = FastAPI()

    @inner.post("/api/owners/register")
    def register():
        return {"ok": True}

    inner.add_middleware(
        CORSMiddleware,
        allow_origins=common.get_cors_origins(),
        allow_origin_regex=common.get_cors_origin_regex(),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
        allow_headers=["*"],
    )
    return TestClient(inner)


def preflight(client, origin):
    return client.options("/api/owners/register", headers={
        "Origin": origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
    })


def test_production_vercel_preflight_is_allowed(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", PRODUCTION)
    r = preflight(cors_client(), PRODUCTION)
    assert r.status_code == 200, r.text
    assert r.headers["access-control-allow-origin"] == PRODUCTION
    assert r.headers["access-control-allow-credentials"] == "true"


def test_unlisted_origin_preflight_is_rejected(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", PRODUCTION)
    assert preflight(cors_client(), "https://evil.vercel.app").status_code == 400


def test_vercel_deployment_urls_allowed_by_regex(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", PRODUCTION)
    monkeypatch.setenv("CORS_ORIGIN_REGEX", r"^https://reachme-[a-z0-9-]+-kaymyn\.vercel\.app$")
    client = cors_client()
    deployment = "https://reachme-a1b2c3d4e-kaymyn.vercel.app"
    assert preflight(client, deployment).status_code == 200
    assert common.origin_matches(deployment)
    assert preflight(client, "https://reachme-a1b2c3d4e-someoneelse.vercel.app").status_code == 400


def test_invalid_regex_is_ignored(monkeypatch):
    monkeypatch.setenv("CORS_ORIGIN_REGEX", "([unclosed")
    assert common.get_cors_origin_regex() is None


def test_state_changing_request_from_vercel_passes_origin_check(monkeypatch):
    # the app's own CSRF origin check must agree with CORS
    monkeypatch.setenv("CORS_ORIGINS", f'"{PRODUCTION}/"')
    monkeypatch.setenv("COOKIE_SECURE", "true")
    client = TestClient(app_main.app, headers={"Origin": PRODUCTION})
    r = client.post("/api/auth/login", json={"identifier": "nobody@example.com", "password": "x"})
    assert r.status_code == 401  # reached the route (not blocked as 403)
    r = TestClient(app_main.app, headers={"Origin": "https://evil.example"}).post(
        "/api/auth/login", json={"identifier": "nobody@example.com", "password": "x"})
    assert r.status_code == 403


def _register_with_vehicle_and_report(client, name, phone, email):
    response = client.post("/api/owners/register", json={
        "name": name, "phoneNumber": phone, "emailAddress": email, "password": "ReachMe!Test123",
    })
    assert response.status_code == 201, response.text
    vehicle = client.post("/api/vehicles", json={"vehicleName": f"{name} car"}).json()["vehicle"]
    qr = client.get(f"/api/vehicles/{vehicle['vehicleID']}/qr").json()
    assert client.post("/api/reports", json={"qrCode": qr["qrCode"], "category": "Lights"}).status_code == 201
    client.post("/api/auth/logout")


def test_practice_alex_account_is_removed_and_others_are_kept(empty_database):
    apply_migrations(verbose=False)
    client = TestClient(app_main.app)
    _register_with_vehicle_and_report(client, "Alex Johnson", "6(060) 606-0606", "alex.johnson@example.com")
    _register_with_vehicle_and_report(client, "Other Owner", "(415) 555-0199", "other@example.com")
    with get_connection() as connection, connection.cursor() as cursor:
        cursor.execute(
            "DELETE FROM schema_migrations WHERE filename = '005_remove_practice_test_case_account.sql';"
        )
        connection.commit()

    assert apply_migrations(verbose=False) == ["005_remove_practice_test_case_account.sql"]

    with get_connection() as connection, connection.cursor() as cursor:
        names = {row[0] for row in cursor.execute("SELECT owner_name FROM owners;").fetchall()}
        assert "Alex Johnson" not in names
        assert {"Other Owner", "Jordan Lee"} <= names
        assert cursor.execute("SELECT COUNT(*) FROM vehicles WHERE vehicle_name = 'Alex Johnson car';").fetchone()[0] == 0
        assert cursor.execute("SELECT COUNT(*) FROM vehicles WHERE vehicle_name = 'Other Owner car';").fetchone()[0] == 1

    # TC-02 can now be run again with the same details
    response = client.post("/api/owners/register", json={
        "name": "Alex Johnson", "phoneNumber": "6(060) 606-0606",
        "emailAddress": "alex.johnson@example.com", "password": "ReachMe!Test123",
    })
    assert response.status_code == 201, response.text
