# apply database migrations
# usage (from the backend folder): python -m app.migrate
# also runs automatically when the API starts (see app.main), so a hosted
# database gets its tables even if the platform's start command skips this.
#
# safe to run any number of times, from several processes at once:
#   - init.sql only uses CREATE ... IF NOT EXISTS
#   - every migration file is additive and recorded in schema_migrations
#   - an advisory lock makes concurrent runs wait instead of racing
#   - everything runs in one transaction: a failure changes nothing
# nothing here drops tables; the only rows ever deleted are the practice
# test-case account removed by 005_remove_practice_test_case_account.sql.
import logging

from app.database import ROOT_DIR, get_connection

MIGRATIONS_DIR = ROOT_DIR / "database" / "migrations"
INIT_SQL = ROOT_DIR / "database" / "init.sql"
_MIGRATION_LOCK = 7_310_424

logger = logging.getLogger("reachme.migrate")


def apply_migrations(verbose: bool = True):
    applied_now = []

    with get_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(%s);", (_MIGRATION_LOCK,))

            # base tables: docker runs init.sql on a new volume, hosted
            # databases (e.g. Supabase) do not; IF NOT EXISTS leaves
            # existing tables and their data untouched
            cursor.execute("SELECT to_regclass('public.owners');")
            created_base = cursor.fetchone()[0] is None
            cursor.execute(INIT_SQL.read_text(encoding="utf-8"))
            if created_base:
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

    message = f"Applied: {', '.join(applied_now)}" if applied_now else "Database is up to date."
    logger.info(message)
    if verbose:
        print(message, flush=True)

    return applied_now


if __name__ == "__main__":
    apply_migrations()
