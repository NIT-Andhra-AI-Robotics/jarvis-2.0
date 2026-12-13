FROM python:3.15-slim-bookworm

ENV PYTHON_LAZY_IMPORTS=all

RUN groupadd --gid 10001 sandbox \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin sandbox

WORKDIR /work

RUN touch /work/main.py && chmod 0644 /work/main.py

USER 10001:10001
