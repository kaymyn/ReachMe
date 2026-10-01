# ReachMe

ReachMe is a project for reporting vehicle problems such as hit-and-runs, blocked vehicles, and vehicle break-ins.

## Current Project Status

This branch contains the initial project setup:

- Python/FastAPI backend setup
- PostgreSQL database setup
- Docker Compose configuration
- Database connection
- FR-based function placeholders
- Project documentation

The actual vehicle, QR-code, report, and notification features have not been implemented yet.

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
```

### 4. Start the backend

Stay inside the `backend` folder and run:

```
python -m uvicorn app.main:app --reload
```

The backend will run at:

```
http://127.0.0.1:8000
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
│   │   │   ├── __init__.py
│   │   │   ├── common.py
│   │   │   ├── system_admin.py
│   │   │   ├── vehicle_owner.py
│   │   │   └── reporter.py
│   │   ├── modules/
│   │   │   └── __init__.py
│   │   ├── database.py
│   │   └── main.py
│   └── requirements.txt
├── database/
│   └── init.sql
├── docker-compose.yml
├── .env.example
├── .gitignore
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