"""phase 3 document-to-exam engine schema extensions

Revision ID: c94f1a2b3d4e
Revises: b82e4d3c91a7
Create Date: 2026-11-30
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c94f1a2b3d4e"
down_revision: Union[str, None] = "b82e4d3c91a7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("question_papers", sa.Column("file_size_bytes", sa.Integer(), nullable=True))
    op.add_column("question_papers", sa.Column("mime_type", sa.String(length=120), nullable=True))
    op.add_column("question_papers", sa.Column("exam_name", sa.String(length=200), nullable=True))
    op.add_column("question_papers", sa.Column("exam_year", sa.Integer(), nullable=True))
    op.add_column("question_papers", sa.Column("instructions_text", sa.Text(), nullable=True))
    op.add_column("question_papers", sa.Column("marking_scheme_json", sa.JSON(), nullable=True))
    op.add_column("question_papers", sa.Column("document_metadata_json", sa.JSON(), nullable=True))
    op.add_column("question_papers", sa.Column("review_completed_at", sa.DateTime(timezone=True), nullable=True))

    op.drop_constraint("ck_question_papers_status", "question_papers", type_="check")
    op.create_check_constraint(
        "ck_question_papers_status",
        "question_papers",
        "status IN ('uploaded', 'processing', 'needs_review', 'review_required', "
        "'verified', 'published', 'ready', 'failed', 'archived')",
    )

    op.add_column("processing_jobs", sa.Column("current_stage", sa.String(length=60), nullable=True))
    op.add_column("processing_jobs", sa.Column("total_pages", sa.Integer(), nullable=True))
    op.add_column("processing_jobs", sa.Column("processed_pages", sa.Integer(), nullable=True))
    op.add_column(
        "processing_jobs",
        sa.Column("ocr_pages_count", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column("processing_jobs", sa.Column("stage_details_json", sa.JSON(), nullable=True))

    op.drop_constraint("ck_processing_jobs_status", "processing_jobs", type_="check")
    op.create_check_constraint(
        "ck_processing_jobs_status",
        "processing_jobs",
        "status IN ('queued', 'processing', 'needs_review', 'review_required', 'completed', 'failed')",
    )
    op.create_index(
        "uq_processing_jobs_active_paper",
        "processing_jobs",
        ["paper_id"],
        unique=True,
        sqlite_where=sa.text("status IN ('queued', 'processing')"),
        postgresql_where=sa.text("status IN ('queued', 'processing')"),
    )

    op.add_column("questions", sa.Column("order_index", sa.Integer(), server_default="0", nullable=False))
    op.add_column("questions", sa.Column("source_question_label", sa.String(length=40), nullable=True))
    op.add_column("questions", sa.Column("section_name", sa.String(length=160), nullable=True))
    op.add_column("questions", sa.Column("subject_name", sa.String(length=160), nullable=True))
    op.add_column("questions", sa.Column("language", sa.String(length=20), server_default="unknown", nullable=False))
    op.add_column("questions", sa.Column("question_type", sa.String(length=30), server_default="mcq", nullable=False))
    op.add_column(
        "questions",
        sa.Column("verification_status", sa.String(length=30), server_default="pending_review", nullable=False),
    )
    op.add_column("questions", sa.Column("candidate_option_number", sa.Integer(), nullable=True))
    op.add_column("questions", sa.Column("candidate_answer_label", sa.String(length=20), nullable=True))
    op.add_column(
        "questions",
        sa.Column("answer_source", sa.String(length=40), server_default="missing", nullable=False),
    )
    op.add_column("questions", sa.Column("answer_source_page", sa.Integer(), nullable=True))
    op.add_column("questions", sa.Column("extraction_confidence", sa.Float(), nullable=True))
    op.add_column("questions", sa.Column("option_confidence", sa.Float(), nullable=True))
    op.add_column("questions", sa.Column("answer_key_confidence", sa.Float(), nullable=True))
    op.add_column("questions", sa.Column("answer_match_confidence", sa.Float(), nullable=True))
    op.add_column(
        "questions",
        sa.Column("ocr_used", sa.Boolean(), server_default=sa.text("(false)"), nullable=False),
    )
    op.add_column("questions", sa.Column("warnings_json", sa.JSON(), nullable=True))
    op.add_column("questions", sa.Column("source_image_refs_json", sa.JSON(), nullable=True))
    op.add_column("questions", sa.Column("raw_extracted_json", sa.JSON(), nullable=True))
    op.add_column("questions", sa.Column("passage_id", sa.String(length=64), nullable=True))
    op.add_column("questions", sa.Column("passage_text", sa.Text(), nullable=True))

    op.drop_constraint("ck_questions_bilingual_text", "questions", type_="check")
    op.create_check_constraint(
        "ck_questions_bilingual_text",
        "questions",
        "(verification_status NOT IN ('verified', 'published')) OR "
        "length(trim(coalesce(question_hi, ''))) > 0 OR "
        "length(trim(coalesce(question_en, ''))) > 0 OR "
        "source_image_refs_json IS NOT NULL",
    )
    op.drop_constraint("ck_questions_verified_option_range", "questions", type_="check")
    op.create_check_constraint(
        "ck_questions_verified_option_range",
        "questions",
        "verified_option_number IS NULL OR verified_option_number BETWEEN 0 AND 9",
    )
    op.create_check_constraint(
        "ck_questions_candidate_option_range",
        "questions",
        "candidate_option_number IS NULL OR candidate_option_number BETWEEN 0 AND 9",
    )
    op.create_check_constraint(
        "ck_questions_language",
        "questions",
        "language IN ('hi', 'en', 'bilingual', 'unknown')",
    )
    op.create_check_constraint(
        "ck_questions_type",
        "questions",
        "question_type IN ('mcq', 'passage_mcq', 'assertion_reason', 'numerical', 'unknown')",
    )
    op.create_check_constraint(
        "ck_questions_verification_status",
        "questions",
        "verification_status IN ('pending_review', 'needs_review', 'verified', 'published', 'failed')",
    )
    op.create_check_constraint(
        "ck_questions_answer_source",
        "questions",
        "answer_source IN ('pdf_answer_key', 'inline_answer', 'explanation', 'manual', 'missing', 'ambiguous')",
    )
    op.create_index("ix_questions_paper_order", "questions", ["paper_id", "order_index"], unique=False)

    op.add_column("question_options", sa.Column("option_label", sa.String(length=16), nullable=True))
    op.add_column("question_options", sa.Column("raw_text", sa.Text(), nullable=True))
    op.drop_constraint("ck_question_options_number", "question_options", type_="check")
    op.create_check_constraint(
        "ck_question_options_number",
        "question_options",
        "option_number BETWEEN 0 AND 9",
    )


def downgrade() -> None:
    op.drop_constraint("ck_question_options_number", "question_options", type_="check")
    op.create_check_constraint(
        "ck_question_options_number",
        "question_options",
        "option_number BETWEEN 0 AND 3",
    )
    op.drop_column("question_options", "raw_text")
    op.drop_column("question_options", "option_label")

    op.drop_index("ix_questions_paper_order", table_name="questions")
    op.drop_constraint("ck_questions_answer_source", "questions", type_="check")
    op.drop_constraint("ck_questions_verification_status", "questions", type_="check")
    op.drop_constraint("ck_questions_type", "questions", type_="check")
    op.drop_constraint("ck_questions_language", "questions", type_="check")
    op.drop_constraint("ck_questions_candidate_option_range", "questions", type_="check")
    op.drop_constraint("ck_questions_verified_option_range", "questions", type_="check")
    op.create_check_constraint(
        "ck_questions_verified_option_range",
        "questions",
        "verified_option_number IS NULL OR verified_option_number BETWEEN 0 AND 3",
    )
    op.drop_constraint("ck_questions_bilingual_text", "questions", type_="check")
    op.create_check_constraint(
        "ck_questions_bilingual_text",
        "questions",
        "length(trim(coalesce(question_hi, ''))) > 0 OR length(trim(coalesce(question_en, ''))) > 0",
    )

    for column_name in [
        "passage_text",
        "passage_id",
        "raw_extracted_json",
        "source_image_refs_json",
        "warnings_json",
        "ocr_used",
        "answer_match_confidence",
        "answer_key_confidence",
        "option_confidence",
        "extraction_confidence",
        "answer_source_page",
        "answer_source",
        "candidate_answer_label",
        "candidate_option_number",
        "verification_status",
        "question_type",
        "language",
        "subject_name",
        "section_name",
        "source_question_label",
        "order_index",
    ]:
        op.drop_column("questions", column_name)

    op.drop_index("uq_processing_jobs_active_paper", table_name="processing_jobs")
    op.drop_constraint("ck_processing_jobs_status", "processing_jobs", type_="check")
    op.create_check_constraint(
        "ck_processing_jobs_status",
        "processing_jobs",
        "status IN ('queued', 'processing', 'review_required', 'completed', 'failed')",
    )
    for column_name in [
        "stage_details_json",
        "ocr_pages_count",
        "processed_pages",
        "total_pages",
        "current_stage",
    ]:
        op.drop_column("processing_jobs", column_name)

    op.drop_constraint("ck_question_papers_status", "question_papers", type_="check")
    op.create_check_constraint(
        "ck_question_papers_status",
        "question_papers",
        "status IN ('uploaded', 'processing', 'review_required', 'ready', 'failed', 'archived')",
    )
    for column_name in [
        "review_completed_at",
        "document_metadata_json",
        "marking_scheme_json",
        "instructions_text",
        "exam_year",
        "exam_name",
        "mime_type",
        "file_size_bytes",
    ]:
        op.drop_column("question_papers", column_name)
