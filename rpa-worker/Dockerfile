FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

ENV PYTHONUNBUFFERED=1
ENV RPA_WORKER_PORT=8103

EXPOSE 8103

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8103"]
