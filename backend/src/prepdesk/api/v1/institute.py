import uuid
from decimal import Decimal

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from prepdesk.api.v1.documents import (
    _document_summary_payload,
    _job_payload,
    _parse_uuid,
    bulk_verify_paper_questions,
    classify_paper_topics_impl,
    complete_paper_review_impl,
    create_uploaded_paper,
    delete_paper_record_impl,
    list_paper_questions_impl,
    read_paper_asset_bytes,
    read_paper_pdf_bytes,
    retry_paper_processing_impl,
    update_paper_answer_key_impl,
    update_paper_question_impl,
    update_question_topic_impl,
)
from prepdesk.api.v1.exams import build_test_config_dict
from prepdesk.api.v1.practice import _get_eligible_questions
from prepdesk.api.v1.schemas import (
    BulkAnswerKeyUpdateRequest,
    BulkVerifyQuestionsRequest,
    BulkVerifyTopicsRequest,
    CreateInstituteExamRequest,
    QuestionReviewUpdateRequest,
    ReviewCompleteRequest,
    TopicReviewUpdateRequest,
)
from prepdesk.core.config import get_settings
from prepdesk.core.security import get_user_role_codes, require_roles
from prepdesk.db.session import get_db_session
from prepdesk.documents.storage import DocumentUploadError, PrivateDocumentStorage, validate_pdf_upload
from prepdesk.models.assessment import Attempt, Test, TestQuestion
from prepdesk.models.content import ProcessingJob, Question, QuestionPaper
from prepdesk.models.identity import Institution, Role, RoleAssignment, User

router = APIRouter(prefix="/institute", tags=["institute"])

INSTITUTE_STAFF_ROLES = ("TEACHER", "INSTITUTE_ADMIN", "INSTITUTION_ADMIN", "SUPER_ADMIN")


def _get_user_institutions(session: Session, user: User) -> list[dict]:
    rows = session.execute(
        select(Institution, Role.code)
        .join(RoleAssignment, RoleAssignment.institution_id == Institution.id)
        .join(Role, Role.id == RoleAssignment.role_id)
        .where(
            RoleAssignment.user_id == user.id,
            RoleAssignment.is_active.is_(True),
            Institution.is_active.is_(True),
        )
        .order_by(Institution.name.asc())
    ).all()
    if rows:
        return [{"institution": inst, "role": str(role_code).upper()} for inst, role_code in rows]

    # Super admin without explicit institution membership can view active institutions if present
    codes = get_user_role_codes(session, user)
    if "SUPER_ADMIN" in codes:
        all_insts = session.scalars(select(Institution).where(Institution.is_active.is_(True)).order_by(Institution.name.asc())).all()
        return [{"institution": inst, "role": "SUPER_ADMIN"} for inst in all_insts]
    return []


def _resolve_active_institution(
    session: Session,
    user: User,
    requested_institution_id: str | None = None,
) -> Institution:
    memberships = _get_user_institutions(session, user)
    if not memberships:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No active institute membership is assigned to this account.",
        )

    if requested_institution_id:
        req_uuid = _parse_uuid(requested_institution_id, "Institution")
        for m in memberships:
            if m["institution"].id == req_uuid:
                return m["institution"]
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied for the requested institution.",
        )

    return memberships[0]["institution"]


def _get_institute_paper(
    session: Session,
    user: User,
    document_id: str,
    requested_institution_id: str | None = None,
) -> QuestionPaper:
    paper_id = _parse_uuid(document_id, "Document")
    memberships = _get_user_institutions(session, user)
    allowed_ids = {m["institution"].id for m in memberships}
    if not allowed_ids:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No institute access.")

    if requested_institution_id:
        req_uuid = _parse_uuid(requested_institution_id, "Institution")
        if req_uuid not in allowed_ids:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied for institution.")
        allowed_ids = {req_uuid}

    paper = session.get(QuestionPaper, paper_id)
    if paper is None or paper.institution_id is None or paper.institution_id not in allowed_ids:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institute document not found.")
    return paper


