# reachme api routes
# routes only translate HTTP to the functions modules; logic lives in app/functions
import logging
import os
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse

from app.database import get_connection
from app.functions.common import (
    SESSION_COOKIE_NAME,
    clear_session_cookie,
    get_cors_origin_regex,
    get_cors_origins,
    get_current_owner_id,
    get_public_app_url,
    origin_is_allowed,
    require_owner,
    revoke_session,
    set_session_cookie,
)
from app.functions.qr_codes import (
    deactivate_vehicle_qr,
    get_vehicle_qr,
    render_qr_png,
    replace_vehicle_qr,
)
from app.functions.reporter import (
    QrUnavailableError,
    ReportRateLimitedError,
    ReportSubmission,
    get_public_qr_info,
    report_limit_settings,
    submit_report,
)
from app.functions.vehicle_owner import (
    AccountDeactivation,
    AccountUpdate,
    AuthenticationError,
    ConflictError,
    NotificationPreference,
    OwnerLogin,
    OwnerRegistration,
    PasswordChange,
    SmsConsent,
    VehicleRegistration,
    change_password,
    deactivate_account,
    get_owner_profile,
    get_report_details,
    get_vehicle_report_history,
    list_vehicles,
    login_owner,
    mark_report_viewed,
    register_owner,
    register_vehicle,
    save_sms_consent,
    set_notification_preference,
    update_account,
    update_vehicle,
)

from app.migrate import apply_migrations  # noqa: E402

logger = logging.getLogger("reachme")
logging.basicConfig(level=logging.INFO)


def run_migrations_on_startup():
    return os.getenv("RUN_MIGRATIONS_ON_STARTUP", "true").strip().lower() not in ("0", "false", "no", "off")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # create/upgrade the schema before serving requests, whatever start command
    # the host uses (idempotent and non-destructive; see app/migrate.py)
    if run_migrations_on_startup():
        apply_migrations(verbose=False)
    logger.info(
        "CORS allowed origins: %s%s",
        ", ".join(get_cors_origins()),
        f" | regex: {get_cors_origin_regex()}" if get_cors_origin_regex() else "",
    )
    yield


# FastAPI's native OpenTelemetry instrumentation is disabled: in production it
# crashed every request (TypeError from opentelemetry's get_logger signature).
app = FastAPI(
    title="ReachMe API",
    lifespan=lifespan,
    telemetry={
        "tracing": False,
        "metrics": False,
        "logs": False,
        "operation_spans": False,
    },
)


# ---------------------------------------------------------------------------
# cross-cutting behaviour
# ---------------------------------------------------------------------------

@app.middleware("http")
async def api_security_headers(request: Request, call_next):
    if (
        request.url.path.startswith("/api/")
        and request.method not in ("GET", "HEAD", "OPTIONS")
        and not origin_is_allowed(request)
    ):
        return JSONResponse(status_code=403, content={"detail": "Origin not allowed"})

    response = await call_next(request)

    if request.url.path.startswith("/api/"):
        # private owner data must never be cached by browsers or proxies
        response.headers.setdefault("Cache-Control", "no-store")
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
    return response


# the deployed frontend (Vercel) calls the API (Render) from another origin.
# added after the origin check so CORS headers wrap every response, including
# that check's 403s
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_origin_regex=get_cors_origin_regex(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["*"],
)


@app.exception_handler(QrUnavailableError)
def qr_unavailable_handler(request: Request, error: QrUnavailableError):
    status_code = 404 if error.status == "not_found" else 410
    return JSONResponse(
        status_code=status_code,
        content={"detail": str(error), "code": f"qr_{error.status}"},
    )


@app.exception_handler(ReportRateLimitedError)
def report_rate_limited_handler(request: Request, error: ReportRateLimitedError):
    _, window_minutes = report_limit_settings()
    return JSONResponse(
        status_code=429,
        content={"detail": str(error), "code": "report_rate_limited"},
        headers={"Retry-After": str(window_minutes * 60)},
    )


