# Handoff — Grudge build

**Status:** Phase 1 of 6 complete · **Last updated:** 2026-12-15
**Repo / branch:** `/Users/stevenortega/hackathons/agentic-ai-hackathon-2.0/grudge` · `memory-core` (not pushed, not merged to `main`)
**Next up:** Phase 2 — FastAPI endpoints `/act`, `/talk`, `/state`, `/graph` on top of `grudge.remember` / `grudge.react`

## Phases
| # | Phase | Status |
|---|-------|--------|
| 1 | Memory core: SDK, Decision, ontology, CLI, restart-persistence test | ✅ done |
| 2 | FastAPI endpoints: /act, /talk, /state, /graph | 🔜 next |
| 3 | Web UI with the gossip panel | pending |
| 4 | improve / forget mechanics (apology, amnesia potion) | pending |
| 5 | Aldous + Entire checkpoint memory | pending |
| 6 | Snyk scan + fixes | pending |

## Phase 1 — Memory core (2026-12-15)
**Done:** `grudge.remember(witness, event)` and `grudge.react(character, action) -> Decision`, backed by one Cognee dataset (`hollowbrook`). Gossip reaches family and friends through a graph recall; a grudge survives a process restart.
**Files touched:** `grudge/memory.py`, `grudge/sdk.py`, `grudge/__init__.py`, `data/hollowbrook_ontology.owl`, `scripts/demo_cli.py`, `tests/test_persistence.py`
**Verified by:** `../.venv/bin/python tests/test_persistence.py` from a fresh store: process A records the insult, new process B has Bram charge 2.0 and cite Mara as his cousin. Control: Hilda, never told, recalls "knows nothing about the player" and charges 1.0.
**Decisions:**
- Per-character scope is a node set (`town_lore` + `knows_<name>`), not a dataset per character: separate datasets get separate graphs, so the cousin tie and the event could not join.
- Gossip spreads at write time: `remember` asks the graph who the witness would tell, then tags the event for them. One hop only.
- One background event loop thread owns every Cognee call (`memory.submit` / `memory.run`); `remember` returns a `Future`, `flush()` waits before exit.
- `react` = `recall_for` (two scoped recalls in parallel: facts, town customs) then `decide` (one structured LLM call via Cognee's `LLMGateway`). The model is Cognee's built-in default, `openai/gpt-6-luna`: `../.env` sets no `LLM_MODEL`. The UI can call them separately to show the recalled memory.
- Ontology is a schema-only OWL file (no individuals), passed to every cognify. It is load-bearing: gossip targets are kept only if the graph types them as a Character (`memory._characters`).
**Gotchas:**
- Never ask a recall how the character feels: Cognee answers "not recorded" and the decision stays at 1.0.
- Both prompts must say who the player is (`sdk._PLAYER`); without it Hilda took the player for Corvin.
- Measured: town load ~65 s, remember ~20 s (background), react ~10-13 s (two recalls + decision). Show a "thinking" beat.
- Stores: `.cognee_store/` (demo, default) and `.cognee_test/` (test); pick one with `GRUDGE_STORE`. The graph database is single-writer: do not run two processes against the same store at once.
- `memory.reset()` wipes the whole store, including Cognee's user and dataset metadata.
- A node's `belongs_to_set` property shows only the latest tags; scoping uses the edges to the NodeSet nodes, which accumulate.
- Scoping is per entity, so a direct edge between the shared "player" node and a lore entity could leak across characters. Tested live: Hilda, given her own player event, still knew nothing of the insult to Mara (the extractor hangs events off their own event node). It depends on extraction, so recheck if a character reacts to something they were never told.
- Call `grudge.flush()` before a process exits (FastAPI lifespan shutdown). The exit hook only warns: Cognee's own exit hooks cancel work in flight.
- A background remember that fails is printed to stderr and kept in `memory.failures` (show it in `/state`).
- Recall on a store that is not loaded, or whose build failed, raises `memory.MemoryNotReady`.
- `decide()` fences the player's text in `<player_action>`; a fake "MEMORY:" typed by the player was ignored in a live check.
- Under pytest the persistence test is skipped unless `GRUDGE_LIVE_TESTS=1`. Run as a script it always bills.
**Open / blocked:**
- The demo store `.cognee_store/` has not been loaded yet (`scripts/demo_cli.py load`, billed, ~65 s).
- Every load, remember and react is a metered OpenAI call: ask Steven before running. The 10 runs approved on 2026-12-15 are used up.
- `tests/test_persistence.py` last passed before the code-review fixes. The fixed remember and react paths were checked live in a fresh process, but the test file itself has not been rerun since.
- Not done from the review: `remember()` takes one witness, so someone named in the event text only learns of it through gossip.
- `memory-core` still needs merging to `main`.
