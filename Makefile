PYTHON ?= .venv/bin/python
UVICORN ?= .venv/bin/uvicorn
PYTEST ?= .venv/bin/pytest
RUFF ?= .venv/bin/ruff
MYPY ?= .venv/bin/mypy

.PHONY: install run generate-data evaluate test lint typecheck docker-build docker-up

install:
	python3 -m venv .venv
	.venv/bin/pip install --upgrade pip
	.venv/bin/pip install -e ".[dev]"

run:
	PYTHONPATH=src $(UVICORN) ilera_intelligence.main:app --host 0.0.0.0 --port 8001 --reload

generate-data:
	PYTHONPATH=src $(PYTHON) scripts/generate_synthetic_data.py

evaluate:
	PYTHONPATH=src $(PYTHON) scripts/run_evaluations.py

test:
	$(PYTEST) -v --cov=ilera_intelligence

lint:
	$(RUFF) check src tests scripts
	$(RUFF) format --check src tests scripts

typecheck:
	$(MYPY) src

docker-build:
	docker build -t ilera-intelligence:local .

docker-up:
	docker compose up --build
