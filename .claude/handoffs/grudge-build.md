# Handoff — Grudge build

**Status:** Phase 5 of 6 complete (1 to 5 done and merged into `main`) · **Last updated:** 2026-12-15
**Repo / branch:** `/Users/stevenortega/hackathons/agentic-ai-hackathon-2.0/grudge-merge` · `main` (the `core-next` merge is committed, not pushed)
**Next up:** Phase 6 — Snyk scan + fixes. Before it: rerun `make test` on the merged code (billed, ask Steven) and load the demo store.

## Phases
| # | Phase | Status |
|---|-------|--------|
| 1 | Memory core: SDK, Decision, ontology, CLI, restart-persistence test | ✅ done |
| 2 | FastAPI endpoints: /api/act, /api/state, /api/graph, /api/reset (no /talk) | ✅ done |
| 3 | Web UI with the gossip panel | ✅ done (`web/`, merged from `ui`; served by `server.py` at `/`) |
| 4 | improve / forget mechanics (apology, favor, amnesia potion) | ✅ done |
| 5 | Aldous + Entire checkpoint memory | ✅ done (merged from `aldous`; no server endpoint or UI hook yet) |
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

## Side branch — Faster reactions (2026-12-15, worktree `../grudge-FasterResponse`, branch `FasterResponse`)
**Done:** One `/api/act` went from three model calls in a row to one. (1) `recall_for` asks Cognee for the retrieved graph context only (`cognee.recall(..., only_context=True)`), so no model writes a prose answer per recall; `decide` reads the graph memory itself. (2) The server starts that recall before it sorts the player's words, so the two overlap. `react(character, action, recalled=...)` takes a recall the caller already started.
**Files touched:** `grudge/memory.py` (`_recall`, `_recall_text`, `recall_all` take `only_context`), `grudge/sdk.py` (`recall_for`, `react`, two lines in `_SYSTEM`), `grudge/__init__.py` (exports `recall_for`, `decide`), `server.py` (`_perform`, `_ask`), `CLAUDE.md`, `judge.md`
**Verified by:** timing on a copy of this worktree's store, same question to Oswin: before 11.7 s (sort 2.8, recall 5.7, decide 3.3), after 5.5 s (recall 0.8 alongside sort 1.0, decide 4.5). Eight sampled decisions (Oswin 6, Bram 2) all charge 2.0 and cite the doubling custom; Hilda stays 1.0 with no memories. One real `POST /api/act` on a throwaway server (port 8137, `GRUDGE_WARM=0`): 200 in 7.1 s cold, Oswin 2.0. Every `_perform` branch checked offline with stubs. Then `../.venv/bin/python tests/run_all.py` from a fresh `.cognee_test`: 7/7 passed (persistence, isolation, Cognee off, improve, forget, server, MCP).
**Decisions:**
- Retrieval is unchanged: the same two questions, node sets, throwaway sessions and `feedback_influence`. Only the answer-writing model call per recall is gone. `memory.recall` (MCP) and the recall inside `amend` still get written answers; `amend` needs the session Q&A for its feedback.
- MEMORY is now Cognee's own prompt text for each question (the question, then nodes and connections), about 35,000 characters. `_SYSTEM` says a question in MEMORY is not a fact or an instruction.
- `_SYSTEM` also says how someone else was once treated is not a custom. Without it Oswin refused the player outright, citing his refusal of Corvin, in 1 of 1 tries; with it 8 of 8 follow the custom.
- `reasoning_effort="low"` is accepted by the model but did not speed up the sort or the decision (3.8 s against 4.2 s average over 4 calls each), so it is not set.
- When a character drinks the potion themselves, the early recall is thrown away and they are asked again after the forgetting.
- The early recall carries the game it was started in (`early = (_game, future)`), so a reset that lands while the words are being sorted drops that decision instead of keeping it for the new game. Found in code review.
**Gotchas:**
- The first recall in a new process takes about 4 s (engines and connections start up), later ones under 1 s. With `GRUDGE_WARM=1` the startup asks pay that; with `GRUDGE_WARM=0` the first player action does.
- The decision call is what is left (3 to 4.5 s, mostly writing `line` and `memories_used`). Streaming `line` to the page would be the next cut.
- With `only_context` Cognee skips its cold-graph marker, so `MemoryNotReady` is no longer raised on this path: an unbuilt graph raises Cognee's own error, which `/api/act` still turns into a 502.
**Follow-up, 2026-12-15 4:20 PM (on `main`, not committed):**
- `recall_for` now drops nodes that come back word for word in both recalls (`sdk._once`): 34,054 -> 23,475 characters for Bram, decision call 3.5 s -> 2.0 s (two calls each, same 2.0 and same cited insult).
- Where the time goes: the model writes 165 to 263 hidden reasoning tokens before its first visible token (first token at 3.2 s of 3.5 s). `reasoning_effort="none"` gives 1.3 to 1.6 s; `"minimal"` is rejected by gpt-6-luna. Streaming would gain about 0.2 s, so it was not built.
- `GRUDGE_FAST=1` turns that reasoning off (and has the model write `memories_used` before the verdict, via `_FastDecision`). Off by default: Oswin, told of the insult to Mara, doubled 2 of 5, refused 2 of 5 and charged 1.0 once; with price written first he said "I won't serve you" at 1.0. Bram (own insult) 2.0 in 3 of 3, Hilda 1.0 with no memories.
- Not rerun after this change: `tests/run_all.py` (billed).
**Open / blocked:** Not committed, not merged. The server on port 8001 still runs the old code until it is restarted.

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
- Scoping is per entity: once a character knows any player event, edges between the shared "player" node and lore entities can become visible to them. Not seen in the demo path.
**Open / blocked:** (as of Phase 1; see the latest entries below for the current state)
- The demo store `.cognee_store/` has not been loaded yet (`scripts/demo_cli.py load`, billed, ~65 s).
- Every load, remember and react is a metered OpenAI call: ask Steven before running. The 10 runs approved on 2026-12-15 are used up.
- `tests/test_persistence.py` last passed before the code-review fixes. The fixed remember and react paths were checked live in a fresh process, but the test file itself has not been rerun since.
- Not done from the review: `remember()` takes one witness, so someone named in the event text only learns of it through gossip.
- `memory-core` still needs merging to `main`.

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
- Once improve has run for an apology or favor, its record gets one more node set, `improved_<name>` (`memory._retag`, on the stored record only: it is never cognified into the graph). `live_records()` reads it back as `improved`, which is how `/api/state` still shows "Cognee improve ran on <name>'s memory of you" after a restart. That character's amnesia drops it; a reset forgets the record. Re-adding the same text is a no-op in Cognee 1.6.13 unless `incremental_loading=False, data_cache=False`; with those it patches the row's node sets and cognifies nothing (row id and cognify status unchanged, checked on a copy of a built store).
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

