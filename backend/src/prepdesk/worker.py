import logging
import signal
import time

from sqlalchemy import select, update
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from prepdesk.core.config import get_settings, validate_runtime_settings
from prepdesk.db.session import get_engine
from prepdesk.documents.pipeline import DocumentPipelineService
from prepdesk.models.content import ProcessingJob, QuestionPaper

logger = logging.getLogger(__name__)


def recover_interrupted_jobs(engine: Engine) -> int:
    """Requeue any jobs left in 'processing' state after an unexpected worker restart."""
    with Session(engine) as session:
        interrupted = session.scalars(
            select(ProcessingJob).where(ProcessingJob.status == "processing")
        ).all()
        if not interrupted:
            return 0
        for job in interrupted:
            job.status = "queued"
            job.current_stage = "requeued_after_restart"
            job.retry_count += 1
            paper = session.get(QuestionPaper, job.paper_id)
            if paper is not None and paper.status == "processing":
                paper.status = "uploaded"
        session.commit()
        return len(interrupted)


def claim_next_job(engine: Engine):
    """Claim one queued processing job safely using SKIP LOCKED when supported."""
    with Session(engine) as session:
        stmt = (
            select(ProcessingJob)
            .where(ProcessingJob.status == "queued")
            .order_by(ProcessingJob.created_at.asc())
            .limit(1)
        )
        if engine.dialect.name == "postgresql":
            stmt = stmt.with_for_update(skip_locked=True)
        job = session.scalar(stmt)
        if job is None:
            return None
        job.status = "processing"
        job.current_stage = "reading_pdf"
        session.commit()
        return job.id


def process_pending_jobs(engine: Engine, *, limit: int | None = None) -> int:
    """Drain queued jobs (used by both the worker loop and integration tests)."""
    pipeline = DocumentPipelineService(get_settings())
    factory = sessionmaker(bind=engine)
    processed = 0
    while limit is None or processed < limit:
        job_id = claim_next_job(engine)
        if job_id is None:
            break
        pipeline.process_job(factory, job_id, engine=engine)
        processed += 1
    return processed


def run_worker() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )
    settings = validate_runtime_settings(get_settings())
    engine = get_engine()
    pipeline = DocumentPipelineService(settings)
    factory = sessionmaker(bind=engine)

    recovered = recover_interrupted_jobs(engine)
    if recovered:
        logger.info("Recovered %s interrupted processing job(s) back to queued.", recovered)

    running = True

    def _stop(_signum, _frame) -> None:
        nonlocal running
        logger.info("Worker shutdown requested.")
        running = False

    signal.signal(signal.SIGINT, _stop)
    signal.signal(signal.SIGTERM, _stop)

    logger.info("Prepdesk document worker started (OCR=%s).", settings.ocr_languages)
    while running:
        try:
            job_id = claim_next_job(engine)
            if job_id is not None:
                logger.info("Processing document job %s", job_id)
                pipeline.process_job(factory, job_id)
                continue
        except Exception:
            logger.exception("Unexpected error in worker loop.")
        time.sleep(1.0)


if __name__ == "__main__":
    run_worker()
