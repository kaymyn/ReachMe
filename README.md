# ReachMe

ReachMe is a project for reporting vehicle problems such as hit-and-runs, blocked vehicles, and vehicle break-ins.

## Current Project Status

Implemented:

- Public reporter flow: scan a vehicle QR code with the normal phone camera, pick an issue, add optional details or contact, and submit anonymously (no app or account needed)
- Vehicle owner accounts: create account, log in/out, register vehicles, notification preferences, SMS consent
- Owner dashboard, report notifications, report details, vehicle-scoped report history, QR code download/print/replace, account and vehicle settings
- Session-cookie authentication with ownership checks on every owner endpoint

- Owner alerts by email (Resend or Brevo HTTPS API) and SMS (Twilio). Each alert is stored as `sent`, `failed`, or `dry_run`; without provider keys it is a dry run (logged, not sent) and is never shown as delivered
- Demo mode (`DEMO_MODE=true`): owner pages open without logging in, as one demo owner with one demo vehicle

Not connected yet: password reset by email/text. SMS stays in dry run until a Twilio number is configured and `SMS_DRY_RUN=false`.

## Technologies

- Frontend: React/Vite
- Backend: Python/FastAPI
- Database: PostgreSQL
- Local database setup: Docker Compose
- Version control: Git/GitHub

## Required Software

Install:

- Git
- Python
- Docker Desktop
- Node.js 20 or newer (for the React frontend)

Docker Desktop must be running before starting the database.

## Download the Project

To download the current infrastructure branch:

```
git clone -b kaymyn-infrastructure https://github.com/kaymyn/ReachMe.git
cd ReachMe
```

If the infrastructure branch is merged into `main` later, use:

```
git clone https://github.com/kaymyn/ReachMe.git
cd ReachMe
```

## Important Folder Locations

The main project folder is:

```
ReachMe\
```

The backend folder is:

```
ReachMe\backend\
```

Run Docker commands from the main `ReachMe` folder.

Run Python commands from the `backend` folder.

## First-Time Setup

### 1. Create the local environment file

From the main `ReachMe` folder, run:

```
Copy-Item .env.example .env
```

The local `.env` file should contain:

```
POSTGRES_USER=reachme_user
POSTGRES_PASSWORD=reachme_dev_password
POSTGRES_DB=reachme
```

The `.env` file contains local database settings. Do not upload it to GitHub.

### 2. Start PostgreSQL

From the main `ReachMe` folder, run:

```
docker compose up -d
```

Check that the database is running:

```
docker ps
```

The container should be named:

```
reachme-db
```

### 3. Set up the Python backend

Move into the backend folder:

```
cd backend
```

Create a virtual environment:

```
py -m venv .venv
```

Activate it:

```
.\.venv\Scripts\Activate.ps1
```

Install the required packages:

```
pip install -r requirements.txt
```

The `requirements.txt` file contains:

```
fastapi
uvicorn[standard]
python-dotenv
psycopg[binary]
qrcode[pil]
```

### 4. Apply database migrations

`database/init.sql` only runs when the Docker volume is first created. Later
schema changes live in `database/migrations/` and are applied (safely, without
deleting data) with:

```
cd backend
.\.venv\Scripts\Activate.ps1
python -m app.migrate
```

### 5. Start the backend

Stay inside the `backend` folder and run:

```
python -m uvicorn app.main:app --reload
```

The backend will run at:

```
http://127.0.0.1:8000
```

### 6. Start the frontend

