import logging
from collections.abc import Generator
from functools import lru_cache

from fastapi import HTTPException, status
from sqlalchemy import Engine, create_engine
from sqlalchemy.exc import InterfaceError, OperationalError
from sqlalchemy.orm import Session

from prepdesk.core.config import get_settings, require_database_url

logger = logging.getLogger(__name__)


@lru_cache
def get_engine() -> Engine:
    database_url = require_database_url(get_settings())
    return create_engine(database_url, pool_pre_ping=True)


def get_db_session() -> Generator[Session, None, None]:
    try:
        engine = get_engine()
    except RuntimeError as error:
        logger.error("Database configuration is unavailable: %s", error)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is not configured.",
        ) from error

    session = Session(engine)
    try:
        session.connection()
        yield session
    except (OperationalError, InterfaceError) as error:
        session.rollback()
        logger.exception("Database connectivity failed.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is unavailable.",
        ) from error
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
