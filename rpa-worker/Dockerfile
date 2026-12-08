FROM python:3.11-slim

WORKDIR /app

COPY rpa-worker/requirements.txt .
RUN pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt

COPY rpa-worker/ .
COPY data/ ./data/
COPY artifacts/ ./artifacts/

ENV PYTHONUNBUFFERED=1
ENV RPA_WORKER_PORT=8103

EXPOSE 8103

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8103"]
