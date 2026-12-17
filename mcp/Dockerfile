FROM python:3.12-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY server.py client.py eval_web_search.py web_search_cases.jsonl ./
COPY tools/ ./tools/
COPY rag/ ./rag/
COPY web/ ./web/

# Uploaded files, the SQLite index and the embedding model cache live here.
ENV JARVIS_DATA_DIR=/data
RUN mkdir -p /data && chown 65534:65534 /data
VOLUME /data

USER 65534:65534
CMD ["/bin/sh", "-c", "exec python server.py"]
