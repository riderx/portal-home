# syntax=docker/dockerfile:1.7
# Multi-arch (linux/amd64, linux/arm64): every native dependency (ntgcalls, av, aiortc deps,
# kuricrypt, numpy) ships manylinux_2_28 wheels for both, so no compiler is needed.
#   docker buildx build --platform linux/amd64,linux/arm64 -t portal-bridge .
FROM python:3.13-slim-bookworm AS base

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/app/.venv

COPY --from=ghcr.io/astral-sh/uv:0.13.7 /uv /usr/local/bin/uv

WORKDIR /app

# Dependencies first (cached layer)
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-install-project

# Application
COPY bridge ./bridge
COPY tools ./tools

RUN useradd --system --uid 10001 --home /app bridge \
    && mkdir -p /data && chown bridge /data
USER bridge

ENV PATH="/app/.venv/bin:$PATH" \
    DATA_DIR=/data \
    PORT=8080

VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import os,urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\",\"8080\")}/health', timeout=4)" || exit 1

CMD ["python", "-m", "bridge.main"]