@app.exception_handler(AuthenticationError)
def authentication_error_handler(request: Request, error: AuthenticationError):
    return JSONResponse(status_code=401, content={"detail": str(error)})


@app.exception_handler(ConflictError)
def conflict_error_handler(request: Request, error: ConflictError):
    return JSONResponse(status_code=409, content={"detail": str(error)})


@app.exception_handler(ValueError)
def value_error_handler(request: Request, error: ValueError):
    return JSONResponse(status_code=400, content={"detail": str(error)})


def require_same_owner(owner_id: int, session_owner_id: int):
    # an owner id in the URL is not proof of authorization
    if owner_id != session_owner_id:
        raise HTTPException(status_code=403, detail="You can only change your own account")


# ---------------------------------------------------------------------------
# system health routes
# ---------------------------------------------------------------------------

@app.get("/api/health")
def health_check():
    return {"status": "ReachMe backend is running"}


@app.get("/api/db-health")
def database_health_check():
    try:
        with get_connection() as connection:
            with connection.cursor() as cursor:
                cursor.execute("SELECT COUNT(*) FROM owners;")
                row = cursor.fetchone()
                owner_count = row[0] if row is not None else 0

        return {
            "status": "Database connected",
            "owners": owner_count
        }

    except Exception:
        raise HTTPException(status_code=500, detail="Database is not reachable")


# ---------------------------------------------------------------------------
# public reporter routes (no account required)
# ---------------------------------------------------------------------------

# qr code lookup: public vehicle info only, never owner contact details
@app.get("/api/qr/{qrCode}")
def qr_lookup(qrCode: str):
    return get_public_qr_info(qrCode)


# report page route
# printed QR codes encode PUBLIC_APP_URL/report/{token}, which is served by the
# React app. Requests that reach the API server directly at /report/{token}
# (for example older codes that encoded the API address) are redirected there.
@app.get("/report/{qrCode}")
def report_page(qrCode: str, request: Request):
    app_url = get_public_app_url()
    if urlsplit(app_url).netloc != request.url.netloc:
        return RedirectResponse(url=f"{app_url}/report/{qrCode}", status_code=307)

    # same origin as the app: nothing to redirect to, answer as before
    return {"message": "ReachMe report page", **get_public_qr_info(qrCode)}


# report submission routes
@app.post("/api/reports", status_code=201)
def create_report(report: ReportSubmission, background_tasks: BackgroundTasks):
    # the owner alert is sent after the response so reporters never wait on it
    return submit_report(report, schedule=background_tasks.add_task)


# ---------------------------------------------------------------------------
# owner authentication
# ---------------------------------------------------------------------------

# vehicle owner registration routes
@app.post("/api/owners/register", status_code=201)
def owner_registration(registration: OwnerRegistration, response: Response):
    result = register_owner(registration)
    set_session_cookie(response, result["sessionToken"])
    return {"owner": result["owner"]}


@app.post("/api/auth/login")
def owner_login(login: OwnerLogin, response: Response):
    result = login_owner(login)
    set_session_cookie(response, result["sessionToken"])
    return {"owner": result["owner"]}


@app.post("/api/auth/logout")
def owner_logout(request: Request, response: Response):
    revoke_session(request.cookies.get(SESSION_COOKIE_NAME))
    clear_session_cookie(response)
    return {"loggedOut": True}


# anonymous visitors get {"owner": null} rather than a 401 so that simply
# opening the login page does not log an error; owner data still needs a session
# (in DEMO_MODE, visitors without a session get the demo owner)
@app.get("/api/auth/session")
def owner_session(request: Request):
    owner_id = get_current_owner_id(request.cookies.get(SESSION_COOKIE_NAME))
    return {"owner": get_owner_profile(owner_id) if owner_id is not None else None}


# ---------------------------------------------------------------------------
# owner account settings
# ---------------------------------------------------------------------------

@app.patch("/api/owners/me")
def owner_update(update: AccountUpdate, owner_id: int = Depends(require_owner)):
    return {"owner": update_account(owner_id, update)}


