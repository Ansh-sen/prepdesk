from datetime import UTC, datetime
import uuid

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)
from sqlalchemy import func, select
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload, sessionmaker

from prepdesk.api.v1.schemas import (
    BulkAnswerKeyUpdateRequest,
    BulkVerifyQuestionsRequest,
    BulkVerifyTopicsRequest,
    QuestionReviewUpdateRequest,
    ReviewCompleteRequest,
    TopicReviewUpdateRequest,
)
from prepdesk.core.config import get_settings
from prepdesk.core.security import get_current_user
from prepdesk.db.session import get_db_session
from prepdesk.documents.pdf_extractor import analyze_hindi_text_quality
from prepdesk.documents.pipeline import DocumentPipelineService
from prepdesk.documents.question_parser import label_to_option_index
from prepdesk.documents.storage import DocumentUploadError, PrivateDocumentStorage, validate_pdf_upload
from prepdesk.documents.topic_classifier import classify_question_topic, sync_verified_question_topic
from prepdesk.documents.validator import BLOCKING_BULK_WARNINGS
from prepdesk.models.assessment import AttemptAnswer, TestQuestion
from prepdesk.models.content import ProcessingJob, Question, QuestionOption, QuestionPaper
from prepdesk.models.identity import User

router = APIRouter(prefix="/documents", tags=["documents"])


def _run_inline_job(bind: Engine, job_id: uuid.UUID) -> None:
    settings = get_settings()
    pipeline = DocumentPipelineService(settings)
    factory = sessionmaker(bind=bind)
    pipeline.process_job(factory, job_id, engine=bind)


def _parse_uuid(raw_id: str, label: str = "Document") -> uuid.UUID:
    try:
        return uuid.UUID(raw_id)
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{label} not found.") from error


def _get_owned_paper(session: Session, user: User, document_id: str) -> QuestionPaper:
    paper_id = _parse_uuid(document_id, "Document")
    paper = session.get(QuestionPaper, paper_id)
    if paper is None or paper.owner_user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    return paper


def _job_payload(job: ProcessingJob | None) -> dict | None:
    if job is None:
        return None
    return {
        "id": str(job.id),
        "paper_id": str(job.paper_id),
        "status": job.status,
        "current_stage": job.current_stage,
        "total_pages": job.total_pages,
        "processed_pages": job.processed_pages,
        "ocr_pages_count": job.ocr_pages_count,
        "retry_count": job.retry_count,
        "extractor_version": job.extractor_version,
        "error_code": job.error_code,
        "safe_error_message": job.safe_error_message,
        "stage_details": job.stage_details_json or {},
        "started_at": job.started_at,
        "completed_at": job.completed_at,
        "created_at": job.created_at,
        "updated_at": job.updated_at,
    }


def _document_summary_payload(session: Session, paper: QuestionPaper, latest_job: ProcessingJob | None = None) -> dict:
    if latest_job is None:
        latest_job = session.scalar(
            select(ProcessingJob)
            .where(ProcessingJob.paper_id == paper.id)
            .order_by(ProcessingJob.created_at.desc())
            .limit(1)
        )
    q_count = session.scalar(select(func.count(Question.id)).where(Question.paper_id == paper.id)) or 0
    needs_review_count = (
        session.scalar(
            select(func.count(Question.id)).where(
                Question.paper_id == paper.id,
                Question.verification_status.in_(["needs_review", "failed"]),
            )
        )
        or 0
    )
    verified_count = (
        session.scalar(
            select(func.count(Question.id)).where(
                Question.paper_id == paper.id,
                Question.answer_status == "verified",
            )
        )
        or 0
    )
    return {
        "id": str(paper.id),
        "title": paper.title,
        "original_filename": paper.original_filename,
        "file_size_bytes": paper.file_size_bytes,
        "mime_type": paper.mime_type,
        "page_count": paper.page_count,
        "status": paper.status,
        "exam_name": paper.exam_name,
        "exam_year": paper.exam_year,
        "instructions_text": paper.instructions_text,
        "marking_scheme": paper.marking_scheme_json,
        "metadata": paper.document_metadata_json or {},
        "questions_count": q_count,
        "needs_review_count": needs_review_count,
        "verified_answers_count": verified_count,
        "uploaded_at": paper.uploaded_at,
        "review_completed_at": paper.review_completed_at,
        "latest_job": _job_payload(latest_job),
    }


