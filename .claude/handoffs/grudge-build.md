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
| 5 | Aldous + Entire checkpoint memory | ✅ done on branch `aldous` (not merged) |
| 6 | Snyk scan + fixes | pending |

## Side branch — Ontology grounding (2026-12-15, worktree `../grudge-ontology`, branch `ontology`)
**Done:** The OWL file now drives extraction as well as labelling it. `grudge/ontology.py` reads `data/hollowbrook_ontology.owl` and renders its classes, ties and comments into cognify's `custom_prompt`; the same file still goes to `ontology_file_path`. The stored graph holds grounded Character, Family, Event, Grudge, Town and Custom entities and uses the ontology's edge names.
**Files touched:** `data/hollowbrook_ontology.owl`, `grudge/ontology.py` (new), `grudge/memory.py` (one import, two arguments in `_cognify`), `tests/test_ontology.py` (new), `judge.md` (bonus row)
**Verified by:** `../.venv/bin/python tests/test_persistence.py` (full): Bram charges 2.0, cites the insult, the cousin tie and the doubling custom. Then `../.venv/bin/python tests/test_ontology.py --reuse` on that store: 9 characters, 7 events, 6 customs, 2 grudges, 2 families, 1 town; 41 of 70 entity edges named by the ontology; `mara -cousin_of-> bram`. Before this branch: 0 families, 0 grudges, 5 of 76.
**Decisions:**
- Cognee 1.6.13's ontology support only matches extracted entity types to class names after extraction. It never shows the file to the extractor and ignores property domain and range. So the file is also rendered into the prompt.
- No custom DataPoint `graph_model`: that path skips the ontology resolver and does not copy the chunk's node sets onto entities, which per-character scoping needs.
- No direct `told` or `holds_grudge_against` edge between two Characters. Every character's scope holds every Character node, so such an edge would leak an event. A grudge is a Grudge node: `holder -holds_grudge-> grudge -against-> target`, plus `caused_by` and `softened_by` to Events and `severity` in the node description.
- `toldAbout` is now `heardAbout` (Character -> Event). Town customs are `Custom` nodes tied to the `Town` by `custom_of`.
**Gotchas:**
- The ontology's `rdfs:comment` texts are prompt text. Editing one changes extraction: rerun both tests after any change.
- Edge names in the graph are the snake_case of the OWL names (`holdsGrudge` -> `holds_grudge`). Read them through `ontology.load(memory.ONTOLOGY)`, e.g. `.within("kin_of")` for the family ties, rather than listing them in code.
- `ontology.instances(nodes, edges, vocabulary)` and `ontology.links(..., "Grudge")` take the graph engine's `get_graph_data()` output: use them for `/graph` and `/state` to colour nodes by class and list who holds a grudge against whom.
- Cognee overwrites a node's description with the newest extraction. A Character named in a later event can end up described by its bare name; its trade and ties stay on the edges.
- The insult now creates `maras grudge against the player`. `forget` and `improve` can target that node.
- `tests/test_ontology.py` without `--reuse` wipes and reloads `.cognee_test` (billed). With `--reuse` it only reads the graph.
**Open / blocked:** `ontology` is not merged. It touches `_cognify` in `memory.py`, which `core-next` may also edit. Read-time query grounding (`ONTOLOGY_FILE_PATH`) was left off: it pins class nodes as recall seeds and was not checked against per-character scoping.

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

## Phase 5 — Aldous + Entire checkpoint memory (2026-12-15)
**Done:** `grudge.ask_aldous(question) -> ChronicleAnswer {answer, checkpoint_id, sources}`. Entire checkpoint `01M9XM27TYCTW1GG7N7MKY78JA` (commit `9b65d12`) is a third Cognee source in its own dataset, `chronicle`. `memory.load_town()` now also calls `memory.load_chronicle()`. CLI: `scripts/demo_cli.py aldous "<question>"`.
**Files touched:** `data/checkpoint_01M9XM27TYCTW1GG7N7MKY78JA.md`, `grudge/historian.py`, `grudge/memory.py` (one hunk after `load_town`), `grudge/__init__.py`, `scripts/demo_cli.py`, `tests/test_aldous.py`
**Verified by:** `../.venv/bin/python tests/test_aldous.py` from a fresh store `.cognee_test_aldous`: process A loads only the chronicle, new process B asks "How was this town built? Why does each villager only know what they saw?". The answer names "per-character memory through Cognee node sets", cites the checkpoint ID, and lists the commit and repo URL as sources. Passed twice with `--reuse`. Control: on an empty store `ask_aldous` raises `LookupError` before any model call.
**Decisions:**
- The chronicle is its own dataset, so its own graph: villagers cannot recall build notes and Aldous cannot recall town gossip.
- `checkpoint_id` and `sources` are fields of the recall's structured answer (`response_model`), not read from the file name or a constant.
- `HYBRID_COMPLETION`, so the entry's passages reach the answer and the ID is quoted from the text.
- The system prompt holds no build facts. It tells Aldous to name a decision word for word as the chronicle names it; without that he paraphrased and never said "per-character memory".
- The data file names no villager's relatives, so family ties stay authored only in the two town sources.
**Gotchas:**
- `ask_aldous` returns a Pydantic model: use `.model_dump()` in the API.
- It raises `LookupError` when the chronicle is not loaded; the server should turn that into a clear response.
- A store loaded before this branch has no chronicle: run `memory.load_chronicle()` once (billed, about 40 s) instead of a full reload.
- Measured: chronicle load ~40 s, `ask_aldous` ~10 s.
- The first line of each `data/checkpoint_*.md` is the bare checkpoint ID; new checkpoint files are picked up by glob.
**Open / blocked:**
- Not wired to the server or the web UI (out of scope here): add an endpoint that calls `grudge.ask_aldous`.
- `aldous` is not merged or pushed. `memory.py` will need a merge with the other branches (the change is one block after `load_town`).
- The demo store `.cognee_store/` still needs its load, which now includes the chronicle.