```
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. The Vite dev server serves the React pages
(including `/report/<qrCode>`) and forwards `/api/*` to FastAPI.

## Environment Variables

Root `.env` (see `.env.example`):

| Name | Purpose |
| --- | --- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Database credentials |
| `POSTGRES_HOST`, `POSTGRES_PORT` | Optional, default `localhost` / `5432` |
| `PUBLIC_APP_URL` | Base URL encoded into QR codes, e.g. `http://192.168.1.20:5173` or `https://reachme.example` |
| `COOKIE_SECURE` | `true` when served over HTTPS |
| `ALLOWED_ORIGINS` | Optional extra origins allowed to send owner requests |

Frontend (`frontend/.env.local`, optional, see `frontend/.env.example`):
`VITE_API_BASE_URL` (empty = same origin) and `REACHME_API_PROXY_TARGET`
(dev proxy target). Never put secrets in `VITE_*` variables; they are bundled
into the browser code.

## Demo Mode

Set `DEMO_MODE=true` on the backend. Visitors without a session are treated as
a single demo owner (created automatically on first use, flagged `is_demo`,
with one demo vehicle and an active QR code), so `/` opens the dashboard. The
login, registration and session code is unchanged and still works; a real
logged-in session always takes precedence. The demo owner has no password, so
nobody can log in as it. Reporter pages are public in every mode.

Demo notifications go to `DEMO_OWNER_EMAIL` / `DEMO_OWNER_PHONE`.

Anyone who opens the deployed site can see and change the demo owner's
dashboard and settings. Do not use real personal data for the demo owner
beyond an inbox you are happy to receive test alerts in.

## Notifications

Code: `backend/app/notifications/` (`config.py` env vars, `email.py`, `sms.py`,
`dispatcher.py`). A report is saved first; the owner's alert is sent afterwards
(FastAPI background task), so a provider outage never loses a report. Alerts
contain the category, vehicle name and a link to the report. Reporter contact
details are never put in an alert.

| Variable | Purpose |
| --- | --- |
| `EMAIL_PROVIDER` | `resend` (default) or `brevo` |
| `EMAIL_API_KEY` | Provider API key. Empty = dry run |
| `EMAIL_FROM`, `EMAIL_FROM_NAME` | Sender. Resend without your own domain: `onboarding@resend.dev`, which can only send to your Resend account's email |
| `EMAIL_DRY_RUN` | `true` to log instead of sending |
| `SMS_DRY_RUN` | Default `true`. Real texts need `false` plus the Twilio values |
| `SMS_PROVIDER` | `twilio` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Twilio credentials and sending number |
| `SMS_DEFAULT_COUNTRY_CODE` | Added to 10-digit numbers (default `1`) |

SMS needs a Twilio account with a phone number. A free trial can only text
phone numbers you have verified in Twilio, prefixes messages with a trial
notice, and US numbers also require A2P 10DLC registration. Sending to the
public requires upgrading the account (a payment method). Until then, leave
`SMS_DRY_RUN=true`.

## Deployment (free tiers)

- Database: **Supabase Free** PostgreSQL. Copy the **Session pooler**
  connection string (Render's free tier has no IPv6, and Supabase's direct
  connection is IPv6-only) and add `?sslmode=require`.
- Backend: **Render Free web service** from `render.yaml` (`plan: free`, no
  database). The start command runs `python -m app.migrate`, and the API runs
  the same migration again on startup (`RUN_MIGRATIONS_ON_STARTUP=true`), so
  tables are created even if the service's dashboard start command is only
  `uvicorn ...`. Migrations only create what is missing (`IF NOT EXISTS`,
  recorded in `schema_migrations`, one transaction, advisory lock). They
  never drop tables or delete rows.
- Frontend: **Vercel Hobby**, root directory `frontend` (`frontend/vercel.json`
  sends every path, including `/report/<token>`, to the React app).

Render (backend) environment:

```
DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
PUBLIC_APP_URL=https://reachme-ten.vercel.app
CORS_ORIGINS=https://reachme-ten.vercel.app
# optional, for Vercel preview/deployment URLs (replace <team>):
# CORS_ORIGIN_REGEX=^https://reachme-[a-z0-9-]+-<team>\.vercel\.app$
DEMO_MODE=true
DEMO_OWNER_EMAIL=<inbox that receives demo alerts>
COOKIE_SECURE=true
COOKIE_SAMESITE=none
EMAIL_PROVIDER=resend
EMAIL_API_KEY=<Resend API key>
EMAIL_FROM=onboarding@resend.dev
SMS_DRY_RUN=true
PYTHON_VERSION=3.12.10
```

Vercel (frontend) environment:

```
VITE_API_BASE_URL=https://<your-service>.onrender.com
```

`CORS_ORIGINS` accepts commas or spaces between origins and ignores quotes,
trailing slashes, paths and capitals. On startup the API logs
`CORS allowed origins: ...`. A preflight (`OPTIONS`) answered with `400`
means the browser's origin is not in that list.

QR codes encode `PUBLIC_APP_URL/report/<random token>`. Set `PUBLIC_APP_URL`
before printing codes. A code created with another address must be replaced.

## Testing a QR Code on a Physical Phone

A QR code that points to `localhost` or `127.0.0.1` cannot work on a phone,
because those addresses mean the phone itself. To test with a real phone on
the same Wi-Fi network:

1. Find the computer's LAN address (`ipconfig`, the Wi-Fi IPv4 address).
2. In `.env`, set `PUBLIC_APP_URL=http://<LAN-IP>:5173` and restart the backend.
3. Start the frontend on the network: `cd frontend` then `npm run dev:lan`.
   Allow Node.js through the Windows firewall for private networks if asked.
4. Log in, open **QR Code**, and choose **Replace QR Code** so a code with the
   new address is generated (existing codes keep their old address).
5. Scan the code with the phone's normal camera app.

For use outside your network, host the app over HTTPS and set
`PUBLIC_APP_URL` to that address.

## Production Routing

Serve the built frontend (`npm run build` → `frontend/dist`) and FastAPI from
the same origin behind a reverse proxy: `/api/*` → FastAPI, everything else →
`index.html` (single-page app). Printed QR codes open
`PUBLIC_APP_URL/report/<token>`, which the React app handles. The backend's own
`GET /report/<token>` redirects to that address, so older codes that encoded
the API server still work.

## Running Tests

Backend (uses a separate `reachme_test` database and never touches `reachme`):

```
docker exec reachme-db createdb -U reachme_user reachme_test
cd backend
pip install -r requirements-dev.txt
python -m pytest
```

Frontend unit tests, lint, and build:

```
cd frontend
npm test
npm run lint
npm run build
```

Browser end-to-end tests (Playwright driving the installed Microsoft Edge)
run against an isolated stack on the test database:

```
# terminal 1 (backend folder)
$env:POSTGRES_DB="reachme_test"; $env:PUBLIC_APP_URL="http://localhost:5174"
python -m uvicorn app.main:app --port 8001
# terminal 2 (frontend folder)
npm run build
$env:REACHME_API_PROXY_TARGET="http://127.0.0.1:8001"; npx vite preview --port 5174
# terminal 3 (frontend folder)
npm run test:e2e
```

## Test the Setup

Open these links in a browser.

Backend health check:

```
http://127.0.0.1:8000/api/health
```

Database connection check:

```
http://127.0.0.1:8000/api/db-health
```

FastAPI documentation:

```
http://127.0.0.1:8000/docs
```

## Project Structure

```
ReachMe/
├── backend/
│   ├── app/
│   │   ├── functions/
│   │   │   ├── common.py         shared: sessions, passwords, ownership checks
│   │   │   ├── qr_codes.py       QR tokens, lookup, image, replace/deactivate
│   │   │   ├── reporter.py       public QR info and report submission
│   │   │   ├── vehicle_owner.py  accounts, vehicles, reports, preferences
│   │   │   └── system_admin.py
│   │   ├── database.py
│   │   ├── migrate.py            applies database/migrations
│   │   └── main.py               HTTP routes only
│   ├── tests/                    pytest suite (reachme_test database)
│   ├── requirements.txt
│   └── requirements-dev.txt
├── database/
│   ├── init.sql
│   └── migrations/
├── frontend/
│   ├── src/
│   │   ├── api/client.js         typed API client
│   │   ├── auth/                 owner session context
│   │   ├── components/           heroes, cards, fields, navigation
│   │   ├── pages/reporter/       public report flow
│   │   ├── pages/owner/          owner screens
│   │   ├── assets/figma/         assets exported from the Figma file
│   │   └── styles/               design tokens and component styles
│   └── e2e/                      Playwright browser tests
├── docker-compose.yml
├── .env.example
└── README.md
```

## Functions Folder

The `functions` folder contains the individual functions based on the Functional Requirements document.

Use:

- `common.py` for functions shared by multiple roles
- `system_admin.py` for System Administrator functions
- `vehicle_owner.py` for Vehicle Owner functions
- `reporter.py` for Reporter functions

The `modules` folder is separate and is reserved for future routes or larger features.

## Function Format

Each unique Functional Requirement should become one reusable Python function.

Use this format:

```
# FR 00
# Get: Information
# Using: inputValue
# Return: outputValue
def function_name(inputValue):
    pass
```

The function should only use the values listed under `Using` and return the information listed under `Return`.

If the same task appears in multiple FRs, reuse the same function instead of creating duplicate functions.

For example, FR 01, FR 05, FR 08, and FR 23 can use:

```
def get_owner