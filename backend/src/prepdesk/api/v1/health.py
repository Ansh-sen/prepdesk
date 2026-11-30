from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import inspect, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from prepdesk.db.session import get_db_session

router = APIRouter(tags=["health"])


@router.get("/health", summary="Check API and database health")
def health_check(
    session: Annotated[Session, Depends(get_db_session)],
) -> dict[str, str]:
    try:
        connection = session.connection()
        connection.execute(text("SELECT 1"))
        if not inspect(connection).has_table("users"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Database schema is not initialized. Run alembic upgrade head.",
            )
    except HTTPException:
        raise
    except SQLAlchemyError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is unavailable.",
        ) from error
    return {"status": "ok", "database": "ok"}
