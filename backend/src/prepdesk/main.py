from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect, text
from sqlalchemy.exc import SQLAlchemyError

from prepdesk.api.v1.router import api_router
from prepdesk.core.config import get_settings, validate_runtime_settings
from prepdesk.db.session import get_engine

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    validate_runtime_settings(settings)
    try:
        with get_engine().connect() as connection:
            connection.execute(text("SELECT 1"))
            if not inspect(connection).has_table("users"):
                logger.warning("Database schema is not initialized yet. Run `alembic upgrade head`.")
    except SQLAlchemyError as error:
        logger.warning("Database readiness check failed during startup: %s", error)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        description="Hindi-first examination preparation platform API.",
        lifespan=lifespan,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    application.include_router(api_router, prefix=settings.api_v1_prefix)
    return application


app = create_app()
