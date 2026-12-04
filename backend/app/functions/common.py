# SHARED FUNCTIONS
# Put functions here when multiple roles use the same task.
# Do not create duplicate functions in other files.
# Use this file for shared vehicle, QR, report, and notification lookups.
import hashlib
import hmac
import os
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

from fastapi import Cookie, HTTPException, Request, status

from app.database import get_connection

# ---------------------------------------------------------------------------
# configuration
# ---------------------------------------------------------------------------

SESSION_COOKIE_NAME = "reachme_session"
SESSION_LIFETIME = timedelta(days=14)

# official categories plus the two additions approved for the Figma tiles
REPORT_CATEGORIES = (
    "Hit-and-Run",
    "Blocked Car",
    "Break-In",
    "Other",
    "Lights",
    "Self-Reported Damage",
)


def get_public_app_url():
    # base URL that printed QR codes point at; must be reachable from phones
    value = os.getenv("PUBLIC_APP_URL", "").strip().strip("'\"").strip()
    return (value or "http://localhost:5173").rstrip("/")


def cookie_is_secure():
    return os.getenv("COOKIE_SECURE", "false").lower() in ("1", "true", "yes")


def cookie_samesite():
    # "none" is needed when the frontend and API are on different sites
    # (e.g. Vercel + Render); browsers only accept it together with Secure
    value = os.getenv("COOKIE_SAMESITE", "lax").strip().lower()
    if value == "none" and not cookie_is_secure():
        return "lax"
    return value if value in ("lax", "strict", "none") else "lax"


def normalize_origin(value: str | None):
    # browsers send an Origin as scheme://host[:port] in lower case with no
    # path; reduce configured values (which may be pasted with quotes, a
    # trailing slash, a path, or capitals) to exactly that form
    value = (value or "").strip().strip("'\"").strip()
    if not value:
        return None
    parts = urlsplit(value if "://" in value else f"https://{value}")
    if not parts.scheme or not parts.netloc:
        return None
    return f"{parts.scheme.lower()}://{parts.netloc.lower()}"


def get_cors_origins():
    # browser origins allowed to call the API: CORS_ORIGINS (comma or space
    # separated) plus the public app URL. ALLOWED_ORIGINS is the older name.
    origins = {normalize_origin(get_public_app_url())}
    for name in ("CORS_ORIGINS", "ALLOWED_ORIGINS"):
        origins.update(normalize_origin(o) for o in re.split(r"[,\s]+", os.getenv(name, "")))
    origins.discard(None)
    return sorted(origins)


def get_cors_origin_regex():
    # optional pattern for origins that change per deployment, e.g. Vercel
    # preview URLs: ^https://reachme-[a-z0-9-]+-<team>\.vercel\.app$
    value = os.getenv("CORS_ORIGIN_REGEX", "").strip().strip("'\"").strip()
    if not value:
        return None
    try:
        re.compile(value)
    except re.error:
        return None
    return value


def origin_matches(origin: str):
    origin = normalize_origin(origin)
    if origin is None:
        return False
    if origin in get_cors_origins():
        return True
    pattern = get_cors_origin_regex()
    return bool(pattern and re.fullmatch(pattern, origin))


def build_report_url(qr_token: str):
    return f"{get_public_app_url()}/report/{qr_token}"


# ---------------------------------------------------------------------------
# input normalization
# ---------------------------------------------------------------------------

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def normalize_phone(value: str | None):
    # keep a leading + and digits only, e.g. "(415) 555-0142" -> "4155550142"
    if value is None:
        return None
    value = value.strip()
    digits = re.sub(r"\D", "", value)
    if not digits:
        return None
    return ("+" + digits) if value.startswith("+") else digits


def is_valid_phone(value: str | None):
    digits = re.sub(r"\D", "", value or "")
    return 10 <= len(digits) <= 15


def normalize_email(value: str | None):
    if value is None:
        return None
    value = value.strip().lower()
    return value or None


def is_valid_email(value: str | None):
    return bool(value) and len(value) <= 255 and bool(EMAIL_PATTERN.match(value))


def clean_text(value: str | None):
    if value is None:
        return None
    value = value.strip()
    return value or None


# ---------------------------------------------------------------------------
# password hashing (stdlib scrypt, per-password random salt)
# ---------------------------------------------------------------------------

SCRYPT_N = 2**14
SCRYPT_R = 8
SCRYPT_P = 1


def hash_password(password: str):
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32
    )
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored_hash: str | None):
    if not stored_hash:
        return False
    try:
        scheme, n, r, p, salt_hex, digest_hex = stored_hash.split("$")
        if scheme != "scrypt":
            return False
        digest = hashlib.scrypt(
            password.encode("utf-8"),
            salt=bytes.fromhex(salt_hex),
            n=int(n),
            r=int(r),
            p=int(p),
            dklen=len(digest_hex) // 2,
        )
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(digest.hex(), digest_hex)


# used so a login attempt for an unknown account costs the same as a real one
DUMMY_PASSWORD_HASH = hash_password(secrets.token_hex(8))


def validate_new_password(password: str):
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters")
    if len(password) > 128:
        raise ValueError("Password must be 128 characters or fewer")


# ---------------------------------------------------------------------------
# login throttling (in-memory, per identifier)
# ---------------------------------------------------------------------------

MAX_FAILED_LOGINS = 5
LOCKOUT_SECONDS = 15 * 60
_failed_logins: dict[str, list[float]] = {}


