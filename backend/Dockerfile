FROM python:3.12-slim

WORKDIR /app
RUN pip install --no-cache-dir uv

# Install exactly the versions in uv.lock (fails the build if the lock is stale)
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY src ./src

EXPOSE 8000
CMD ["uv", "run", "--no-sync", "uvicorn", "src.api.app:app", "--host", "0.0.0.0", "--port", "8000"]
