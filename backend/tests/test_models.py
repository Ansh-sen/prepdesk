import pytest
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from prepdesk.models import Institution
from prepdesk.models import (
    Attempt,
    Base,
    Question,
    QuestionOption,
    QuestionPaper,
    Role,
    RoleAssignment,
    Test as PrepdeskTest,
    User,
)


def test_all_phase_one_models_are_registered(engine) -> None:
    expected_tables = {
        "users",
        "profiles",
        "roles",
        "role_assignments",
        "institutions",
        "exams",
        "subjects",
        "topics",
        "question_papers",
        "processing_jobs",
        "questions",
        "question_options",
        "question_topics",
        "tests",
        "test_questions",
        "attempts",
        "attempt_answers",
        "security_events",
        "bookmarks",
        "question_reports",
        "topic_performance",
        "refresh_tokens",
        "password_reset_tokens",
        "email_verification_tokens",
    }

    assert set(inspect(engine).get_table_names()) == expected_tables
    assert Base.metadata.tables.keys() == expected_tables


def test_question_relations_support_hindi_and_preserve_source_page(engine) -> None:
    with Session(engine) as session:
        user = User(email="student@example.test", password_hash="argon2id-placeholder")
        session.add(user)
        session.flush()
        paper = QuestionPaper(
            owner_user_id=user.id,
            uploaded_by_user_id=user.id,
            title="प्रतियोगी परीक्षा",
            original_filename="paper.pdf",
            storage_key="private/papers/paper.pdf",
            sha256="a" * 64,
            page_count=3,
        )
        session.add(paper)
        session.flush()
        question = Question(
            paper_id=paper.id,
            page_start=2,
            page_end=2,
            question_hi="भारत की राजधानी क्या है?",
            question_en="What is the capital of India?",
        )
        question.options.extend(
            [
                QuestionOption(option_number=0, text_hi="मुंबई", text_en="Mumbai"),
                QuestionOption(option_number=1, text_hi="नई दिल्ली", text_en="New Delhi"),
                QuestionOption(option_number=2, text_hi="कोलकाता", text_en="Kolkata"),
                QuestionOption(option_number=3, text_hi="चेन्नई", text_en="Chennai"),
            ]
        )
        session.add(question)
        session.commit()
        session.refresh(question)

        assert question.paper.title == "प्रतियोगी परीक्षा"
        assert question.page_start == 2
        assert len(question.options) == 4


def test_question_requires_a_single_owner_scope(engine) -> None:
    with Session(engine) as session:
        user = User(email="student@example.test", password_hash="argon2id-placeholder")
        institution = Institution(name="Prepdesk", slug="prepdesk")
        session.add_all([user, institution])
        session.flush()
        paper = QuestionPaper(
            owner_user_id=user.id,
            institution_id=institution.id,
            uploaded_by_user_id=user.id,
            title="Invalid scope",
            original_filename="paper.pdf",
            storage_key="private/papers/invalid.pdf",
            sha256="b" * 64,
            page_count=1,
        )
        session.add(paper)

        with pytest.raises(IntegrityError):
            session.commit()


def test_role_assignment_cannot_change_declared_role_scope(engine) -> None:
    with Session(engine) as session:
        user = User(email="admin@example.test", password_hash="argon2id-placeholder")
        role = Role(code="platform_admin", name="Platform administrator", scope="platform")
        institution = Institution(name="Prepdesk", slug="prepdesk")
        session.add_all([user, role, institution])
        session.flush()
        session.add(
            RoleAssignment(
                user_id=user.id,
                role_id=role.id,
                institution_id=institution.id,
                scope="institution",
            )
        )

        with pytest.raises(IntegrityError):
            session.commit()


def test_verified_answer_requires_a_valid_option(engine) -> None:
    with Session(engine) as session:
        user = User(email="student@example.test", password_hash="argon2id-placeholder")
        session.add(user)
        session.flush()
        paper = QuestionPaper(
            owner_user_id=user.id,
            uploaded_by_user_id=user.id,
            title="Paper",
            original_filename="paper.pdf",
            storage_key="private/papers/verified.pdf",
            sha256="c" * 64,
            page_count=1,
        )
        session.add(paper)
        session.flush()
        session.add(
            Question(
                paper_id=paper.id,
                page_start=1,
                question_en="Question",
                answer_status="verified",
                verified_option_number=None,
            )
        )

        with pytest.raises(IntegrityError):
            session.commit()


def test_attempt_pins_marking_scheme_values(engine) -> None:
    from decimal import Decimal

    with Session(engine) as session:
        user = User(email="student@example.test", password_hash="argon2id-placeholder")
        session.add(user)
        session.flush()
        paper = QuestionPaper(
            owner_user_id=user.id,
            uploaded_by_user_id=user.id,
            title="Paper",
            original_filename="paper.pdf",
            storage_key="private/papers/attempt.pdf",
            sha256="d" * 64,
            page_count=1,
        )
        test = PrepdeskTest(
            owner_user_id=user.id,
            created_by_user_id=user.id,
            title="Practice",
        )
        session.add_all([paper, test])
        session.flush()
        attempt = Attempt(
            user_id=user.id,
            test_id=test.id,
            mode="practice",
            correct_marks_snapshot=Decimal("2.00"),
            wrong_penalty_snapshot=Decimal("0.50"),
            unanswered_marks_snapshot=Decimal("0.00"),
        )
        session.add(attempt)
        session.commit()
        session.refresh(attempt)

        assert attempt.correct_marks_snapshot == Decimal("2.00")
        assert attempt.wrong_penalty_snapshot == Decimal("0.50")

