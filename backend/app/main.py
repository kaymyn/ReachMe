from fastapi import FastAPI, HTTPException

from app.database import get_connection

app = FastAPI(title="ReachMe API")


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

    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))