def is_login_locked(identifier: str):
    now = time.monotonic()
    attempts = [t for t in _failed_logins.get(identifier, []) if now - t < LOCKOUT_SECONDS]
    _failed_logins[identifier] = attempts
    return len(attempts) >= MAX_FAILED_LOGINS


def record_failed_login(identifier: str):
    _failed_logins.setdefault(identifier, []).append(time.monotonic())


def clear_failed_logins(identifier: str):
    _failed_logins.pop(identifier, None)


# ---------------------------------------------------------------------------
# sessions (random token in an HttpOnly cookie; only its hash is stored)
# ---------------------------------------------------------------------------


def _hash_token(token: str):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_session(cursor, owner_id: int):
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + SESSION_LIFETIME
    cursor.execute(
        """
        INSERT INTO owner_sessions (owner_id, token_hash, expires_at)
        VALUES (%s, %s, %s);
        """,
        (owner_id, _hash_token(token), expires_at),
    )
    return token


def revoke_session(token: str | None):
    if not token:
        return
    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                UPDATE owner_sessions
                SET revoked_at = CURRENT_TIMESTAMP
                WHERE token_hash = %s AND revoked_at IS NULL;
                """,
                (_hash_token(token),),
            )
        connection.commit()


def revoke_all_sessions(cursor, owner_id: int, keep_token: str | None = None):
    cursor.execute(
        """
        UPDATE owner_sessions
        SET revoked_at = CURRENT_TIMESTAMP
        WHERE owner_id = %s
          AND revoked_at IS NULL
          AND token_hash <> %s;
        """,
        (owner_id, _hash_token(keep_token) if keep_token else ""),
    )


def set_session_cookie(response, token: str):
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=int(SESSION_LIFETIME.total_seconds()),
        httponly=True,
        secure=cookie_is_secure(),
        samesite=cookie_samesite(),
        path="/",
    )


def clear_session_cookie(response):
    response.delete_cookie(
        key=SESSION_COOKIE_NAME, path="/", secure=cookie_is_secure(), samesite=cookie_samesite()
    )


def get_owner_for_token(token: str | None):
    if not token:
        return None
    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT owner.owner_id
                FROM owner_sessions AS session
                JOIN owners AS owner ON owner.owner_id = session.owner_id
                WHERE session.token_hash = %s
                  AND session.revoked_at IS NULL
                  AND session.expires_at > CURRENT_TIMESTAMP
                  AND owner.account_status = 'active';
                """,
                (_hash_token(token),),
            )
            row = cursor.fetchone()
    return row[0] if row else None


# the logged-in owner, or in DEMO_MODE the demo owner when nobody is logged in
def get_current_owner_id(token: str | None):
    owner_id = get_owner_for_token(token)
    if owner_id is None:
        from app.functions.demo_mode import get_demo_owner_id, is_demo_mode

        if is_demo_mode():
            owner_id = get_demo_owner_id()
    return owner_id


# FastAPI dependency: the authenticated owner's id, or 401
def require_owner(
    request: Request,
    reachme_session: str | None = Cookie(default=None),
):
    owner_id = get_current_owner_id(reachme_session)
    if owner_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Please log in to continue",
        )
    request.state.session_token = reachme_session
    return owner_id


# reject cross-site state-changing requests (defence in depth with SameSite=Lax)
def origin_is_allowed(request: Request):
    origin = request.headers.get("origin")
    if origin is None:
        return True
    if origin_matches(origin) or normalize_origin(origin) == normalize_origin(str(request.base_url)):
        return True
    # local development: the owner may browse at localhost while QR codes
    # use a LAN address for phones
    return not cookie_is_secure() and normalize_origin(origin) in (
        "http://localhost:5173", "http://127.0.0.1:5173",
    )


# ---------------------------------------------------------------------------
# ownership checks (authorization is enforced here, never in the browser)
# ---------------------------------------------------------------------------


def require_vehicle_owner(cursor, owner_id: int, vehicle_id: int):
    cursor.execute(
        "SELECT 1 FROM vehicles WHERE vehicle_id = %s AND owner_id = %s;",
        (vehicle_id, owner_id),
    )
    if cursor.fetchone() is None:
        # same response for "missing" and "someone else's" to avoid probing
        raise HTTPException(status_code=404, detail="Vehicle was not found")


def require_report_owner(cursor, owner_id: int, report_id: int):
    cursor.execute(
        """
        SELECT report.vehicle_id
        FROM reports AS report
        JOIN vehicles AS vehicle ON vehicle.vehicle_id = report.vehicle_id
        WHERE report.report_id = %s AND vehicle.owner_id = %s;
        """,
        (report_id, owner_id),
    )
    row = cursor.fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Report was not found")
    return row[0]


# ---------------------------------------------------------------------------
# shared lookups
# ---------------------------------------------------------------------------


def get_latest_sms_consent(cursor, owner_id: int):
    cursor.execute(
        """
        SELECT sms_consent, created_at
        FROM consent_records
        WHERE owner_id = %s
        ORDER BY created_at DESC, consent_id DESC
        LIMIT 1;
        """,
        (owner_id,),
    )
    row = cursor.fetchone()
    if row is None:
        return {"smsConsent": False, "recordedAt": None}
    return {"smsConsent": row[0], "recordedAt": row[1]}


def get_notification_preference(cursor, owner_id: int):
    cursor.execute(
        "SELECT notification_preference FROM notification_settings WHERE owner_id = %s;",
        (owner_id,),
    )
    row = cursor.fetchone()
    return row[0] if row else None


def vehicle_display_name(vehicle_name: str | None, license_plate: str | None):
    return vehicle_name or license_plate or "Your vehicle"