@app.post("/api/owners/me/password")
def owner_password(
    change: PasswordChange, request: Request, owner_id: int = Depends(require_owner)
):
    return change_password(owner_id, change, request.state.session_token)


@app.post("/api/owners/me/deactivate")
def owner_deactivate(
    deactivation: AccountDeactivation,
    response: Response,
    owner_id: int = Depends(require_owner),
):
    result = deactivate_account(owner_id, deactivation)
    clear_session_cookie(response)
    return result


# notification preference routes
@app.post("/api/owners/{ownerID}/notification-preferences")
def update_notification_preference(
    ownerID: int,
    preference: NotificationPreference,
    owner_id: int = Depends(require_owner),
):
    require_same_owner(ownerID, owner_id)
    return set_notification_preference(ownerID, preference)


# sms consent routes
@app.post("/api/owners/{ownerID}/sms-consent")
def update_sms_consent(
    ownerID: int,
    consent: SmsConsent,
    owner_id: int = Depends(require_owner),
):
    require_same_owner(ownerID, owner_id)
    return save_sms_consent(ownerID, consent)


# ---------------------------------------------------------------------------
# owner vehicles, qr codes, and reports (all ownership-checked)
# ---------------------------------------------------------------------------

@app.get("/api/vehicles")
def owner_vehicles(owner_id: int = Depends(require_owner)):
    return {"vehicles": list_vehicles(owner_id)}


@app.post("/api/vehicles", status_code=201)
def owner_register_vehicle(
    registration: VehicleRegistration, owner_id: int = Depends(require_owner)
):
    return register_vehicle(owner_id, registration)


@app.patch("/api/vehicles/{vehicleID}")
def owner_update_vehicle(
    vehicleID: int, update: VehicleRegistration, owner_id: int = Depends(require_owner)
):
    return {"vehicle": update_vehicle(owner_id, vehicleID, update)}


# vehicle owner report history routes
@app.get("/api/vehicles/{vehicleID}/reports")
def vehicle_report_history(
    vehicleID: int,
    category: str | None = Query(default=None),
    month: str | None = Query(default=None),
    status: str | None = Query(default=None),
    owner_id: int = Depends(require_owner),
):
    return get_vehicle_report_history(owner_id, vehicleID, category, month, status)


@app.get("/api/reports/{reportID}")
def report_details(reportID: int, owner_id: int = Depends(require_owner)):
    return get_report_details(owner_id, reportID)


@app.post("/api/reports/{reportID}/viewed")
def report_viewed(reportID: int, owner_id: int = Depends(require_owner)):
    return mark_report_viewed(owner_id, reportID)


@app.get("/api/vehicles/{vehicleID}/qr")
def vehicle_qr(vehicleID: int, owner_id: int = Depends(require_owner)):
    return get_vehicle_qr(owner_id, vehicleID)


@app.get("/api/vehicles/{vehicleID}/qr.png")
def vehicle_qr_image(
    vehicleID: int,
    download: bool = False,
    owner_id: int = Depends(require_owner),
):
    qr = get_vehicle_qr(owner_id, vehicleID)
    if qr["status"] != "active":
        raise HTTPException(status_code=404, detail="This vehicle has no active QR code")

    headers = {"Cache-Control": "no-store"}
    if download:
        headers["Content-Disposition"] = 'attachment; filename="reachme-qr-code.png"'
    return Response(content=render_qr_png(qr["qrURL"]), media_type="image/png", headers=headers)


@app.post("/api/vehicles/{vehicleID}/qr/replace")
def vehicle_qr_replace(vehicleID: int, owner_id: int = Depends(require_owner)):
    return replace_vehicle_qr(owner_id, vehicleID)


@app.post("/api/vehicles/{vehicleID}/qr/deactivate")
def vehicle_qr_deactivate(vehicleID: int, owner_id: int = Depends(require_owner)):
    return deactivate_vehicle_qr(owner_id, vehicleID)