def _question_payload(paper_id: uuid.UUID, q: Question, asset_prefix: str = "/api/v1/documents") -> dict:
    image_refs = []
    for ref in q.source_image_refs_json or []:
        asset_id = ref.get("asset_id")
        if asset_id:
            image_refs.append(
                {
                    "asset_id": asset_id,
                    "page": ref.get("page"),
                    "bbox": ref.get("bbox"),
                    "kind": ref.get("kind", "diagram"),
                    "url": f"{asset_prefix}/{paper_id}/assets/{asset_id}",
                }
            )
    return {
        "id": str(q.id),
        "paper_id": str(q.paper_id),
        "order_index": q.order_index,
        "source_question_number": q.source_question_number,
        "source_question_label": q.source_question_label,
        "section_name": q.section_name,
        "subject_name": q.subject_name,
        "page_start": q.page_start,
        "page_end": q.page_end,
        "question_hi": q.question_hi,
        "question_en": q.question_en,
        "explanation_hi": q.explanation_hi,
        "explanation_en": q.explanation_en,
        "language": q.language,
        "question_type": q.question_type,
        "verification_status": q.verification_status,
        "answer_status": q.answer_status,
        "verified_option_number": q.verified_option_number,
        "candidate_option_number": q.candidate_option_number,
        "candidate_answer_label": q.candidate_answer_label,
        "answer_source": q.answer_source,
        "answer_source_page": q.answer_source_page,
        "extraction_confidence": q.extraction_confidence,
        "option_confidence": q.option_confidence,
        "answer_key_confidence": q.answer_key_confidence,
        "answer_match_confidence": q.answer_match_confidence,
        "ocr_used": q.ocr_used,
        "warnings": q.warnings_json or [],
        "source_images": image_refs,
        "passage_id": q.passage_id,
        "passage_text": q.passage_text,
        "difficulty": q.difficulty,
        "topic_metadata": q.topic_metadata_json,
        "raw_extracted": q.raw_extracted_json,
        "options": [
            {
                "id": str(opt.id),
                "option_number": opt.option_number,
                "option_label": opt.option_label,
                "text_hi": opt.text_hi,
                "text_en": opt.text_en,
                "raw_text": opt.raw_text,
            }
            for opt in q.options
        ],
    }


def _evaluate_bulk_eligibility(
    q: Question,
    *,
    action: str,
    min_confidence: float | None,
    only_with_matched_answer: bool,
    only_no_warnings: bool,
) -> tuple[bool, int | None, list[str]]:
    """Server-side validation determining whether a question is safe for bulk approval."""
    reasons: list[str] = []
    warnings = list(q.warnings_json or [])

    has_text = bool((q.question_hi or "").strip() or (q.question_en or "").strip() or q.source_image_refs_json)
    if not has_text:
        reasons.append("missing_question_text")

    if len(q.options) == 0:
        reasons.append("missing_options")
    elif len(q.options) < 2:
        reasons.append("insufficient_options")

    suspicious_flags = {
        "suspicious_hindi_ocr",
        "suspicious_hindi_encoding",
        "ocr_engine_unavailable",
        "ocr_failed",
        "ocr_low_confidence",
        "ocr_fallback_english_only",
    }
    for flag in warnings:
        if flag in suspicious_flags and flag not in reasons:
            reasons.append(flag)

    stem_text = "\n".join(part for part in (q.question_hi, q.question_en) if part)
    stem_quality = analyze_hindi_text_quality(stem_text)
    opt_legacy_hits = sum(
        analyze_hindi_text_quality("\n".join(part for part in (opt.text_hi, opt.text_en, opt.raw_text) if part))["legacy_signature_hits"]
        for opt in q.options
    )
    if (stem_quality["legacy_signature_hits"] >= 1 or opt_legacy_hits >= 1) and stem_quality["devanagari_chars"] < 5:
        if "suspicious_hindi_ocr" not in reasons:
            reasons.append("suspicious_hindi_ocr")
    if stem_quality["replacement_chars"] >= 2 and "suspicious_hindi_ocr" not in reasons:
        reasons.append("suspicious_hindi_ocr")

    if only_no_warnings and len(warnings) > 0:
        reasons.append("has_warnings")

    effective_option: int | None = None
    if action == "verify_matched":
        if q.answer_source == "ambiguous" or "ambiguous_answer_match" in warnings:
            reasons.append("ambiguous_answer_match")
        if "invalid_answer_label" in warnings:
            reasons.append("invalid_answer_label")
        if "answer_option_out_of_range" in warnings:
            reasons.append("answer_option_out_of_range")
        if "duplicate_question_number" in warnings:
            reasons.append("duplicate_question_number")
        if "incomplete_options" in warnings:
            reasons.append("incomplete_options")

        if q.answer_status == "verified" and q.verified_option_number is not None:
            effective_option = q.verified_option_number
        elif q.answer_source not in {"missing", "ambiguous"} and q.candidate_option_number is not None:
            effective_option = q.candidate_option_number
        else:
            reasons.append("missing_answer_key")

        opt_nums = {opt.option_number for opt in q.options}
        if effective_option is not None and opt_nums and effective_option not in opt_nums:
            if "answer_option_out_of_range" not in reasons:
                reasons.append("answer_option_out_of_range")

        if only_with_matched_answer and effective_option is None and "missing_answer_key" not in reasons:
            reasons.append("missing_answer_key")

        for flag in warnings:
            if flag in BLOCKING_BULK_WARNINGS and flag not in reasons:
                reasons.append(flag)

        if min_confidence is not None:
            confs = [
                c
                for c in (q.extraction_confidence, q.option_confidence, q.answer_match_confidence)
                if c is not None
            ]
            if not confs or min(confs) < min_confidence:
                reasons.append("below_confidence_threshold")
    else:
        # action == "mark_no_key": allow missing answer key, still enforce text/options/Hindi safety and confidence
        if min_confidence is not None:
            confs = [c for c in (q.extraction_confidence, q.option_confidence) if c is not None]
            if not confs or min(confs) < min_confidence:
                reasons.append("below_confidence_threshold")

    deduped = list(dict.fromkeys(reasons))
    return len(deduped) == 0, effective_option, deduped


