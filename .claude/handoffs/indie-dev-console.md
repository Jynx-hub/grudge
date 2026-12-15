# Handoff — Grudge Dev Console (the indie game dev side)

**Status:** Phase 1 of 3 complete · **Last updated:** 2026-12-15
**Repo / branch:** `/Users/stevenortega/hackathons/agentic-ai-hackathon-2.0/grudge-IndieDev` · `IndieDev` (worktree; branched from `main` at `ea40149`; not pushed, not merged)
**Next up:** Phase 2 — publish a tuning to Cognee so the game actually runs on it (start at `grudge/tuning.py` `render_rules` and `memory.load_town`).

## Phases
| # | Phase | Status |
|---|-------|--------|
| 1 | Dev Console page + `/api/dev` + tuning config, placeholder and mock-backed | ✅ done |
| 2 | Publish the tuning: swap the lore's `## Gossip rules` section in Cognee and re-cognify | 🔜 next |
| 3 | Load a second world (parameterise `memory.DATASET`, per-world stores) | pending |

## Phase 1 — Dev Console, placeholder (2026-12-15)
**Done:** A separate page at `/dev.html` with four tabs. *Tune*: difficulty presets and knobs (grudge strength, gossip spread, reaction rate, smarts, per-character temperament, which ties carry gossip), rendered as a `## Gossip rules` lore section next to the one the game runs on, plus a projection of who an insult would reach. *Inspect*: what one character witnessed, was told and missed. *Connect*: SDK, HTTP, JS and MCP snippets. *Your world*: preview of a pasted lore file. Backend: `grudge/tuning.py` (pydantic `Tuning`, `PRESETS`, `render_rules`, `load`/`save`) and `grudge/dev_api.py` (`/api/dev/tuning`, `/api/dev/scope/{character}`, `/api/dev/world/preview`).
**Files touched:** new: `grudge/tuning.py`, `grudge/dev_api.py`, `tests/test_dev_api.py`, `web/dev.html`, `web/dev.js`, `web/dev.css`, `web/dev-mock.js`, `web/samples/saltmarsh_lore.md`. Edited: `server.py` (import + `include_router`), `grudge/town.py` (`cast` now calls new `cast_from_text`; new `sections`), `web/api.js` (exports `Grudge.request`), `.gitignore`, `README.md`, `web/README.md`.
**Verified by:**
- `../.venv/bin/python tests/test_dev_api.py`: 7 passed, offline (no store, no LLM).
- Headless Chrome, mock mode (`/dev.html?mock=1` on a static server): 35 checks passed across all four tabs, and the game page at `/?mock=1` still shows six townsfolk with no errors.
- Headless Chrome against the real app, started with `uvicorn server:app --lifespan off`, an empty scratch store and no API key in its environment: 19 checks passed (rules rendered by Python, a knob saved through `PUT` and read back after a reload, a pasted world parsed, empty states explained).
- **Not verified:** the page against a loaded store. `/api/dev/scope` on real records and the projection on the real graph's ties are covered only by the stubbed test and by mock data. A live check needs Steven's yes (it is a server start on a loaded store; `GRUDGE_WARM=0` keeps it to graph reads).
**Decisions:**
- Tuning lives in the graph, not in `react`. The knobs are a structured editor for the lore's `## Gossip rules` section, which is where the price effect of a grudge already comes from. Hard Rule 2 holds: no reaction, price or tie is decided in code.
- Placeholder on purpose (Steven, 2026-12-15): the tuning is saved to `.grudge_tuning.json` and rendered, not published; the game is unchanged. `published` is always `false` in the API.
- The page is separate and unlinked from the game. Only three game files changed, each additively.
- Tie checkboxes are the edge labels found in `/api/graph` between cast members (direct, or via a shared family node). No tie names in the frontend.
- The projection is browser arithmetic and says so on screen. It is not a recall and must not be presented as one.
- `difficulty` is derived on save (`tuning.normalize`): it is a preset's name only while every knob matches that preset.
**Gotchas:**
- `render_rules` and the mock's `renderRules` (`web/dev-mock.js`) are two copies of the same wording. Change one, change the other.
- `render_rules` does not restate world-specific customs. Hollowbrook's current section ends with the amnesia potion sentence; a publish that replaces the whole section would drop it. Phase 2 must keep such lines.
- With no ties picked the projection follows every tie, so at 2 hops Hilda "hears it from Bram (rival of)". The page says this; picking ties fixes it.
- Starting the real server normally (`make run`) can load the town and run warm-up recalls, both metered. For a no-cost look use `?mock=1` on a static server, or `--lifespan off` with an empty `GRUDGE_STORE`.
- `/api/dev` has no auth, like the rest of the API. `PUT /api/dev/tuning` writes one validated JSON file at a fixed path.
- The MCP snippet describes `grudge/mcp_server.py`, which is on the `mcp` branch, not this one. The tab says so.
- `tests/test_dev_api.py` is a script (pytest is not installed in `../.venv`) and is not in `tests/run_all.py`, which is the billed runner.
**Open / blocked:**
- Not pushed, not merged into `main`. Steven to decide whether it goes into the submission.
- Live check on a loaded store (see "Not verified").
