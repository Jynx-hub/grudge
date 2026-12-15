# Handoff — Grudge build

**Status:** Phase 4 of 6 complete (1, 2 and 4 done; 3 is on the UI branch) · **Last updated:** 2026-12-15
**Repo / branch:** `/Users/stevenortega/hackathons/agentic-ai-hackathon-2.0/grudge-core` · `core-next` (not pushed, not merged to `main`)
**Next up:** merge `core-next` with the UI branch's `web/`, then Phase 5 — Aldous + an Entire checkpoint loaded into Cognee

## Phases
| # | Phase | Status |
|---|-------|--------|
| 1 | Memory core: SDK, Decision, ontology, CLI, restart-persistence test | ✅ done |
| 2 | FastAPI endpoints: /api/act, /api/state, /api/graph, /api/reset | ✅ done |
| 3 | Web UI with the gossip panel | on the UI branch (`web/`) |
| 4 | improve / forget mechanics (apology, favor, amnesia potion) | ✅ done |
| 5 | Aldous + Entire checkpoint memory | 🔜 next |
| 6 | Snyk scan + fixes | pending |

## Phase 1 — Memory core (2026-12-15)
**Done:** `grudge.remember(witness, event)` and `grudge.react(character, action) -> Decision`, backed by one Cognee dataset (`hollowbrook`). Gossip reaches family and friends through a graph recall; a grudge survives a process restart.
**Files touched:** `grudge/memory.py`, `grudge/sdk.py`, `grudge/__init__.py`, `data/hollowbrook_ontology.owl`, `scripts/demo_cli.py`, `tests/test_persistence.py`
**Verified by:** `../.venv/bin/python tests/test_persistence.py` from a fresh store: process A records the insult, new process B has Bram charge 2.0 and cite Mara as his cousin. Control: Hilda, never told, recalls "knows nothing about the player" and charges 1.0.
**Decisions:**
- Per-character scope is a node set (`town_lore` + `knows_<name>`), not a dataset per character: separate datasets get separate graphs, so the cousin tie and the event could not join.
- Gossip spreads at write time: `remember` asks the graph who the witness would tell, then tags the event for them. One hop only.
- One background event loop thread owns every Cognee call (`memory.submit` / `memory.run`); `remember` returns a `Future`, `flush()` waits before exit.
- `react` = `recall_for` (two scoped recalls in parallel: facts, town customs) then `decide` (one structured LLM call via Cognee's `LLMGateway`, model from `../.env`). The UI can call them separately to show the recalled memory.
- Ontology is a schema-only OWL file (no individuals), passed to every cognify.
**Gotchas:**
- Never ask a recall how the character feels: Cognee answers "not recorded" and the decision stays at 1.0.
- Both prompts must say who the player is (`sdk._PLAYER`); without it Hilda took the player for Corvin.
- Measured: town load ~65 s, remember ~20 s (background), react ~10-13 s (two recalls + decision). Show a "thinking" beat.
- Stores: `.cognee_store/` (demo, default) and `.cognee_test/` (test); pick one with `GRUDGE_STORE`. The graph database is single-writer: do not run two processes against the same store at once.
- `memory.reset()` wipes the whole store, including Cognee's user and dataset metadata.
- A node's `belongs_to_set` property shows only the latest tags; scoping uses the edges to the NodeSet nodes, which accumulate.
- Scoping is per entity: once a character knows any player event, edges between the shared "player" node and lore entities can become visible to them. Not seen in the demo path.
**Open / blocked:** see the latest phase below.

## Phases 2 and 4 — API, amends, amnesia, isolation (2026-12-15)
**Done:**
- `grudge.apologize` / `grudge.favor`: the event is recorded like any other, and the recalled grudge gets negative session feedback that `cognee.improve()` turns into lower `feedback_weight` on its graph elements.
- `grudge.drink_amnesia`: `cognee.forget()` on every runtime record in the drinker's node set; the other knowers get the record back under their own node sets.
- `server.py`: the four `/api` endpoints, serving `web/` at `/` when the folder exists. `make run`.
- Tests: isolation, Cognee-off, improve, forget, server (HTTP end to end). `make test` runs all six in order. Isolation, forget and reset are also checked on the graph itself with `memory.in_scope(character)`, no LLM.
**Files touched:** `grudge/memory.py`, `grudge/sdk.py`, `grudge/town.py`, `grudge/__init__.py`, `server.py`, `tests/*`, `data/town_lore.md` (map symbols), `scripts/list_characters.py`, `Makefile`, `requirements.txt`, `README.md`
**Verified by:** `../.venv/bin/python tests/run_all.py` from a fresh store, 6/6 passed (about 6 min): Bram 2.0 after a restart citing Mara; Hilda 1.0 with nothing about the player in her part of the graph, Oswin 2.0; Bram 1.0 with recall off and 2.0 with it on; Mara 2.0 -> 1.0 after an apology with 21 graph elements down-weighted; Bram 1.0 with no memories after the potion while Oswin still remembers; the API loop over HTTP including a server restart.
**Decisions:**
- Every recall runs in its own throwaway Cognee session. With the session cache on (Cognee's default), a recall without a session id shares one default session per dataset and gets its earlier Q&A as "Previous conversation". That leaked one character's answers to another and brought a forgotten grudge back.
- After every cognify and every improve, `memory._seal()` keeps a record's content inside its node sets. Cognee scopes by node, which let two things out: (1) an entity has one description, overwritten on each cognify, so the lore's "Mara" node told the whole town about the insult and still did after a forget: an entity mentioned by records with different audiences now keeps only its name; (2) an edge like "Mara told Bram" joins two nodes everyone has, so everyone could read it: an edge visible to anyone outside its record's audience is deleted, using Cognee's per-edge ownership (`find_edge_source_refs_by_data`). Lore-owned edges (cousins, rivals) are never touched.
- `improve()` persists the feedback session's Q&A as a document outside every character's scope. It is forgotten again right after improve; the lowered feedback weights stay.
- `AUTO_FEEDBACK=false` and `IMPROVE_STAGES_DISABLED=distill_sessions` are set in `memory.py` (one fewer LLM call per recall; no lessons written outside the characters' node sets).
- Runtime records carry the marker node set `live_events`. Amnesia and reset only ever forget those; lore and past events stay.
- A record is one stored item shared by its knowers, so amnesia = forget the item, then re-add it for the others and cognify. For a few seconds the others do not have it.
- Amnesia forgets everything the drinker knows about the player, not "one grudge" picked out of several.
- `/api/reset` makes the town forget the player (seconds). It does not wipe and reload the store (65 s).
- `/api/state` prices are the latest decision per character. The server asks every character once at startup (`GRUDGE_WARM=0` skips it) and re-asks the witness and whoever was told when an event is stored. Before a character has been asked: 1.0 and mood `unknown`.
- The decision prompt now lets PLAYER ACTION count as something the character is witnessing. Before, an insulted character with an empty memory answered like a stranger ("What can I get for you?") until the event was stored. An ordinary request with an empty memory is still a stranger at 1.0, which is what the Cognee-off test checks.
- `memory.is_loaded()` means Cognee reports the last cognify COMPLETED, not just that the dataset exists, so a load that was cut short is picked up again on the next server start (`load_town()` on a complete store adds nothing: 6 rows before and after, 7 s).
- Free-text actions are sorted into insult / buy / apologize / favor / amnesia / other by one small LLM call. Only the exact forms `keyword` and `keyword: words` skip it.
- Cast name, role and emoji come from `data/town_lore.md` (`grudge/town.py`); the emoji are a new "Town map symbols" section there.
- `highlight` is the gossip path read from Cognee's stored records: whoever told the deciding character (if the decision cites them), then that character.
**Gotchas:**
- The lore file changed, so a store loaded before this phase lacks the symbols section. Reload it (`scripts/demo_cli.py reset` then `load`).
- An apology takes about 45 s in the background (recall, record, cognify, improve); an insult about 20 s.
- The UI's potion button sends "I buy the amnesia potion from Wenna and drink it." to Wenna. The player is the drinker there, so no character forgets anything. To make a character forget, send `{character: <who drinks>, action: "amnesia"}` or name the drinker in the text.
- Deleting records resets the feedback weights on what is re-added.
- The seal is conservative: gossip edges between two well-known characters ("Mara told Bram", "Hilda banned Corvin") are removed from the graph, so `/api/graph` does not show them. Who told whom is still in each record's chunk (what recall reads) and in `memory.live_records()` (what `highlight` uses).
- The phase 1 note "scoping is per entity" is what the seal closes. The check is `memory.in_scope(character)`: all the text a character's recalls can reach.
- `forget` needs the data rows: stores made before this phase have no `live_events` tag, so their runtime records are never forgotten.
**Open / blocked:**
- The demo store `.cognee_store/` has not been loaded yet (`make load`, billed, ~65 s). `make run` loads it on first start.
- Every load, remember, react and server start is metered OpenAI: ask Steven before running.
- `core-next` is not pushed or merged.
