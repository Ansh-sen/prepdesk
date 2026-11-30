FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
      tesseract-ocr \
      tesseract-ocr-eng \
      tesseract-ocr-hin \
      fonts-lohit-deva && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY pyproject.toml alembic.ini ./
COPY alembic ./alembic
COPY src ./src
COPY tests ./tests

RUN pip install --no-cache-dir -e ".[dev]" && mkdir -p /app/storage

EXPOSE 8000

CMD ["sh", "-c", "alembic upgrade head && exec uvicorn prepdesk.main:app --host 0.0.0.0 --port 8000"]
