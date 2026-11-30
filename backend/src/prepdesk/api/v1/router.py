from fastapi import APIRouter

from prepdesk.api.v1.admin import router as admin_router
from prepdesk.api.v1.auth import router as auth_router
from prepdesk.api.v1.documents import router as documents_router
from prepdesk.api.v1.exams import router as exams_router
from prepdesk.api.v1.health import router as health_router
from prepdesk.api.v1.institute import router as institute_router
from prepdesk.api.v1.practice import router as practice_router
from prepdesk.api.v1.users import router as users_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(auth_router)
api_router.include_router(users_router)
api_router.include_router(admin_router)
api_router.include_router(documents_router)
api_router.include_router(practice_router)
api_router.include_router(exams_router)
api_router.include_router(institute_router)
