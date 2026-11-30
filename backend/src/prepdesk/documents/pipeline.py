import logging
import uuid
from datetime import UTC, datetime

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, sessionmaker

from prepdesk.core.config import Settings, get_settings
from prepdesk.documents.answer_key_parser import AnswerKeyParser
from prepdesk.documents.answer_matcher import AnswerMatcher
from prepdesk.documents.pdf_extractor import extract_pdf_pages, extract_question_crops
from prepdesk.documents.question_parser import QuestionExtractionEngine
from prepdesk.documents.storage import PrivateDocumentStorage
from prepdesk.documents.structure_analyzer import DocumentStructureAnalyzer
from prepdesk.documents.topic_classifier import classify_question_topic, sync_verified_question_topic
from prepdesk.documents.types import ExtractedAnswerEntry
from prepdesk.documents.validator import QuestionValidator
from prepdesk.models.content import ProcessingJob, Question, QuestionOption, QuestionPaper

logger = logging.getLogger(__name__)
EXTRACTOR_VERSION = "prepdesk-doc-engine-v2"


class DocumentPipelineService:
    """Runs the modular Document-to-Exam extraction pipeline for a ProcessingJob."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self.storage = PrivateDocumentStorage(self.settings.storage_dir)
        self.structure_analyzer = DocumentStructureAnalyzer()
        self.question_engine = QuestionExtractionEngine()
        self.answer_key_parser = AnswerKeyParser()
        self.answer_matcher = AnswerMatcher()
        self.validator = QuestionValidator()

    def _update_stage(
        self,
        session: Session,
        job: ProcessingJob,
        *,
        stage: str,
        status: str = "processing",
        total_pages: int | None = None,
        processed_pages: int | None = None,
        ocr_pages_count: int | None = None,
        details: dict | None = None,
    ) -> None:
        job.status = status
        job.current_stage = stage
        if total_pages is not None:
            job.total_pages = total_pages
        if processed_pages is not None:
            job.processed_pages = processed_pages
        if ocr_pages_count is not None:
            job.ocr_pages_count = ocr_pages_count
        if details is not None:
            merged = dict(job.stage_details_json or {})
            merged.update(details)
            job.stage_details_json = merged
        session.commit()

    def process_job(self, session_factory: sessionmaker[Session] | type[Session], job_id: uuid.UUID, engine=None) -> None:
        def open_session() -> Session:
            if engine is not None:
                return Session(engine)
            return session_factory()

        with open_session() as session:
            job = session.get(ProcessingJob, job_id)
            if job is None:
                logger.warning("Processing job %s not found.", job_id)
                return
            paper = session.get(QuestionPaper, job.paper_id)
            if paper is None:
                job.status = "failed"
                job.current_stage = "failed"
                job.error_code = "PAPER_NOT_FOUND"
                job.safe_error_message = "Source paper record no longer exists."
                job.completed_at = datetime.now(UTC)
                session.commit()
                return

            try:
                job.started_at = job.started_at or datetime.now(UTC)
                job.extractor_version = EXTRACTOR_VERSION
                job.error_code = None
                job.safe_error_message = None
                paper.status = "processing"
                self._update_stage(
                    session,
                    job,
                    stage="reading_pdf",
                    status="processing",
                    total_pages=paper.page_count,
                    processed_pages=0,
                    ocr_pages_count=0,
                )

                pdf_path = self.storage.open_path(paper.storage_key)

                # Preserve verified topic assignments before regenerating questions on reprocess
                verified_topic_by_num: dict[int, dict[str, Any]] = {}
                verified_topic_by_stem: dict[str, dict[str, Any]] = {}
                existing_questions = session.scalars(select(Question).where(Question.paper_id == paper.id)).all()
                if existing_questions:
                    for old_q in existing_questions:
                        old_meta = old_q.topic_metadata_json or {}
                        if old_meta.get("review_status") == "verified":
                            saved_bundle = {
                                "topic_metadata": dict(old_meta),
                                "subject_name": old_q.subject_name,
                                "difficulty": old_q.difficulty,
                            }
                            if old_q.source_question_number is not None:
                                verified_topic_by_num[old_q.source_question_number] = saved_bundle
                            norm_stem = " ".join(((old_q.question_hi or old_q.question_en) or "").lower().split())[:100]
                            if norm_stem:
                                verified_topic_by_stem[norm_stem] = saved_bundle
                    session.execute(delete(Question).where(Question.paper_id == paper.id))
                    session.commit()
                self.storage.clear_assets(paper.id)

                self._update_stage(session, job, stage="extracting_text")

                def on_page(processed: int, total: int, ocr_count: int) -> None:
                    stage_name = "ocr_scanned_pages" if ocr_count > (job.ocr_pages_count or 0) else "extracting_text"
                    self._update_stage(
                        session,
                        job,
                        stage=stage_name,
                        total_pages=total,
                        processed_pages=processed,
                        ocr_pages_count=ocr_count,
                    )

                pages = extract_pdf_pages(pdf_path, settings=self.settings, progress_callback=on_page)
                pages_by_num = {p.page_number: p for p in pages}
                total_ocr_pages = sum(1 for p in pages if p.ocr_used)
                ocr_unavailable = any("ocr_engine_unavailable" in p.warnings for p in pages)

                # Step 3: Structure analysis
                self._update_stage(
                    session,
                    job,
                    stage="detecting_questions",
                    processed_pages=len(pages),
                    ocr_pages_count=total_ocr_pages,
                    details={"pages_extracted": len(pages), "ocr_pages": total_ocr_pages},
                )
                structure = self.structure_analyzer.analyze(pages)
                extracted_questions = self.question_engine.extract(pages, structure)

                # Crop diagrams/images associated with questions
                extract_question_crops(pdf_path, paper.id, self.storage, pages_by_num, extracted_questions)

                # Step 5: Answer-key extraction
                self._update_stage(
                    session,
                    job,
                    stage="extracting_answer_key",
                    details={"questions_detected": len(extracted_questions)},
                )
                answer_entries = self.answer_key_parser.extract(pages, structure)

                # Step 5: Answer matching
                self._update_stage(
                    session,
                    job,
                    stage="matching_answers",
                    details={"answer_key_entries": len(answer_entries)},
                )
                matches, paper_warnings = self.answer_matcher.match_all(extracted_questions, answer_entries)
                if ocr_unavailable and "ocr_engine_unavailable" not in paper_warnings:
                    paper_warnings.append("ocr_engine_unavailable")

                # Step 6: Confidence & validation
                self._update_stage(session, job, stage="preparing_review")
                validations = self.validator.validate_all(extracted_questions, matches, paper_warnings)

                # Update paper metadata cleanly (preserve user-provided title if custom, else keep/enhance)
                if structure.title and paper.title == paper.original_filename.rsplit(".", 1)[0]:
                    paper.title = structure.title[:240]
                if structure.exam_name and not paper.exam_name:
                    paper.exam_name = structure.exam_name[:200]
                if structure.exam_year and not paper.exam_year:
                    paper.exam_year = structure.exam_year
                if structure.instructions_text:
                    paper.instructions_text = structure.instructions_text
                if structure.marking_scheme:
                    paper.marking_scheme_json = structure.marking_scheme

                needs_review_count = 0
                matched_count = 0
                missing_answer_count = 0

                for eq, match, validation in zip(extracted_questions, matches, validations, strict=True):
                    if validation.verification_status in {"needs_review", "failed"}:
                        needs_review_count += 1
                    if match.candidate_option_number is not None:
                        matched_count += 1
                    else:
                        missing_answer_count += 1

                    # Keep page_end >= page_start
                    page_end = max(eq.page_start, eq.page_end)
                    explanation_hi = match.explanation if match.explanation and eq.language in {"hi", "bilingual"} else None
                    explanation_en = match.explanation if match.explanation and eq.language not in {"hi", "bilingual"} else None

                    raw_snapshot = {
                        "source_question_number": eq.source_question_number,
                        "source_question_label": eq.source_question_label,
                        "section_name": eq.section_name,
                        "subject_name": eq.subject_name,
                        "question_text": eq.question_text,
                        "options": [
                            {"option_number": o.option_number, "option_label": o.option_label, "text": o.text}
                            for o in eq.options
                        ],
                        "candidate_option_number": match.candidate_option_number,
                        "candidate_answer_label": match.candidate_answer_label,
                        "answer_source": match.answer_source,
                        "answer_source_page": match.answer_source_page,
                        "explanation": match.explanation,
                        "passage_text": eq.passage_text,
                        "ocr_used": eq.ocr_used,
                        "extraction_method": eq.extraction_method,
                        "raw_source_text": eq.raw_source_text[:1500] if eq.raw_source_text else None,
                        "provenance": eq.provenance,
                    }

                    q_model = Question(
                        paper_id=paper.id,
                        order_index=eq.order_index,
                        source_question_number=eq.source_question_number,
                        source_question_label=eq.source_question_label,
                        section_name=eq.section_name,
                        subject_name=eq.subject_name,
                        page_start=eq.page_start,
                        page_end=page_end,
                        question_hi=eq.question_hi,
                        question_en=eq.question_en,
                        explanation_hi=explanation_hi,
                        explanation_en=explanation_en,
                        language=eq.language,
                        question_type=eq.question_type,
                        verification_status=validation.verification_status,
                        answer_status="no_key" if match.answer_source == "missing" else "unverified",
                        verified_option_number=None,
                        candidate_option_number=match.candidate_option_number,
                        candidate_answer_label=match.candidate_answer_label,
                        answer_source=match.answer_source,
                        answer_source_page=match.answer_source_page,
                        extraction_confidence=validation.extraction_confidence,
                        option_confidence=validation.option_confidence,
                        answer_key_confidence=match.answer_key_confidence,
                        answer_match_confidence=match.answer_match_confidence,
                        ocr_used=eq.ocr_used,
                        warnings_json=validation.warnings,
                        source_image_refs_json=eq.source_image_refs or None,
                        raw_extracted_json=raw_snapshot,
                        passage_id=eq.passage_id,
                        passage_text=eq.passage_text,
                    )
                    for opt in eq.options:
                        q_model.options.append(
                            QuestionOption(
                                option_number=opt.option_number,
                                option_label=opt.option_label,
                                text_hi=opt.text_hi,
                                text_en=opt.text_en,
                                raw_text=opt.text,
                            )
                        )
                    session.add(q_model)
                    session.flush()
                    new_norm_stem = " ".join(((eq.question_hi or eq.question_en or eq.question_text) or "").lower().split())[:100]
                    preserved = verified_topic_by_stem.get(new_norm_stem) or (
                        verified_topic_by_num.get(eq.source_question_number) if eq.source_question_number is not None else None
                    )
                    if preserved:
                        restored_meta = {**preserved["topic_metadata"], "source_question_id": str(q_model.id)}
                        q_model.topic_metadata_json = restored_meta
                        q_model.difficulty = preserved["difficulty"] or q_model.difficulty
                        if preserved["subject_name"]:
                            q_model.subject_name = preserved["subject_name"]
                    else:
                        readable_q_text = "\n".join(part for part in (eq.question_hi, eq.question_en) if part).strip() or eq.question_text
                        topic_meta = classify_question_topic(
                            question_id=q_model.id,
                            question_text=readable_q_text,
                            options_text="\n".join(o.text for o in eq.options),
                            section_name=eq.section_name,
                            subject_name=eq.subject_name,
                            paper_title=paper.title,
                            question_type=eq.question_type,
                            has_passage=bool(eq.passage_text),
                        )
                        q_model.topic_metadata_json = topic_meta
                        q_model.difficulty = topic_meta["difficulty"]
                        if topic_meta.get("subject") and not q_model.subject_name:
                            q_model.subject_name = str(topic_meta["subject"])[:160]
                    sync_verified_question_topic(session, q_model)

                # Merge explicit key entries with any inline answer entries for full Answer-Key Review visibility
                combined_key_entries: list[ExtractedAnswerEntry] = list(answer_entries)
                existing_key_sigs = {
                    (e.question_number, e.source_page, e.source_kind) for e in combined_key_entries
                }
                for eq, match in zip(extracted_questions, matches, strict=True):
                    if eq.inline_answer_label is not None and eq.source_question_number is not None:
                        sig = (eq.source_question_number, max(eq.page_start, eq.page_end), "inline_answer")
                        if sig not in existing_key_sigs:
                            raw_inline = f"Answer ({eq.inline_answer_label})"
                            if eq.inline_explanation:
                                raw_inline = f"{raw_inline} — {eq.inline_explanation[:200]}"
                            combined_key_entries.append(
                                ExtractedAnswerEntry(
                                    question_number=eq.source_question_number,
                                    question_label=eq.source_question_label,
                                    section_name=eq.section_name,
                                    set_code=eq.set_code,
                                    option_label=eq.inline_answer_label,
                                    option_index=eq.inline_answer_index,
                                    explanation=eq.inline_explanation,
                                    source_page=max(eq.page_start, eq.page_end),
                                    source_kind="inline_answer",
                                    confidence=match.answer_key_confidence or (0.85 if eq.inline_answer_index is not None else 0.30),
                                    raw_line=raw_inline,
                                    warnings=match.warnings if match.answer_source == "inline_answer" else [],
                                )
                            )

                structure_warnings = [
                    w
                    for w in structure.warnings
                    if not (w == "no_dedicated_answer_key_section_detected" and (matched_count > 0 or len(combined_key_entries) > 0))
                ]
                all_paper_warnings = list(dict.fromkeys([*structure_warnings, *paper_warnings]))
                if len(extracted_questions) == 0 and "no_questions_detected" not in all_paper_warnings:
                    all_paper_warnings.append("no_questions_detected")

                paper.document_metadata_json = {
                    "detected_title": structure.title,
                    "sections": [
                        {
                            "name": s.name,
                            "subject_name": s.subject_name,
                            "start_page": s.start_page,
                            "end_page": s.end_page,
                        }
                        for s in structure.sections
                    ],
                    "paper_codes": structure.paper_codes,
                    "answer_key_pages": structure.answer_key_pages,
                    "answer_key_entries": [
                        {
                            "raw_line": e.raw_line,
                            "question_number": e.question_number,
                            "section_name": e.section_name,
                            "set_code": e.set_code,
                            "option_label": e.option_label,
                            "option_index": e.option_index,
                            "explanation": e.explanation,
                            "source_page": e.source_page,
                            "source_kind": e.source_kind,
                            "confidence": e.confidence,
                            "warnings": e.warnings,
                        }
                        for e in combined_key_entries
                    ],
                    "page_diagnostics": [
                        {
                            "page_number": p.page_number,
                            "extraction_method": p.extraction_method,
                            "ocr_used": p.ocr_used,
                            "ocr_available": p.ocr_available,
                            "detected_fonts": p.detected_fonts,
                            "warnings": p.warnings,
                            "hindi_quality": p.hindi_quality,
                            "raw_text_preview": p.raw_text[:800] if p.raw_text else "",
                            "ocr_text_preview": p.ocr_text[:800] if p.ocr_text else "",
                        }
                        for p in pages
                    ],
                    "warnings": all_paper_warnings,
                    "summary": {
                        "total_questions": len(extracted_questions),
                        "needs_review_count": needs_review_count,
                        "matched_answers_count": matched_count,
                        "missing_answers_count": missing_answer_count,
                        "ocr_pages_count": total_ocr_pages,
                        "answer_key_entries_count": len(combined_key_entries),
                    },
                }

                has_any_issue = needs_review_count > 0 or len(extracted_questions) == 0
                paper.status = "needs_review" if has_any_issue else "review_required"
                job.status = "needs_review" if has_any_issue else "completed"
                job.current_stage = "completed"
                job.completed_at = datetime.now(UTC)
                job.stage_details_json = {
                    "pages_extracted": len(pages),
                    "ocr_pages": total_ocr_pages,
                    "questions_detected": len(extracted_questions),
                    "answer_key_entries": len(combined_key_entries),
                    "matched_answers": matched_count,
                    "needs_review": needs_review_count,
                    "warnings": all_paper_warnings,
                }
                session.commit()
            except FileNotFoundError:
                session.rollback()
                self._fail_job(
                    session,
                    job_id,
                    error_code="SOURCE_FILE_MISSING",
                    message="Uploaded PDF file could not be located in private storage.",
                )
            except Exception as error:
                session.rollback()
                logger.exception("Document processing failed for job %s", job_id)
                self._fail_job(
                    session,
                    job_id,
                    error_code="PROCESSING_FAILED",
                    message=f"Document processing encountered an error: {type(error).__name__}.",
                )

    @staticmethod
    def _fail_job(session: Session, job_id: uuid.UUID, *, error_code: str, message: str) -> None:
        job = session.get(ProcessingJob, job_id)
        if job is None:
            return
        job.status = "failed"
        job.current_stage = "failed"
        job.error_code = error_code
        job.safe_error_message = message[:500]
        job.completed_at = datetime.now(UTC)
        paper = session.get(QuestionPaper, job.paper_id)
        if paper is not None:
            paper.status = "failed"
        session.commit()
