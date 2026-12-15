FROM ghcr.io/astral-sh/uv:0.13.13 AS uv
FROM python:3.12.16-slim
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_PROJECT_ENVIRONMENT=/opt/venv PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project && useradd --uid 10001 --no-create-home codepilot
COPY contracts /srv/contracts
COPY backend/app ./app
USER 10001
EXPOSE 8765
# Hosting platforms (e.g. Render) inject PORT; locally and in Compose it defaults to 8765.
HEALTHCHECK --interval=15s --timeout=3s CMD sh -c "python -c \"from urllib.request import urlopen; urlopen('http://127.0.0.1:${PORT:-8765}/healthz', timeout=2).read()\""
CMD ["sh","-c","exec /opt/venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8765} --workers 1 --ws-max-size 1600000 --no-access-log"]