def bulk_verify_paper_questions(
    session: Session,
    paper: QuestionPaper,
    payload: BulkVerifyQuestionsRequest,
) -> dict:
    """Safely bulk-verify eligible questions on a paper while reporting skipped items and reasons."""
    questions = session.scalars(
        select(Question)
        .where(Question.paper_id == paper.id)
        .options(selectinload(Question.options))
        .order_by(Question.order_index.asc())
    ).all()

    selected_id_set = set(payload.question_ids) if payload.question_ids else None
    status_filter_set = set(payload.status_filter) if payload.status_filter else None

    targets: list[Question] = []
    for q in questions:
        if selected_id_set is not None and q.id not in selected_id_set:
            continue
        if status_filter_set is not None and q.verification_status not in status_filter_set and q.answer_status not in status_filter_set:
            continue
        if payload.only_with_matched_answer and q.candidate_option_number is None and q.verified_option_number is None:
            continue
        targets.append(q)

    verified_ids: list[str] = []
    skipped_items: list[dict] = []

    for q in targets:
        ok, effective_option, reasons = _evaluate_bulk_eligibility(
            q,
            action=payload.action,
            min_confidence=payload.min_confidence,
            only_with_matched_answer=payload.only_with_matched_answer,
            only_no_warnings=payload.only_no_warnings,
        )
        if not ok:
            skipped_items.append(
                {
                    "question_id": str(q.id),
                    "order_index": q.order_index,
                    "source_question_number": q.source_question_number,
                    "reasons": reasons,
                }
            )
            continue

        if payload.action == "verify_matched":
            q.answer_status = "verified"
            q.verified_option_number = effective_option
        else:
            q.answer_status = "no_key"
            q.verified_option_number = None
            q.answer_source = "missing"

        q.verification_status = "verified"
        q.warnings_json = [
            w
            for w in (q.warnings_json or [])
            if w
            not in {
                "missing_answer_key",
                "question_answer_count_mismatch",
            }
        ]
        verified_ids.append(str(q.id))

    session.flush()
    remaining_needs_review = (
        session.scalar(
            select(func.count(Question.id)).where(
                Question.paper_id == paper.id,
                Question.verification_status.in_(["needs_review", "failed"]),
            )
        )
        or 0
    )
    if questions and remaining_needs_review == 0 and paper.status in {"needs_review", "review_required"}:
        paper.status = "verified"

    session.commit()
    summary = _document_summary_payload(session, paper)
    return {
        "document_id": str(paper.id),
        "action": payload.action,
        "requested_count": len(targets),
        "verified_count": len(verified_ids),
        "skipped_count": len(skipped_items),
        "verified_ids": verified_ids,
        "skipped_items": skipped_items,
        "needs_review_count": summary["needs_review_count"],
        "verified_answers_count": summary["verified_answers_count"],
        "document_status": summary["status"],
    }


