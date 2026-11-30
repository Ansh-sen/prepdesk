"""phase 4 practice config and 10-option attempt answer range

Revision ID: d15a7e8c9b01
Revises: c94f1a2b3d4e
Create Date: 2026-11-30
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d15a7e8c9b01"
down_revision: Union[str, None] = "c94f1a2b3d4e"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("attempts", sa.Column("practice_config_json", sa.JSON(), nullable=True))

    op.drop_constraint("ck_attempt_answers_selected_option", "attempt_answers", type_="check")
    op.create_check_constraint(
        "ck_attempt_answers_selected_option",
        "attempt_answers",
        "selected_option_number IS NULL OR selected_option_number BETWEEN 0 AND 9",
    )

    op.drop_constraint("ck_attempt_answers_correct_option", "attempt_answers", type_="check")
    op.create_check_constraint(
        "ck_attempt_answers_correct_option",
        "attempt_answers",
        "correct_option_number_snapshot IS NULL OR correct_option_number_snapshot BETWEEN 0 AND 9",
    )


def downgrade() -> None:
    op.drop_constraint("ck_attempt_answers_correct_option", "attempt_answers", type_="check")
    op.create_check_constraint(
        "ck_attempt_answers_correct_option",
        "attempt_answers",
        "correct_option_number_snapshot IS NULL OR correct_option_number_snapshot BETWEEN 0 AND 3",
    )

    op.drop_constraint("ck_attempt_answers_selected_option", "attempt_answers", type_="check")
    op.create_check_constraint(
        "ck_attempt_answers_selected_option",
        "attempt_answers",
        "selected_option_number IS NULL OR selected_option_number BETWEEN 0 AND 3",
    )

    op.drop_column("attempts", "practice_config_json")
