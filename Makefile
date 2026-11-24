.PHONY: install dev-backend dev-frontend benchmark test docker-up docker-down

install:
	cd backend && uv venv --python 3.12 --allow-existing && uv sync --extra dev
	cd frontend && pnpm install

dev-backend:
	cd backend && uv run uvicorn src.api.app:app --host 0.0.0.0 --port 8000 --reload

dev-frontend:
	cd frontend && pnpm dev --port 5173

benchmark:
	cd backend && uv run python -m src.evaluation.benchmark

test:
	cd backend && uv run pytest -v

docker-up:
	docker compose up --build

docker-down:
	docker compose down
