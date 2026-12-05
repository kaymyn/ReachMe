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
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Local Setup](#local-setup)
- [Configuration](#configuration)
- [Notifications](#notifications)
- [Demo Mode](#demo-mode)
- [Testing](#testing)
- [Deployment](#deployment)
- [Security and Privacy](#security-and-privacy)
- [Notes](#notes)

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
│   │   │   ├── reporter.py        public QR info and report submission
│   │   │   ├── system_admin.py    QR generation, abuse limits, and record keeping
│   │   │   └── vehicle_owner.py   accounts, vehicles, reports, preferences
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

Prerequisites: Git, Python 3.12, Node.js 20+, and Docker Desktop (running).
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

On the live app:

- **Try the demo:** open https://reachme-ten.vercel.app; the demo dashboard
  opens with no login.
- **Create your own account:** in the demo, go to **Settings → Log Out**, then
  choose **Create an Account** on the login page.
- **Return to the demo:** log out of your account, then reload the page.

The frontend and API are on different domains, so a real login uses a
cross-site cookie. Browsers that block these by default (such as Safari) may
keep showing the demo; use Chrome or Edge.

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

## Notes

- **SMS on a Twilio trial account:** trial accounts only send to verified
  numbers and only accept Twilio's predefined templates, so owners receive a
  generic Twilio alert. With a paid Twilio account, remove
  `TWILIO_TRIAL_TEMPLATE` and ReachMe sends its own message.
- **Email with Resend's test sender** (`onboarding@resend.dev`) delivers only
  to the Resend account owner's address; verify a sending domain to email any
  owner.