def create_uploaded_paper(
    session: Session,
    *,
    validated,
    storage: PrivateDocumentStorage,
    paper_id: uuid.UUID,
    storage_key: str,
    uploaded_by_user_id: uuid.UUID,
    owner_user_id: uuid.UUID | None,
    institution_id: uuid.UUID | None,
    title: str | None,
    exam_name: str | None,
    exam_year: int | None,
    background_tasks: BackgroundTasks,
    processing_mode: str,
) -> dict:
    derived_title = (title or "").strip() or validated.filename.rsplit(".", 1)[0]
    paper = QuestionPaper(
        id=paper_id,
        owner_user_id=owner_user_id,
        institution_id=institution_id,
        uploaded_by_user_id=uploaded_by_user_id,
        title=derived_title[:240],
        original_filename=validated.filename,
        storage_key=storage_key,
        sha256=validated.sha256,
        page_count=validated.page_count,
        status="uploaded",
        file_size_bytes=validated.size_bytes,
        mime_type=validated.mime_type,
        exam_name=exam_name.strip()[:200] if exam_name and exam_name.strip() else None,
        exam_year=exam_year,
    )
    job = ProcessingJob(
        paper_id=paper.id,
        status="queued",
        current_stage="queued",
        total_pages=validated.page_count,
        processed_pages=0,
        ocr_pages_count=0,
    )
    try:
        session.add(paper)
        session.flush()
        session.add(job)
        session.commit()
    except Exception:
        session.rollback()
        storage.delete_document_dir(paper_id)
        raise

    if processing_mode == "inline":
        background_tasks.add_task(_run_inline_job, session.get_bind(), job.id)

    return _document_summary_payload(session, paper, latest_job=job)


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    title: str | None = Form(default=None),
    exam_name: str | None = Form(default=None),
    exam_year: int | None = Form(default=None),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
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
        owner_user_id=user.id,
        institution_id=None,
        title=title,
        exam_name=exam_name,
        exam_year=exam_year,
        background_tasks=background_tasks,
        processing_mode=settings.processing_mode,
    )


