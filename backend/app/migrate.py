# apply database migrations
# usage (from the backend folder): python -m app.migrate
# every migration is additive and idempotent; applied files are recorded
from app.database import ROOT_DIR, get_connection

MIGRATIONS_DIR = ROOT_DIR / "database" / "migrations"
INIT_SQL = ROOT_DIR / "database" / "init.sql"


def apply_migrations(verbose: bool = True):
    applied_now = []

    with get_connection() as connection:
        with connection.cursor() as cursor:
            # a brand-new hosted database (e.g. Supabase) has no base tables yet;
            # docker runs init.sql automatically, hosted databases do not.
            # existing databases are never touched by this step.
            cursor.execute("SELECT to_regclass('public.owners');")
            if cursor.fetchone()[0] is None:
                cursor.execute(INIT_SQL.read_text(encoding="utf-8"))
                applied_now.append(INIT_SQL.name)

            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS schema_migrations (
                    filename TEXT PRIMARY KEY,
                    applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );
                """
            )
            cursor.execute("SELECT filename FROM schema_migrations;")
            already_applied = {row[0] for row in cursor.fetchall()}

            for path in sorted(MIGRATIONS_DIR.glob("*.sql")):
                if path.name in already_applied:
                    continue

                cursor.execute(path.read_text(encoding="utf-8"))
                cursor.execute(
                    "INSERT INTO schema_migrations (filename) VALUES (%s);",
                    (path.name,),
                )
                applied_now.append(path.name)

        connection.commit()

    if verbose:
        if applied_now:
            print("Applied:", ", ".join(applied_now))
        else:
            print("Database is up to date.")

    return applied_now


if __name__ == "__main__":
    apply_migrations()
