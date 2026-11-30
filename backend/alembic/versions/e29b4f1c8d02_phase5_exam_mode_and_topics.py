"""phase 5 exam mode timing, integrity events, evaluation summaries, and topic classification

Revision ID: e29b4f1c8d02
Revises: d15a7e8c9b01
Create Date: 2026-11-30
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "e29b4f1c8d02"
down_revision: Union[str, None] = "d15a7e8c9b01"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("tests", sa.Column("exam_mode_config_json", sa.JSON(), nullable=True))

    op.add_column("attempts", sa.Column("submission_reason", sa.String(length=40), nullable=True))
    op.add_column("attempts", sa.Column("evaluated_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("attempts", sa.Column("evaluation_summary_json", sa.JSON(), nullable=True))
    op.create_check_constraint(
        "ck_attempts_submission_reason",
        "attempts",
        "submission_reason IS NULL OR submission_reason IN ('manual', 'time_expired', 'integrity_violation', 'system_auto')",
    )

    op.add_column(
        "attempt_answers",
        sa.Column("is_marked_for_review", sa.Boolean(), server_default=sa.text("(false)"), nullable=False),
    )
    op.add_column(
        "attempt_answers",
        sa.Column("is_visited", sa.Boolean(), server_default=sa.text("(false)"), nullable=False),
    )

    op.drop_constraint("ck_security_events_type", "security_events", type_="check")
    op.create_check_constraint(
        "ck_security_events_type",
        "security_events",
        "event_type IN ('visibility_hidden', 'window_blur', 'fullscreen_exit', "
        "'fullscreen_enter', 'tab_switch', 'reconnected', 'copy_attempt', "
        "'paste_attempt', 'context_menu_attempt', 'route_leave_attempt', 'exam_started')",
    )

    op.add_column("questions", sa.Column("difficulty", sa.String(length=30), nullable=True))
    op.add_column("questions", sa.Column("topic_metadata_json", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("questions", "topic_metadata_json")
    op.drop_column("questions", "difficulty")

    op.drop_constraint("ck_security_events_type", "security_events", type_="check")
    op.create_check_constraint(
        "ck_security_events_type",
        "security_events",
        "event_type IN ('visibility_hidden', 'window_blur', 'fullscreen_exit', "
        "'reconnected', 'copy_attempt', 'paste_attempt')",
    )

    op.drop_column("attempt_answers", "is_visited")
    op.drop_column("attempt_answers", "is_marked_for_review")

    op.drop_constraint("ck_attempts_submission_reason", "attempts", type_="check")
    op.drop_column("attempts", "evaluation_summary_json")
    op.drop_column("attempts", "evaluated_at")
    op.drop_column("attempts", "submission_reason")

    op.drop_column("tests", "exam_mode_config_json")
