.PHONY: help install dev-backend dev-frontend test lint build docker-up docker-down

help:
	@echo "NyayaSetu Odisha (TX-LAW-01) Developer Commands:"
	@echo "  make install       Install Python & Frontend dependencies"
	@echo "  make dev-backend   Start FastAPI backend on http://localhost:8000"
	@echo "  make dev-frontend  Start React + Vite frontend on http://localhost:5173"
	@echo "  make test          Run pytest invariant suite"
	@echo "  make lint          Run frontend oxlint & TypeScript check"
	@echo "  make build         Build production frontend bundle"
	@echo "  make docker-up     Launch full stack with Docker Compose"
	@echo "  make docker-down   Stop Docker Compose stack"

install:
	pip install -r requirements.txt
	cd frontend && npm ci

dev-backend:
	uvicorn src.app.main:app --reload --host 127.0.0.1 --port 8000

dev-frontend:
	cd frontend && npm run dev

test:
	pytest

lint:
	cd frontend && npm run lint

build:
	cd frontend && npm run build

docker-up:
	docker compose up --build -d

docker-down:
	docker compose down
