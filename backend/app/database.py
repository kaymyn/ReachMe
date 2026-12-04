# database connection functions
from pathlib import Path
import os

import psycopg
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parents[2]
load_dotenv(ROOT_DIR / ".env")

# connect the backend to the postgresql database
# hosted deployments (e.g. Supabase) set DATABASE_URL; local development and
# the test suite use the separate POSTGRES_* variables
def get_connection():
    database_url = os.getenv("DATABASE_URL", "").strip()
    if database_url:
        # prepare_threshold=None keeps psycopg compatible with connection
        # poolers such as Supabase's pgbouncer
        return psycopg.connect(database_url, prepare_threshold=None)

    return psycopg.connect(
        host=os.getenv("POSTGRES_HOST", "localhost"),
        port=int(os.getenv("POSTGRES_PORT", "5432")),
        dbname=os.getenv("POSTGRES_DB"),
        user=os.getenv("POSTGRES_USER"),
        password=os.getenv("POSTGRES_PASSWORD"),
    )
