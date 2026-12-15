# Grudge. The shared venv lives one directory up; every target but `characters` calls the LLM (metered).
PY := ../.venv/bin/python
PORT ?= 8000

.PHONY: run load test characters

run:  ## start the web API (and the UI, once web/ exists) on http://localhost:$(PORT)
	$(PY) -m uvicorn server:app --port $(PORT)

load:  ## load the town's lore and past events into the demo store (~65 s)
	$(PY) scripts/demo_cli.py load

test:  ## run every test in order on the test store (~5 min)
	$(PY) tests/run_all.py

characters:  ## list the cast from data/town_lore.md
	$(PY) scripts/list_characters.py