@router.get("")
def list_documents(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    total = (
        session.scalar(select(func.count(QuestionPaper.id)).where(QuestionPaper.owner_user_id == user.id))
        or 0
    )
    papers = session.scalars(
        select(QuestionPaper)
        .where(QuestionPaper.owner_user_id == user.id)
        .order_by(QuestionPaper.uploaded_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "items": [_document_summary_payload(session, paper) for paper in papers],
    }


@router.get("/{document_id}")
def get_document(
    document_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    return _document_summary_payload(session, paper)


@router.get("/{document_id}/processing-status")
def get_processing_status(
    document_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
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


def list_paper_questions_impl(
    session: Session,
    paper: QuestionPaper,
    *,
    limit: int,
    offset: int,
    asset_prefix: str = "/api/v1/documents",
) -> dict:
    total = session.scalar(select(func.count(Question.id)).where(Question.paper_id == paper.id)) or 0
    questions = session.scalars(
        select(Question)
        .where(Question.paper_id == paper.id)
        .options(selectinload(Question.options))
        .order_by(Question.order_index.asc(), Question.page_start.asc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {
        "document_id": str(paper.id),
        "total": total,
        "limit": limit,
        "offset": offset,
        "items": [_question_payload(paper.id, q, asset_prefix=asset_prefix) for q in questions],
    }


def update_paper_question_impl(
    session: Session,
    paper: QuestionPaper,
    question_id: str,
    payload: QuestionReviewUpdateRequest,
    *,
    asset_prefix: str = "/api/v1/documents",
) -> dict:
    q_uuid = _parse_uuid(question_id, "Question")
    question = session.scalar(
        select(Question)
        .where(Question.id == q_uuid, Question.paper_id == paper.id)
        .options(selectinload(Question.options))
    )
    if question is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found.")

    data = payload.model_dump(exclude_unset=True)

    for simple_field in (
        "source_question_number",
        "source_question_label",
        "section_name",
        "subject_name",
        "question_hi",
        "question_en",
        "explanation_hi",
        "explanation_en",
        "passage_text",
        "language",
        "question_type",
    ):
        if simple_field in data:
            setattr(question, simple_field, data[simple_field])

    if "options" in data and payload.options is not None:
        existing_by_num = {opt.option_number: opt for opt in question.options}
        incoming_nums = {opt.option_number for opt in payload.options}

        for opt_num, existing in list(existing_by_num.items()):
            if opt_num not in incoming_nums:
                session.delete(existing)

        for item in payload.options:
            hi_clean = item.text_hi.strip() if item.text_hi is not None else None
            en_clean = item.text_en.strip() if item.text_en is not None else None
            if not hi_clean and not en_clean:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"Option {item.option_number + 1} must contain Hindi or English text.",
                )
            existing = existing_by_num.get(item.option_number)
            if existing is not None:
                if item.option_label is not None:
                    existing.option_label = item.option_label
                existing.text_hi = hi_clean
                existing.text_en = en_clean
            else:
                question.options.append(
                    QuestionOption(
                        option_number=item.option_number,
                        option_label=item.option_label or chr(ord("A") + item.option_number),
                        text_hi=hi_clean,
                        text_en=en_clean,
                        raw_text=None,
                    )
                )
        session.flush()

    if "answer_status" in data or "verified_option_number" in data:
        target_status = data.get("answer_status", question.answer_status)
        target_option = data.get("verified_option_number", question.verified_option_number)

        if "verified_option_number" in data and data["verified_option_number"] is not None and "answer_status" not in data:
            target_status = "verified"

        if target_status == "verified":
            if target_option is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="verified_option_number is required when answer_status is 'verified'.",
                )
            option_numbers = {opt.option_number for opt in question.options}
            if option_numbers and target_option not in option_numbers:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="Selected answer option does not exist on this question.",
                )
            question.answer_status = "verified"
            question.verified_option_number = target_option
            question.answer_source = "manual"
        else:
            question.answer_status = target_status
            question.verified_option_number = None
            if target_status == "no_key":
                question.answer_source = "missing"

    if "verification_status" in data and data["verification_status"] is not None:
        question.verification_status = data["verification_status"]
    elif question.answer_status in {"verified", "no_key"} and (
        (question.question_hi or "").strip()
        or (question.question_en or "").strip()
        or question.source_image_refs_json
    ):
        question.verification_status = "verified"

    warnings = [
        w
        for w in (question.warnings_json or [])
        if w
        not in {
            "missing_question_text",
            "missing_options",
            "incomplete_options",
            "missing_answer_key",
            "ambiguous_answer_match",
            "invalid_answer_label",
            "suspicious_hindi_ocr",
            "suspicious_hindi_encoding",
            "ocr_low_confidence",
        }
    ]
    if not ((question.question_hi or "").strip() or (question.question_en or "").strip() or question.source_image_refs_json):
        warnings.append("missing_question_text")
    if len(question.options) == 0:
        warnings.append("missing_options")
    elif len(question.options) < 4:
        warnings.append("incomplete_options")
    if question.answer_status == "unverified":
        warnings.append("missing_answer_key")
    question.warnings_json = warnings

    session.commit()
    session.refresh(question)
    return _question_payload(paper.id, question, asset_prefix=asset_prefix)


def update_paper_answer_key_impl(
    session: Session,
    paper: QuestionPaper,
    payload: BulkAnswerKeyUpdateRequest,
) -> dict:
    questions = session.scalars(
        select(Question)
        .where(Question.paper_id == paper.id)
        .options(selectinload(Question.options))
    ).all()
    by_id = {q.id: q for q in questions}
    by_num: dict[int, list[Question]] = {}
    for q in questions:
        if q.source_question_number is not None:
            by_num.setdefault(q.source_question_number, []).append(q)

    updated_count = 0
    for item in payload.entries:
        target: Question | None = None
        if item.question_id is not None:
            target = by_id.get(item.question_id)
        elif item.question_number is not None:
            matches = by_num.get(item.question_number, [])
            if len(matches) == 1:
                target = matches[0]
            elif len(matches) > 1:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Multiple questions share number {item.question_number}; specify question_id.",
                )
        if target is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target question not found.")

        opt_index = item.option_index
        if opt_index is None and item.option_label:
            opt_index = label_to_option_index(item.option_label)
            if opt_index is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"Invalid option label '{item.option_label}'.",
                )

        target_status = item.answer_status or ("verified" if opt_index is not None else "no_key")
        if target_status == "verified":
            if opt_index is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="An answer option is required when setting answer_status to 'verified'.",
                )
            opt_nums = {opt.option_number for opt in target.options}
            if opt_nums and opt_index not in opt_nums:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"Option {opt_index + 1} does not exist on question {target.source_question_number or target.order_index + 1}.",
                )
            target.answer_status = "verified"
            target.verified_option_number = opt_index
            target.candidate_option_number = opt_index
            target.candidate_answer_label = item.option_label or chr(ord("A") + opt_index)
            target.answer_source = "manual"
            target.verification_status = "verified"
        else:
            target.answer_status = target_status
            target.verified_option_number = None
            if target_status == "no_key":
                target.answer_source = "missing"
                target.verification_status = "verified"

        if item.explanation is not None:
            if target.language in {"hi", "bilingual"}:
                target.explanation_hi = item.explanation.strip() or None
            else:
                target.explanation_en = item.explanation.strip() or None
        updated_count += 1

    session.commit()
    return {"document_id": str(paper.id), "updated": updated_count}