@router.get("/context")
def get_institute_context(
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    memberships = _get_user_institutions(session, user)
    return {
        "institutions": [
            {
                "id": str(m["institution"].id),
                "name": m["institution"].name,
                "slug": m["institution"].slug,
                "role": m["role"],
            }
            for m in memberships
        ]
    }


@router.post("/documents/upload", status_code=status.HTTP_201_CREATED)
async def upload_institute_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    title: str | None = Form(default=None),
    exam_name: str | None = Form(default=None),
    exam_year: int | None = Form(default=None),
    institution_id: str | None = Form(default=None),
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    inst = _resolve_active_institution(session, user, institution_id or x_institution_id)
    settings = get_settings()
    raw_bytes = await file.read()
    try:
        validated = validate_pdf_upload(
            raw_bytes,
            filename=file.filename,
            content_type=file.content_type,
            settings=settings,
        )
    except DocumentUploadError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(error)) from error
    finally:
        await file.close()

    paper_id = uuid.uuid4()
    storage = PrivateDocumentStorage(settings.storage_dir)
    storage_key = storage.save_pdf(paper_id, validated.content)
    return create_uploaded_paper(
        session,
        validated=validated,
        storage=storage,
        paper_id=paper_id,
        storage_key=storage_key,
        uploaded_by_user_id=user.id,
        owner_user_id=None,
        institution_id=inst.id,
        title=title,
        exam_name=exam_name,
        exam_year=exam_year,
        background_tasks=background_tasks,
        processing_mode=settings.processing_mode,
    )


