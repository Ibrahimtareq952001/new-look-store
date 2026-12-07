FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /uvx /bin/
ENV UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1 UV_PYTHON_DOWNLOADS=never
WORKDIR /srv
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --locked --no-dev --no-install-project
COPY app ./app
ENV PATH="/srv/.venv/bin:$PATH"
# rembg keeps its model weights here; compose mounts the aimodels volume on it.
ENV U2NET_HOME=/models
# numba (via rembg/pymatting) caches compiled code; app has no home and the source tree is root-owned.
ENV NUMBA_CACHE_DIR=/tmp/numba
RUN useradd --system --uid 10001 --no-create-home app && mkdir -p /models && chown app /models
USER app
EXPOSE 8080
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