def complete_paper_review_impl(
    session: Session,
    paper: QuestionPaper,
    body: ReviewCompleteRequest,
) -> dict:
    questions = session.scalars(
        select(Question)
        .where(Question.paper_id == paper.id)
        .options(selectinload(Question.options))
        .order_by(Question.order_index.asc())
    ).all()
    if not questions:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Cannot complete review on a document with zero questions.",
        )

    errors: list[str] = []
    for q in questions:
        q_ref = q.source_question_number or (q.order_index + 1)
        has_text = bool((q.question_hi or "").strip() or (q.question_en or "").strip() or q.source_image_refs_json)
        if not has_text:
            errors.append(f"Question {q_ref} is missing question text.")
        if len(q.options) < 2:
            errors.append(f"Question {q_ref} must have at least 2 options before publishing.")

    if errors:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=" ".join(errors[:5]))

    for q in questions:
        if q.answer_status != "verified":
            if (
                body.accept_matched_candidates
                and q.candidate_option_number is not None
                and q.answer_source not in {"missing", "ambiguous"}
                and (not q.options or q.candidate_option_number in {o.option_number for o in q.options})
            ):
                q.answer_status = "verified"
                q.verified_option_number = q.candidate_option_number
            else:
                q.answer_status = "no_key"
                q.verified_option_number = None
        q.verification_status = "published"

    if body.title:
        paper.title = body.title.strip()[:240]
    if body.exam_name is not None:
        paper.exam_name = body.exam_name.strip()[:200] or None
    if body.exam_year is not None:
        paper.exam_year = body.exam_year

    paper.status = "published"
    paper.review_completed_at = datetime.now(UTC)
    session.commit()
    return _document_summary_payload(session, paper)


def retry_paper_processing_impl(
    session: Session,
    paper: QuestionPaper,
    background_tasks: BackgroundTasks,
) -> dict:
    settings = get_settings()
    active_job = session.scalar(
        select(ProcessingJob).where(
            ProcessingJob.paper_id == paper.id,
            ProcessingJob.status.in_(["queued", "processing"]),
        )
    )
    if active_job is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Document processing is already in progress.",
        )

    last_retry = (
        session.scalar(
            select(func.max(ProcessingJob.retry_count)).where(ProcessingJob.paper_id == paper.id)
        )
        or 0
    )
    new_job = ProcessingJob(
        paper_id=paper.id,
        status="queued",
        current_stage="queued",
        retry_count=last_retry + 1,
        total_pages=paper.page_count,
        processed_pages=0,
        ocr_pages_count=0,
    )
    paper.status = "uploaded"
    session.add(new_job)
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Document processing is already in progress.",
        ) from error

    if settings.processing_mode == "inline":
        background_tasks.add_task(_run_inline_job, session.get_bind(), new_job.id)

    return _document_summary_payload(session, paper, latest_job=new_job)


def delete_paper_record_impl(session: Session, paper: QuestionPaper) -> dict:
    active_job = session.scalar(
        select(ProcessingJob).where(
            ProcessingJob.paper_id == paper.id,
            ProcessingJob.status.in_(["queued", "processing"]),
        )
    )
    if active_job is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete a document while processing is running.",
        )

    q_ids = session.scalars(select(Question.id).where(Question.paper_id == paper.id)).all()
    if q_ids:
        used_in_attempts = session.scalar(
            select(func.count(AttemptAnswer.id)).where(AttemptAnswer.question_id.in_(q_ids))
        )
        used_in_tests = session.scalar(
            select(func.count(TestQuestion.question_id)).where(TestQuestion.question_id.in_(q_ids))
        )
        if (used_in_attempts or 0) > 0 or (used_in_tests or 0) > 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot delete a document whose questions are referenced by tests or attempts.",
            )
        for question in session.scalars(select(Question).where(Question.paper_id == paper.id)).all():
            session.delete(question)
        session.flush()

    paper_id = paper.id
    session.delete(paper)
    session.commit()

    storage = PrivateDocumentStorage(get_settings().storage_dir)
    storage.delete_document_dir(paper_id)
    return {"detail": "Document deleted."}