@router.get("/documents")
def list_institute_documents(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    inst = _resolve_active_institution(session, user, x_institution_id)
    total = (
        session.scalar(select(func.count(QuestionPaper.id)).where(QuestionPaper.institution_id == inst.id))
        or 0
    )
    papers = session.scalars(
        select(QuestionPaper)
        .where(QuestionPaper.institution_id == inst.id)
        .order_by(QuestionPaper.uploaded_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {
        "institution_id": str(inst.id),
        "institution_name": inst.name,
        "total": total,
        "limit": limit,
        "offset": offset,
        "items": [_document_summary_payload(session, paper) for paper in papers],
    }


@router.get("/documents/{document_id}")
def get_institute_document(
    document_id: str,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    return _document_summary_payload(session, paper)


@router.get("/documents/{document_id}/processing-status")
def get_institute_processing_status(
    document_id: str,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    latest_job = session.scalar(
        select(ProcessingJob)
        .where(ProcessingJob.paper_id == paper.id)
        .order_by(ProcessingJob.created_at.desc())
        .limit(1)
    )
    return {
        "document_id": str(paper.id),
        "document_status": paper.status,
        "page_count": paper.page_count,
        "job": _job_payload(latest_job),
    }


@router.get("/documents/{document_id}/questions")
def list_institute_questions(
    document_id: str,
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    return list_paper_questions_impl(
        session,
        paper,
        limit=limit,
        offset=offset,
        asset_prefix="/api/v1/institute/documents",
    )


@router.patch("/documents/{document_id}/questions/{question_id}")
def update_institute_question(
    document_id: str,
    question_id: str,
    payload: QuestionReviewUpdateRequest,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    return update_paper_question_impl(
        session,
        paper,
        question_id,
        payload,
        asset_prefix="/api/v1/institute/documents",
    )


@router.patch("/documents/{document_id}/answer-key")
def update_institute_answer_key(
    document_id: str,
    payload: BulkAnswerKeyUpdateRequest,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    return update_paper_answer_key_impl(session, paper, payload)


@router.post("/documents/{document_id}/questions/bulk-verify")
def bulk_verify_institute_questions(
    document_id: str,
    payload: BulkVerifyQuestionsRequest,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    return bulk_verify_paper_questions(session, paper, payload)


@router.post("/documents/{document_id}/review/complete")
def complete_institute_review(
    document_id: str,
    payload: ReviewCompleteRequest | None = None,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    return complete_paper_review_impl(session, paper, payload or ReviewCompleteRequest())


@router.post("/documents/{document_id}/retry-processing")
def retry_institute_processing(
    document_id: str,
    background_tasks: BackgroundTasks,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    return retry_paper_processing_impl(session, paper, background_tasks)


@router.delete("/documents/{document_id}", status_code=status.HTTP_200_OK)
def delete_institute_document(
    document_id: str,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    return delete_paper_record_impl(session, paper)


@router.get("/documents/{document_id}/assets/{asset_id}")
def get_institute_asset(
    document_id: str,
    asset_id: str,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    return read_paper_asset_bytes(paper, asset_id)


@router.get("/documents/{document_id}/file")
def get_institute_file(
    document_id: str,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    return read_paper_pdf_bytes(paper)


@router.post("/documents/{document_id}/classify-topics")
def classify_institute_topics(
    document_id: str,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    return classify_paper_topics_impl(session, paper)


@router.post("/documents/{document_id}/classify-topics/bulk-verify")
def bulk_verify_institute_topics(
    document_id: str,
    payload: BulkVerifyTopicsRequest | None = None,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    from prepdesk.api.v1.documents import bulk_verify_question_topics_impl

    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    req = payload or BulkVerifyTopicsRequest()
    return bulk_verify_question_topics_impl(
        session,
        paper,
        min_confidence=req.min_confidence,
        question_ids=req.question_ids,
        method="teacher_verified",
    )


@router.patch("/documents/{document_id}/questions/{question_id}/topic")
def update_institute_question_topic(
    document_id: str,
    question_id: str,
    payload: TopicReviewUpdateRequest,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, document_id, x_institution_id)
    return update_question_topic_impl(
        session,
        paper,
        question_id,
        payload,
        asset_prefix="/api/v1/institute/documents",
        verification_method="teacher_verified",
    )


@router.get("/exams")
def list_institute_exams(
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    inst = _resolve_active_institution(session, user, x_institution_id)
    tests = session.scalars(
        select(Test)
        .where(Test.institution_id == inst.id)
        .options(selectinload(Test.question_links))
        .order_by(Test.created_at.desc())
    ).all()
    return {
        "institution_id": str(inst.id),
        "items": [
            {
                "id": str(t.id),
                "title": t.title,
                "description": t.description,
                "question_paper_id": str(t.question_paper_id) if t.question_paper_id else None,
                "questions_count": len(t.question_links),
                "duration_seconds": t.duration_seconds,
                "correct_marks": float(t.correct_marks),
                "wrong_penalty": float(t.wrong_penalty),
                "exam_mode_config": t.exam_mode_config_json or {},
                "created_at": t.created_at,
            }
            for t in tests
        ],
    }


@router.post("/exams", status_code=status.HTTP_201_CREATED)
def create_institute_exam(
    payload: CreateInstituteExamRequest,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    paper = _get_institute_paper(session, user, str(payload.question_paper_id), x_institution_id)
    eligible = _get_eligible_questions(session, paper)
    duration_min = payload.duration_minutes if payload.duration_minutes is not None else max(15, len(eligible))
    test = build_test_config_dict(
        paper=paper,
        eligible_questions=eligible,
        title=payload.title,
        description=payload.description,
        duration_minutes=duration_min,
        question_count=payload.question_count,
        correct_marks=payload.correct_marks,
        wrong_penalty=payload.wrong_penalty,
        unanswered_marks=payload.unanswered_marks,
        section_marking=payload.section_marking,
        randomize_questions=payload.randomize_questions,
        allow_unkeyed_questions=payload.allow_unkeyed_questions,
        instructions_text=payload.instructions_text,
        available_from=payload.available_from,
        available_until=payload.available_until,
        integrity_policy=payload.integrity_policy.model_dump() if payload.integrity_policy else None,
        owner_user_id=None,
        institution_id=paper.institution_id,
        created_by_user_id=user.id,
        session=session,
    )
    session.commit()
    return {
        "id": str(test.id),
        "title": test.title,
        "institution_id": str(test.institution_id),
        "question_paper_id": str(test.question_paper_id),
        "questions_count": payload.question_count if payload.question_count is not None else len(eligible),
        "duration_seconds": test.duration_seconds,
        "correct_marks": float(test.correct_marks),
        "wrong_penalty": float(test.wrong_penalty),
        "exam_mode_config": test.exam_mode_config_json or {},
    }


@router.get("/exams/{test_id}/results")
def get_institute_exam_results(
    test_id: str,
    x_institution_id: str | None = Header(default=None, alias="X-Institution-Id"),
    user: User = Depends(require_roles(*INSTITUTE_STAFF_ROLES)),
    session: Session = Depends(get_db_session),
):
    inst = _resolve_active_institution(session, user, x_institution_id)
    test_uuid = _parse_uuid(test_id, "Exam")
    test = session.get(Test, test_uuid)
    if test is None or test.institution_id != inst.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institute exam not found.")

    attempts = session.scalars(
        select(Attempt)
        .where(Attempt.test_id == test.id, Attempt.mode == "exam", Attempt.status.in_(["submitted", "expired"]))
        .options(selectinload(Attempt.user))
        .order_by(Attempt.submitted_at.desc())
    ).all()
    return {
        "test_id": str(test.id),
        "title": test.title,
        "institution_id": str(inst.id),
        "attempts_count": len(attempts),
        "results": [
            {
                "attempt_id": str(a.id),
                "student_id": str(a.user_id),
                "student_name": a.user.profile.display_name if a.user and a.user.profile else None,
                "status": a.status,
                "submission_reason": a.submission_reason,
                "score": float(a.score) if a.score is not None else None,
                "correct_count": a.correct_count,
                "wrong_count": a.wrong_count,
                "skipped_count": a.skipped_count,
                "submitted_at": a.submitted_at,
            }
            for a in attempts
        ],
    }
