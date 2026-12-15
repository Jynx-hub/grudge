# Grudge. The shared venv lives one directory up; run, load and test call the LLM (metered).
PY := ../.venv/bin/python
PORT ?= 8000

.PHONY: run load test characters serve-install serve-uninstall serve-status serve-logs serve-check serve-refresh

run:  ## start the web API (and the UI, once web/ exists) on http://localhost:$(PORT)
	$(PY) -m uvicorn server:app --port $(PORT)

load:  ## load the town's lore and past events into the demo store (~65 s)
	$(PY) scripts/demo_cli.py load

test:  ## run every test in order on the test store (~5 min)
	$(PY) tests/run_all.py

characters:  ## list the cast from data/town_lore.md
	$(PY) scripts/list_characters.py

# Always on: a LaunchAgent (dev.grudge.server) keeps the server up on http://localhost:8000.
# It runs the live checkout ../grudge-live on its own store, with no warm-up recalls.

serve-install:  ## render the plist into ~/Library/LaunchAgents, load it and check it answers
	scripts/serve.sh install

serve-uninstall:  ## unload the service and remove its plist (checkout, store and logs stay)
	scripts/serve.sh uninstall

serve-status:  ## the service, the port, the live checkout and where the store and logs are
	scripts/serve.sh status

serve-logs:  ## the last lines of ~/Library/Logs/grudge/server.log (FOLLOW=1 keeps reading)
	scripts/serve.sh logs

serve-check:  ## fail unless the service is loaded and /api/state lists the characters
	scripts/serve.sh check

serve-refresh:  ## move ../grudge-live to the local main and restart the service
	scripts/serve.sh refresh