def read_paper_asset_bytes(paper: QuestionPaper, asset_id: str) -> Response:
    safe_asset = "".join(ch for ch in asset_id if ch.isalnum() or ch in "-_")
    if not safe_asset or safe_asset != asset_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found.")

    storage = PrivateDocumentStorage(get_settings().storage_dir)
    storage_key = f"documents/{paper.id}/assets/{safe_asset}.png"
    try:
        png_bytes = storage.read_bytes(storage_key)
    except (FileNotFoundError, DocumentUploadError) as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found.") from error

    return Response(content=png_bytes, media_type="image/png")


def read_paper_pdf_bytes(paper: QuestionPaper) -> Response:
    storage = PrivateDocumentStorage(get_settings().storage_dir)
    try:
        pdf_bytes = storage.read_bytes(paper.storage_key)
    except (FileNotFoundError, DocumentUploadError) as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Uploaded PDF file could not be located in storage.",
        ) from error

    safe_name = (paper.original_filename or "document.pdf").replace('"', "").replace("\n", "").replace("\r", "")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{safe_name}"'},
    )


@router.get("/{document_id}/questions")
def list_document_questions(
    document_id: str,
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    return list_paper_questions_impl(session, paper, limit=limit, offset=offset)


@router.patch("/{document_id}/questions/{question_id}")
def update_document_question(
    document_id: str,
    question_id: str,
    payload: QuestionReviewUpdateRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    return update_paper_question_impl(session, paper, question_id, payload)


@router.patch("/{document_id}/answer-key")
def update_document_answer_key(
    document_id: str,
    payload: BulkAnswerKeyUpdateRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    return update_paper_answer_key_impl(session, paper, payload)


@router.post("/{document_id}/questions/bulk-verify")
def bulk_verify_document_questions(
    document_id: str,
    payload: BulkVerifyQuestionsRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    return bulk_verify_paper_questions(session, paper, payload)


@router.post("/{document_id}/review/complete")
def complete_document_review(
    document_id: str,
    payload: ReviewCompleteRequest | None = None,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    return complete_paper_review_impl(session, paper, payload or ReviewCompleteRequest())


@router.post("/{document_id}/retry-processing")
def retry_document_processing(
    document_id: str,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    return retry_paper_processing_impl(session, paper, background_tasks)


@router.delete("/{document_id}", status_code=status.HTTP_200_OK)
def delete_document(
    document_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    return delete_paper_record_impl(session, paper)


@router.get("/{document_id}/assets/{asset_id}")
def get_document_asset(
    document_id: str,
    asset_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    return read_paper_asset_bytes(paper, asset_id)


@router.get("/{document_id}/file")
def get_document_file(
    document_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    return read_paper_pdf_bytes(paper)


def classify_paper_topics_impl(session: Session, paper: QuestionPaper, *, overwrite_manual: bool = False) -> dict:
    questions = session.scalars(
        select(Question)
        .where(Question.paper_id == paper.id)
        .options(selectinload(Question.options))
        .order_by(Question.order_index.asc())
    ).all()

    classified_count = 0
    verified_count = 0
    needs_review_count = 0
    unclassified_count = 0

    for q in questions:
        existing_meta = q.topic_metadata_json or {}
        if not overwrite_manual and existing_meta.get("review_status") == "verified":
            verified_count += 1
            continue

        q_text = "\n".join(part for part in (q.question_hi, q.question_en) if part).strip()
        opts_text = "\n".join((o.text_hi or o.text_en or o.raw_text or "") for o in q.options)
        meta = classify_question_topic(
            question_id=q.id,
            question_text=q_text,
            options_text=opts_text,
            section_name=q.section_name,
            subject_name=q.subject_name,
            paper_title=paper.title,
            question_type=q.question_type,
            has_passage=bool(q.passage_text),
        )
        q.topic_metadata_json = meta
        q.difficulty = meta["difficulty"]
        if meta.get("subject") and not q.subject_name:
            q.subject_name = str(meta["subject"])[:160]
        sync_verified_question_topic(session, q)
        classified_count += 1
        if meta["review_status"] == "verified":
            verified_count += 1
        elif meta["review_status"] == "needs_review":
            needs_review_count += 1
        else:
            unclassified_count += 1

    session.commit()
    return {
        "document_id": str(paper.id),
        "processed_count": classified_count,
        "verified_count": verified_count,
        "needs_review_count": needs_review_count,
        "unclassified_count": unclassified_count,
    }


def bulk_verify_question_topics_impl(
    session: Session,
    paper: QuestionPaper,
    *,
    min_confidence: float = 0.72,
    question_ids: list[uuid.UUID] | None = None,
    method: str = "manual",
) -> dict:
    stmt = select(Question).where(Question.paper_id == paper.id).order_by(Question.order_index.asc())
    if question_ids:
        stmt = stmt.where(Question.id.in_(question_ids))
    questions = session.scalars(stmt).all()

    verified_now = 0
    already_verified = 0
    skipped = 0
    for q in questions:
        meta = dict(q.topic_metadata_json or {})
        if meta.get("review_status") == "verified":
            already_verified += 1
            continue
        conf = float(meta.get("confidence") or 0.0)
        if not (meta.get("topic") and meta.get("subject")) or conf < min_confidence:
            skipped += 1
            continue
        meta["review_status"] = "verified"
        meta["method"] = method
        meta["classification_source"] = f"confirmed_{meta.get('classification_source') or 'auto'}"
        q.topic_metadata_json = meta
        sync_verified_question_topic(session, q)
        verified_now += 1

    session.commit()
    return {
        "document_id": str(paper.id),
        "verified_now": verified_now,
        "already_verified": already_verified,
        "skipped": skipped,
    }


def update_question_topic_impl(
    session: Session,
    paper: QuestionPaper,
    question_id: str,
    payload: TopicReviewUpdateRequest,
    *,
    asset_prefix: str = "/api/v1/documents",
    verification_method: str = "manual",
) -> dict:
    q_uuid = _parse_uuid(question_id, "Question")
    q = session.scalar(
        select(Question)
        .where(Question.id == q_uuid, Question.paper_id == paper.id)
        .options(selectinload(Question.options))
    )
    if q is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found.")

    current = dict(q.topic_metadata_json or {})
    clean_subj = payload.subject.strip() if payload.subject is not None else current.get("subject")
    clean_topic = payload.topic.strip() if payload.topic is not None else current.get("topic")
    clean_subtopic = payload.subtopic.strip() if payload.subtopic is not None else current.get("subtopic")
    clean_diff = payload.difficulty or q.difficulty or current.get("difficulty") or "unknown"

    if payload.review_status in {"rejected", "unclassified"} or not clean_topic:
        updated_meta = {
            "subject": None,
            "subject_hi": None,
            "subject_code": None,
            "topic": None,
            "topic_hi": None,
            "topic_code": None,
            "subtopic": None,
            "difficulty": clean_diff,
            "source_question_id": str(q.id),
            "confidence": 0.0,
            "method": verification_method,
            "classification_source": "cleared",
            "review_status": "unclassified",
        }
        q.subject_name = None
    else:
        effective_status = payload.review_status
        updated_meta = {
            **current,
            "subject": clean_subj or "General",
            "topic": clean_topic,
            "subtopic": clean_subtopic,
            "difficulty": clean_diff,
            "source_question_id": str(q.id),
            "confidence": 1.0 if effective_status == "verified" else float(current.get("confidence") or 0.5),
            "method": verification_method,
            "classification_source": verification_method,
            "review_status": effective_status,
        }
        if clean_subj:
            q.subject_name = str(clean_subj)[:160]

    q.topic_metadata_json = updated_meta
    q.difficulty = clean_diff
    sync_verified_question_topic(session, q)
    session.commit()
    session.refresh(q)
    return _question_payload(paper.id, q, asset_prefix=asset_prefix)


@router.post("/{document_id}/classify-topics")
def classify_document_topics(
    document_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    return classify_paper_topics_impl(session, paper)


@router.post("/{document_id}/classify-topics/bulk-verify")
def bulk_verify_document_topics(
    document_id: str,
    payload: BulkVerifyTopicsRequest | None = None,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    req = payload or BulkVerifyTopicsRequest()
    return bulk_verify_question_topics_impl(
        session,
        paper,
        min_confidence=req.min_confidence,
        question_ids=req.question_ids,
        method="manual",
    )


@router.patch("/{document_id}/questions/{question_id}/topic")
def update_document_question_topic(
    document_id: str,
    question_id: str,
    payload: TopicReviewUpdateRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_owned_paper(session, user, document_id)
    return update_question_topic_impl(session, paper, question_id, payload, verification_method="manual")
