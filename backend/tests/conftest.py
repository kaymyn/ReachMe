# test setup: runs against an isolated database, never the real one
import os
import uuid

import pytest

# must be set before the app (and its .env loading) is imported
TEST_DB = os.environ.get("REACHME_TEST_DB", "reachme_test")
os.environ["POSTGRES_DB"] = TEST_DB
os.environ.setdefault("PUBLIC_APP_URL", "http://reachme.test")
# hosted-database and provider settings from .env must never apply to tests
os.environ.pop("DATABASE_URL", None)
os.environ["DEMO_MODE"] = "false"
os.environ["EMAIL_API_KEY"] = ""
os.environ["SMS_DRY_RUN"] = "true"
# the suite applies migrations itself (prepare_database); tests of the
# startup hook turn it back on explicitly
os.environ["RUN_MIGRATIONS_ON_STARTUP"] = "false"
os.environ.pop("CORS_ORIGINS", None)
os.environ.pop("CORS_ORIGIN_REGEX", None)

if not TEST_DB.endswith("_test"):
    raise RuntimeError("Refusing to run tests against a database not named *_test")

from fastapi.testclient import TestClient  # noqa: E402

from app.database import ROOT_DIR, get_connection  # noqa: E402
from app.functions import common  # noqa: E402
from app.main import app  # noqa: E402
from app.migrate import apply_migrations  # noqa: E402

TABLES = (
    "owner_sessions, notifications, consent_records, notification_settings, "
    "reports, qr_codes, vehicles, owners"
)


@pytest.fixture(scope="session", autouse=True)
def prepare_database():
    # load_dotenv does not override variables that are already set
    assert os.environ["POSTGRES_DB"] == TEST_DB
    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT current_database();")
            assert cursor.fetchone()[0] == TEST_DB
            cursor.execute("SELECT to_regclass('public.owners');")
            if cursor.fetchone()[0] is None:
                cursor.execute((ROOT_DIR / "database" / "init.sql").read_text(encoding="utf-8"))
        connection.commit()
    apply_migrations(verbose=False)


@pytest.fixture(autouse=True)
def clean_tables():
    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT current_database();")
            assert cursor.fetchone()[0].endswith("_test")
            cursor.execute(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE;")
        connection.commit()
    common._failed_logins.clear()
    yield


@pytest.fixture
def client():
    # Origin matches PUBLIC_APP_URL, like the browser app
    with TestClient(app, headers={"Origin": "http://reachme.test"}) as test_client:
        yield test_client


def make_client():
    return TestClient(app, headers={"Origin": "http://reachme.test"})


@pytest.fixture
def owner_factory():
    created = []

    def create(phone=None, email="auto", password="correct-horse-1", name="Test Owner",
               plate="auto", vehicle_name="Silver Sedan"):
        c = make_client()
        phone = phone or f"415{uuid.uuid4().int % 10**7:07d}"
        if email == "auto":
            email = f"owner-{uuid.uuid4().hex[:8]}@example.com"
        r = c.post("/api/owners/register", json={
            "name": name, "phoneNumber": phone, "emailAddress": email, "password": password,
        })
        assert r.status_code == 201, r.text
        owner = r.json()["owner"]
        if plate == "auto":
            plate = f"T{uuid.uuid4().hex[:6].upper()}"
        r = c.post("/api/vehicles", json={"licensePlate": plate, "vehicleName": vehicle_name})
        assert r.status_code == 201, r.text
        data = r.json()
        result = {
            "client": c, "owner": owner, "vehicle": data["vehicle"], "qr": data["qr"],
            "phone": phone, "email": email, "password": password,
        }
        created.append(c)
        return result

    yield create
    for c in created:
        c.close()