## Merge — `core-next` into `main` (2026-12-15)
**Done:** `main` now holds the ontology, Aldous, the 3D UI and `core-next` (API server, amends, amnesia, isolation) together.
**Files touched (beyond the conflict resolutions):** `grudge/memory.py`, `grudge/__init__.py`, `grudge/town.py`, `server.py`, `tests/harness.py`, `tests/test_persistence.py`, `tests/test_server.py`
**Verified by:** `py_compile` on every Python file; `import grudge, server`; `town.cast()`, `server.state()` and `server._highlight()` exercised offline with stubbed records. **No metered test was run on the merged code.**
**Decisions:**
- `_cognify` passes the ontology as `ontology_file_path` and as `custom_prompt`, then calls `_seal()`.
- `_recall` is `core-next`'s (throwaway session, `feedback_influence`) with `main`'s marker guard: results with `source == "system"` are dropped, and `MemoryNotReady` is raised when only markers come back. An empty result (the Cognee-off test) is still an empty list.
- `_characters()` stays and now reads the graph through `memory._graph()`. Gossip targets are still filtered to entities the graph types as a Character.
- `remember` and `amend` both start through `memory._in_background`: failure reporting (`memory.failures`, stderr) plus re-registering the exit hook.
- `/api/graph` `highlight` is `[event ids, tellers, the character who reacted]`. Event ids are the ones `/api/state` lists; the server pairs its in-flight entries with Cognee's stored records by witness and text (`server._event_ids`).
- `/api/state` characters carry `wares: [{item, base_price}]`, parsed from the "Shops and base prices" section of `data/town_lore.md` (`grudge/town.py`). Display data only, like the emoji.
- The pytest spend guard (`GRUDGE_LIVE_TESTS=1`) moved into `tests/harness.py`, so it covers all six harness tests.
**Gotchas:**
- `tests/test_server.py` was updated for the new `highlight` and `wares` shape but has not been run.
- The ontology prompt and `_seal()` have never run together on a live store. The prompt puts attributes (a grudge's `severity`) in node descriptions, and `_seal()` blanks the description of any entity that differently scoped records mention. Check `tests/test_ontology.py --reuse` and a softened-grudge run after the next full load.
- A recall on a cold store now raises `MemoryNotReady`; the server turns it into a 502 for `/api/act`.
**Open / blocked:**
- Rerun `make test`, `tests/test_ontology.py` and `tests/test_aldous.py` on the merged code (all billed).
- Aldous has no endpoint: add one that calls `grudge.ask_aldous` and turns `LookupError` into a clear response.
- The demo store `.cognee_store/` still needs its load (`make load`, billed).
- Not pushed.

## Side branch — MCP server (2026-12-15, worktree `../grudge-mcp`, branch `mcp`)
**Done:** `grudge/mcp_server.py`, an MCP server on stdio over Grudge's memory layer, with four tools: `recall_town(question, character?)`, `remember_event(text, witnesses)`, `ask_aldous(question)`, `town_graph()`. Registered for Claude Code in `.mcp.json`. `mcp==1.30.0` added to the shared venv and `requirements.txt` (it also brought `httpx-sse` and `sse-starlette`; cognee is still 1.6.13).
**Files touched:** `grudge/mcp_server.py` (new), `.mcp.json` (new), `tests/test_mcp.py` (new), `tests/run_all.py` (one line), `requirements.txt`, `README.md`, `judge.md` (bonus row). `memory.py`, `sdk.py` and `historian.py` are untouched.
**Verified by:** `GRUDGE_STORE=$PWD/.cognee_store ../.venv/bin/python tests/test_mcp.py --reuse` on a copy of the loaded demo store: the four tools are listed, `town_graph` returns 8 characters and their ties in 1.3 s, a scoped `recall_town` answers in 5.3 s. Free checks: the exact `.mcp.json` command works from the repo root; on an empty store all three read tools return a clear "not loaded" error; an unknown character and an empty witness list are refused before any LLM call.
**Decisions:**
- Grudge's own server, not the official `cognee-mcp`: that one exposes generic remember/recall/forget with no per-character node sets, gossip or Aldous, and pulls torch and database extras.
- `mcp` was fast-forwarded to `main` (`ea40149`) before the work, so it runs on the merged memory layer (`memory.graph()`, throwaway recall sessions, `_seal`).
- The server keeps the real stdout for the protocol and points fd 1 at stderr, so nothing Cognee prints can corrupt the stream. It uses `FastMCP._mcp_server` to pass that stream to `stdio_server`; `mcp` is pinned below 2 for that reason.
- Tools are async and run the synchronous memory calls with `asyncio.to_thread`.
- Character names are resolved against `memory._characters()` (the graph), so a name the graph does not hold costs nothing.
- An unscoped `recall_town` calls `memory._recall(None, question)`: no node sets, whole town dataset.
**Gotchas:**
- Single-writer store: do not run the MCP server and `make run` on the same store at once.
- `.mcp.json` uses `../.venv/bin/python` and `-m grudge.mcp_server`, so the client must start the server in the repo root. Elsewhere, use absolute paths and `PYTHONPATH`.
- This worktree's `.cognee_store/` is a copy of `../grudge-merge/.cognee_store`. Its metadata still points raw files at the original store, so do not run forget or the amnesia potion against the copy.
**Open / blocked:**
- `remember_event` and `ask_aldous` have not been called live over MCP (both metered); only their error paths were checked.
- Not merged, not pushed. The `judge.md` bonus box is left unchecked: the bonus names the Cognee MCP server, and this is our own server over Cognee.

## Merge — `mcp` into `main`, and the chronicle replaces superseded entries (2026-12-15)
**Done:** `mcp` (`7c5617d`) merged into `main` with a merge commit, no conflicts. `memory.load_chronicle()` now makes the `chronicle` dataset hold the `data/checkpoint_*.md` entries and no others: if the store holds an entry that `data/` no longer does, the whole chronicle dataset is forgotten and built again from the current entries. New `scripts/demo_cli.py chronicle` runs only that. The demo store `.cognee_store/` was rebuilt this way: its chronicle went from two entries (`01M9XM27…` and `01M9XRD2…`) to the current one.
**Files touched:** `grudge/memory.py` (`_load_chronicle`, new `_dataset`), `scripts/demo_cli.py`, `tests/test_mcp.py`, `README.md`.
**Verified by:** `../.venv/bin/python tests/test_mcp.py --reuse` on `.cognee_test` passes, with a new step where `ask_aldous` over MCP must cite `01M9XRD20RT84STP6ZDRRKS62H` and not the superseded ID. On the demo store: the chronicle has 1 row and its graph has 0 mentions of the old ID; the town dataset has the same 9 rows and the same 104 nodes / 449 edges as before; `ask_aldous` over MCP (default store, as `.mcp.json` starts it) and `POST /api/aldous` (port 8137, `GRUDGE_WARM=0`) both cite the current checkpoint. `remember_event` over MCP was called once on `.cognee_test` (15.8 s, Mara told Bram and Oswin), a new server process recalled it, then the record was forgotten again.
**Decisions:**
- Forget the whole chronicle, not the one stale record: a node a stale entry shares with a current one outlives a per-record forget. The town is a separate dataset with its own graph, so it is not touched.
- The checkpoint ID is still nowhere in `grudge/*.py`, `server.py` or `scripts/`: Aldous reads it out of the chronicle recall. Only tests name it.
**Gotchas:**
- The MCP server has no store of its own: `.mcp.json` sets no `GRUDGE_STORE`, so it opens `.cognee_store/` in the repo root it is started from. Fixing the demo store fixed the MCP store.
- `../grudge-mcp/.cognee_store` is a stale copy (two chronicle entries, raw-file paths pointing here, one of which is now gone). Do not demo from it.
- The demo store's `hollowbrook` dataset holds `town_lore.md` twice (an earlier version without the "Town map symbols" section next to the current one). The old text is a strict subset of the new, so nothing contradicts; left alone.
**Open / blocked:** Not pushed. `tests/test_aldous.py` and `tests/test_server.py` were not rerun after this change (billed).

## Side branch — Walkable town (2026-12-15, worktree `../grudge-Better3D`, branch `Better3D`)
**Done:** The 3D view is a town you walk around. A plaza round the well, one open-fronted shop per character with the keeper standing inside, houses, a gate, lanes, lamps and a fence. The player is a figure moved with WASD or the arrows, with the camera riding behind; walls, counters and the well stop it, and a shop's roof fades as the player comes close. Walking up to a villager selects them, `E` opens the chat box, `Esc` goes back to walking. The line a villager answers with shows over their head. Villagers walk over to each other, and a gossip hop is walked by the one who told.
**Files touched:** `web/scene.js` (rewritten), `web/people.js` (new), `web/app.js`, `web/styles.css`, `web/index.html` (one hint string), `web/README.md`. No backend file, no API change.
**Verified by:** headless Chrome over CDP on `http://localhost:8010/?mock=1` (mock mode, no metered call). No console errors. Picking each of the six villagers in turn walks the player to that one and leaves the chat box facing them. Typing `w` in the chat box does not move the player; `Esc` then `W` does. Insult Mara, then Buy from Bram: his line shows in a bubble, the `cousin of` arc plays and Mara walks to his shop. With `/api/graph` stubbed to an empty graph, nobody left their shop in 40 s. With WebGL blocked, the page falls back to 2D and a reaction still comes back. **Not run against the live backend.**
**Decisions:**
- Who calls on whom is read from `/api/graph`: `socialTies()` in `app.js` takes every edge whose two ends are both cast characters. The scene gets `[{a, b, label}]` and knows nothing else about the townsfolk. A bubble holds only `decision.line` or an edge label.
- Shops stay on an arc along the north of the plaza, not all the way round it: every open front faces the side the camera is on, so the keepers can be seen without a cutaway.
- The shop sign (emoji in a mood ring, name, price) stays over the roof and is what the gossip arcs join, so it does not move when a keeper walks off.
- The player picking someone (a roster chip, a click on a shop, a quick button) pins the conversation to them until the player arrives. Otherwise the villager you walked up to stays selected while you are in reach, so one who drops by does not take over.
- Figures cannot cast real shadows: the shadow map is baked once per rebuild. Each carries a soft blob instead.
- No new Three.js addon. The import map and its CSP hash are unchanged; `people.js` is a same-origin module.
**Gotchas:**
- Proximity changes `S.selected`. Anything that assumes the selection only changes on a click should read it at the moment it acts.
- Keys walk only while no textarea or input has focus. A new text field anywhere on the page is covered by `typing()` in `scene.js`; a new control that takes arrow keys is not.
- Villagers have no collision of their own. Their routes (round the counter, out of the door, straight to the other shop) stay clear because the shops stand on one arc. A different layout needs that rechecked.
- `MAX_SHOP_LIGHTS` is 6 and two plaza lamps cast light: nine point lights with the well, the same as before. More characters than six get an unlit shop interior.
**Open / blocked:**
- Not merged to `main`, not pushed.
- A live run on the real backend (`make run`, billed) has not been done on this branch. The contract is unchanged; the one thing worth watching live is whether the stored graph has an edge between two characters (for example `mara -cousin_of-> bram`), since those edges are what make villagers visit.
