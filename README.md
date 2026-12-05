# ReachMe

ReachMe lets anyone notify a vehicle's owner about a problem with their car (a
hit-and-run, a blocked car, a break-in, lights left on) by scanning a QR code
on the vehicle. The reporter uses their phone's normal camera, needs no app or
account, and never sees the owner's contact details. The owner is alerted by
email or SMS and can review every report in a dashboard.

**Group 12:** Kaymyn, Geet, Yoselynn

**Live app:** https://reachme-ten.vercel.app (runs in demo mode, see [Demo Mode](#demo-mode))

## Contents

- [Features](#features)
- [Requirements Traceability](#requirements-traceability)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Local Setup](#local-setup)
- [Configuration](#configuration)
- [Notifications](#notifications)
- [Demo Mode](#demo-mode)
- [Testing](#testing)
- [Deployment](#deployment)
- [Security and Privacy](#security-and-privacy)
- [Known Limitations](#known-limitations)

## Features

**Reporter (public, no account)**

- Scan the vehicle's QR code with the phone's built-in camera app
- Choose an issue: Parking, Damage, Break-In, Lights, or Something Else
- Add optional details and optional contact information
- Self-reported damage collects the reporter's name, contact, and insurance details
- The owner's name, phone number, and email are never shown

**Vehicle owner**

- Create an account, register vehicles, and get one QR code per vehicle
- Download, print, or replace a QR code (a replaced code stops working)
- Choose email or SMS alerts; SMS requires a recorded charge consent
- Dashboard, report details, "mark as viewed", and per-vehicle report history
- Update phone, email, password, and vehicles; deactivate the account

**System**

- Session-cookie authentication with an ownership check on every owner request
- Each alert is stored with its result: `sent`, `failed`, or `dry_run`
- Reports are saved before alerts are sent, so a provider outage never loses a report

## Requirements Traceability

The requirements come from the team's **User Stories** document. Each story
is given a short ID (R = Incident Reporter, O = Car Owner, A = System
Administrator) that is also used in the code comments. The **FR** column lists
the Functional Requirement numbers annotated in the source code; **TC** refers
to the manual test cases in *ReachMe Test Cases – Group 12*.

### Incident Reporter

| ID | User story | Implementation | FR | Verified by | Status |
| --- | --- | --- | --- | --- | --- |
| R1 | Scan a vehicle's QR code to report an issue to the owner | `qr_codes.get_qr_status`, `reporter.get_public_qr_info`; `GET /api/qr/{qrCode}`; page `/report/:qrCode` | 37–39 | TC-11; `test_valid_qr_resolves_to_correct_vehicle`, `test_replaced_and_inactive_qr_are_410` | Done |
| R2 | Select an issue category | `reporter.ReportSubmission` (Hit-and-Run, Blocked Car, Break-In, Lights, Other, Self-Reported Damage); `frontend/src/lib/categories.js` | 40–53 | TC-12 – TC-17; `test_category_validation` | Done |
| R3 | Add more details about the issue | `details` field (optional, max 2,000 characters); page `/report/:qrCode/details` | 40–53 | TC-12 – TC-18; `test_report_with_optional_contact_and_details`, `test_details_length_limit` | Done |
| R4 | Optionally provide contact information | `reporterContact` (optional); required with name for self-reported damage; page `/report/:qrCode/insurance` | 40–53 | TC-17, TC-19; `test_anonymous_report_without_contact`, `test_self_reported_damage_requires_name_and_contact` | Done |
| R5 | Submit without exposing the owner's contact details | `reporter.submit_report` returns an opaque reference only; public responses never include owner data | 48–53 | `test_public_qr_response_has_no_private_owner_data`, `test_demo_mode_reporter_stays_anonymous_and_private` | Done |

### Car Owner

| ID | User story | Implementation | FR | Verified by | Status |
| --- | --- | --- | --- | --- | --- |
| O1 | Register a phone number and get a personal QR code | `vehicle_owner.register_owner`, `login_owner`, `register_vehicle`; `POST /api/owners/register`, `POST /api/auth/login`, `POST /api/vehicles` | 12–15 | TC-01 – TC-04, TC-08; `test_login_wrong_password_and_lockout` | Done |
| O2 | Choose SMS or email notifications | `vehicle_owner.set_notification_preference`, `update_account`; `POST /api/owners/{id}/notification-preferences`, `PATCH /api/owners/me` | 16–19 | TC-05, TC-06, TC-10 | Done |
| O3 | Consent to possible SMS charges before SMS is enabled | `vehicle_owner.save_sms_consent` (append-only `consent_records`); SMS cannot be selected without consent | 20–22 | TC-07; `test_sms_requires_consent_before_activation`, `test_changing_phone_requires_new_sms_consent` | Done |
| O4 | Receive notifications about reports | `reporter.queue_owner_notification`, `notifications.deliver_notification` (Resend/Brevo email, Twilio SMS) | 48–53 | `test_email_sent_through_resend_api`, `test_sms_trial_template_replaces_custom_body` | Done (SMS: see [Known Limitations](#known-limitations)) |
| O5 | View report details | `vehicle_owner.get_report_details`, `mark_report_viewed`; `GET /api/reports/{id}` | — | TC-09 | Done |
| O6 | View report history | `vehicle_owner.get_vehicle_report_history` with category, month, and status filters; `GET /api/vehicles/{id}/reports` | 31–33 | `test_reports_go_to_the_scanned_vehicle_only` | Done |
| O7 | Deactivate the account | `vehicle_owner.deactivate_account`; `POST /api/owners/me/deactivate` | — | `test_deactivate_account` | Done |

### System Administrator

| ID | User story | Implementation | FR | Verified by | Status |
| --- | --- | --- | --- | --- | --- |
| A1 | Generate a unique QR code for each registered vehicle | `qr_codes.generate_qr_code` (random 128-bit token), `create_vehicle_qr`, `replace_vehicle_qr` | 01–03 | TC-08; `test_qr_url_is_public_app_url_with_random_token` | Done |
| A2 | Prevent unauthorized users from claiming QR codes | QR codes are created only for the logged-in owner's vehicle; every owner endpoint checks ownership (`common.require_owner`) | — | `test_owner_cannot_access_another_owners_vehicle` | Done |
| A3 | Limit spam and abusive reports | At most 5 reports per QR code every 10 minutes (`reporter._check_report_rate_limit`, HTTP 429); login throttling (5 failures → lockout); duplicate-submission protection; field length limits; inactive/replaced codes rejected | — | `test_report_rate_limit_per_qr_code`, `test_login_wrong_password_and_lockout`, `test_duplicate_submission_id_creates_one_report` | Done |
| A4 | Store report and notification records | `reports` and `notifications` tables, including provider, status, and error for each alert | 48–53 | `test_email_provider_failure_keeps_report_and_records_failure` | Done |

FR numbers without an annotation in the code are shown as "—".

## Architecture

| Layer | Technology | Hosting |
| --- | --- | --- |
| Frontend | React 19 + Vite | Vercel |
| Backend | Python 3.12 + FastAPI | Render |
| Database | PostgreSQL | Supabase (production), Docker (local) |
| Email | Resend or Brevo HTTPS API | |
| SMS | Twilio | |

The frontend calls the API under `/api/*`. Routes in `backend/app/main.py`
only translate HTTP requests; all logic lives in `backend/app/functions/`.
Printed QR codes open `PUBLIC_APP_URL/report/<token>`, which is a React page.

## Project Structure

```
ReachMe/
├── backend/
│   ├── app/
│   │   ├── functions/
│   │   │   ├── common.py          sessions, passwords, validation, ownership checks
│   │   │   ├── demo_mode.py       demo owner and vehicle
│   │   │   ├── qr_codes.py        QR tokens, lookup, PNG image, replace/deactivate
│   │   │   ├── reporter.py        public QR info and report submission (R1–R5)
│   │   │   ├── system_admin.py    where the A1–A4 requirements are enforced
│   │   │   └── vehicle_owner.py   accounts, vehicles, reports, preferences (O1–O7)
│   │   ├── notifications/         email and SMS delivery
│   │   ├── database.py            database connection
│   │   ├── migrate.py             applies database/migrations
│   │   └── main.py                HTTP routes
│   ├── tests/                     pytest suite
│   ├── requirements.txt
│   └── requirements-dev.txt
├── database/
│   ├── init.sql                   initial schema
│   └── migrations/                additive schema changes
├── frontend/
│   ├── src/
│   │   ├── api/                   API client
│   │   ├── auth/                  owner session context
│   │   ├── components/            shared UI components
│   │   ├── pages/reporter/        public report flow
│   │   ├── pages/owner/           owner screens
│   │   └── styles/                design tokens and styles
│   └── e2e/                       browser end-to-end tests
├── docker-compose.yml             local PostgreSQL
├── render.yaml                    Render backend configuration
└── .env.example                   configuration template
```

## Local Setup

Requirements: Git, Python 3.12, Node.js 20+, and Docker Desktop (running).
Commands below are for Windows PowerShell.

1. **Clone the project**

   ```
   git clone https://github.com/kaymyn/ReachMe.git
   cd ReachMe
   ```

2. **Create the environment file** and start PostgreSQL

   ```
   Copy-Item .env.example .env
   docker compose up -d
   ```

   The database container is named `reachme-db`.

3. **Set up the backend**

   ```
   cd backend
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   python -m app.migrate
   python -m uvicorn app.main:app --reload
   ```

   The API runs at http://127.0.0.1:8000. Check it at `/api/health` and
   `/api/db-health`; interactive API docs are at `/docs`.

4. **Start the frontend** (in a second terminal)

   ```
   cd frontend
   npm install
   npm run dev
   ```

   Open http://localhost:5173. The dev server forwards `/api/*` to the backend.

`python -m app.migrate` is safe to run at any time: it only creates what is
missing and never drops tables or deletes rows.

### Testing a QR code on a real phone

A QR code that points to `localhost` cannot open on a phone. On the same Wi-Fi:

1. Find the computer's Wi-Fi IPv4 address (`ipconfig`).
2. In `.env`, set `PUBLIC_APP_URL=http://<that-address>:5173` and restart the backend.
3. Start the frontend with `npm run dev:lan` (allow Node.js through the firewall if asked).
4. In the app, open **QR Code** and choose **Replace QR Code** so the new address is used.
5. Scan the code with the phone's camera app.

## Configuration

All settings are environment variables. Locally they go in `.env`
(see `.env.example`); in production they are set in Render and Vercel.
Never commit real keys, tokens, or passwords.

| Variable | Purpose |
| --- | --- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Local database credentials |
| `POSTGRES_HOST`, `POSTGRES_PORT` | Optional; default `localhost` / `5432` |
| `DATABASE_URL` | Hosted database connection string; replaces the `POSTGRES_*` values |
| `PUBLIC_APP_URL` | Address printed QR codes open |
| `CORS_ORIGINS` | Browser origins allowed to call the API |
| `CORS_ORIGIN_REGEX` | Optional pattern for preview deployments |
| `COOKIE_SECURE`, `COOKIE_SAMESITE` | `true` / `none` when the frontend and API are on different HTTPS sites |
| `RUN_MIGRATIONS_ON_STARTUP` | Apply migrations when the API starts (default `true`) |
| `REPORT_LIMIT_PER_QR`, `REPORT_LIMIT_WINDOW_MINUTES` | Spam limit: reports allowed per QR code per window (default `5` per `10` minutes) |
| `DEMO_MODE`, `DEMO_OWNER_EMAIL`, `DEMO_OWNER_PHONE` | See [Demo Mode](#demo-mode) |
| `EMAIL_*`, `SMS_*`, `TWILIO_*` | See [Notifications](#notifications) |

Frontend (`frontend/.env.local`, optional): `VITE_API_BASE_URL` (empty = same
origin) and `REACHME_API_PROXY_TARGET` (dev proxy target). `VITE_*` values are
bundled into the browser code, so they must never contain secrets.

## Notifications

When a report is submitted, ReachMe looks up the vehicle's owner and their
chosen method, stores a notification record, and sends the alert after the
report is saved. Alerts contain the category, the vehicle name, and a link to
the report. Reporter contact details are never included.

| Variable | Purpose |
| --- | --- |
| `EMAIL_PROVIDER` | `resend` (default) or `brevo` |
| `EMAIL_API_KEY` | Provider API key; empty = dry run |
| `EMAIL_FROM`, `EMAIL_FROM_NAME` | Sender address and name |
| `EMAIL_DRY_RUN` | `true` to log instead of sending |
| `SMS_PROVIDER` | `twilio` |
| `SMS_DRY_RUN` | Default `true`; set `false` to send real texts |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Twilio credentials and sending number |
| `TWILIO_TRIAL_TEMPLATE` | Trial accounts only, e.g. `sms_account_alerts` |
| `SMS_DEFAULT_COUNTRY_CODE` | Added to 10-digit numbers (default `1`) |

Without a provider key, an alert is a **dry run**: it is logged and stored as
`dry_run`, and never shown as delivered.

Each SMS attempt writes one log line with only the provider, dry-run status,
country code and last four digits of the number, HTTP status, and provider
error code. Keys, tokens, message text, and full phone numbers are never logged.

## Demo Mode

With `DEMO_MODE=true`, visitors without a session act as a single demo owner
with one demo vehicle, so the owner screens open without logging in. The demo
owner is created automatically and has no password. A real logged-in session
always takes precedence, and reporter pages work the same in every mode.

Demo email alerts always go to `DEMO_OWNER_EMAIL`. Because anyone can open the
deployed demo, do not store real personal data on the demo owner beyond an
inbox and phone you use for test alerts.

## Testing

**Backend** (81 automated tests; uses a separate `reachme_test` database and
never touches the main one):

```
docker exec reachme-db createdb -U reachme_user reachme_test
cd backend
pip install -r requirements-dev.txt
python -m pytest
```

| File | Covers |
| --- | --- |
| `test_reporter.py` | QR lookup, report submission, validation, privacy |
| `test_owner.py` | Accounts, login, vehicles, QR codes, preferences, consent, deactivation |
| `test_demo_and_notifications.py` | Demo mode, email and SMS delivery, report routing |
| `test_deployment.py` | Database migrations, startup behavior, CORS |

**Frontend** unit tests, lint, and build:

```
cd frontend
npm test
npm run lint
npm run build
```

**End-to-end** browser tests (Playwright with Microsoft Edge) run against an
isolated stack on the test database:

```
# terminal 1 (backend)
$env:POSTGRES_DB="reachme_test"; $env:PUBLIC_APP_URL="http://localhost:5174"
python -m uvicorn app.main:app --port 8001
# terminal 2 (frontend)
npm run build
$env:REACHME_API_PROXY_TARGET="http://127.0.0.1:8001"; npx vite preview --port 5174
# terminal 3 (frontend)
npm run test:e2e
```

Manual test cases TC-01 – TC-19 are documented in *ReachMe Test Cases – Group 12*.

## Deployment

| Part | Service | Notes |
| --- | --- | --- |
| Database | Supabase Free | Use the **Session pooler** connection string with `?sslmode=require` |
| Backend | Render Free web service | Defined in `render.yaml`; root directory `backend`; health check `/api/health` |
| Frontend | Vercel Hobby | Root directory `frontend`; `vercel.json` sends every path to the React app |

Render runs `python -m app.migrate` before starting the API, and the API
applies the same migrations on startup. Set `PUBLIC_APP_URL` and
`CORS_ORIGINS` to the Vercel address, and `VITE_API_BASE_URL` in Vercel to the
Render address. Secrets (`DATABASE_URL`, `EMAIL_API_KEY`, `TWILIO_*`) are
entered only in the Render dashboard.

## Security and Privacy

- Reporters never receive the owner's name, phone, email, or internal IDs
- Passwords are hashed with scrypt; sessions use HTTP-only cookies that expire after 14 days
- Every owner endpoint verifies that the record belongs to the logged-in owner
- QR codes are random tokens; replacing a code deactivates the old one
- Requests that change data are rejected from unknown origins
- Each QR code accepts a limited number of reports per time window, to stop spam
- Private API responses are never cached (`Cache-Control: no-store`)

## Known Limitations

- **SMS on a Twilio trial account:** trial accounts only send to verified
  numbers and only accept Twilio's predefined templates, so owners receive a
  generic Twilio alert instead of ReachMe's message. Upgrading the Twilio
  account and removing `TWILIO_TRIAL_TEMPLATE` enables ReachMe's own text.
- **Email with Resend's test sender** (`onboarding@resend.dev`) can only
  deliver to the Resend account owner's address until a domain is verified.
- **Password reset** by email or text is not implemented yet.
