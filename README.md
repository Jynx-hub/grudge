# Grudge

Grudge is a tiny town where every character remembers what you did to them, and they gossip: insult the baker, restart the game, and the blacksmith (her cousin) charges you double, because the town's memory lives in a Cognee knowledge graph rather than in the current session. Characters witness events (remember), decide how to treat you from memory (recall), soften grudges when you apologize or do a favor (improve), and forget when you buy the herbalist's amnesia potion (forget). Built for Agentic AI Hackathon 2.0 (Track 7, Open Innovation) with Cognee as the graph memory layer and Entire linking coding-agent sessions to commits as checkpoints. Grudge is pitched as drop-in character memory for indie game developers, who otherwise script every NPC reaction by hand.

## Run it

The shared virtualenv is `../.venv` and the keys are in `../.env` (never committed). Every command below except `make characters` calls the LLM, so it is metered.

```bash
make run          # web API on http://localhost:8000 (PORT=8010 make run for another port)
make test         # all five tests, in order, on the .cognee_test store (~5 min)
make characters   # the cast, read from data/town_lore.md
```

`make run` serves the API below, and the `web/` folder at `/` once it exists. On a store with nothing in it, the server loads the town first (~65 s). On every start it asks each character once, so prices are back on screen right after a restart; `GRUDGE_WARM=0 make run` skips that. The store is single-writer: run one process against it at a time. `GRUDGE_STORE=/path` picks another store.

| Endpoint | Body | Returns |
|---|---|---|
| `POST /api/act` | `{character, action}` | `{decision: {price_multiplier, refuse, line, memories_used}, event_id}` |
| `GET /api/state` | | `{characters: [{name, role, emoji, price_multiplier, mood}], events: [{id, text, status}]}` |
| `GET /api/graph` | | `{nodes: [{id, label, type}], edges: [{source, target, label}], highlight: [ids]}` |
| `POST /api/reset` | | the whole town forgets the player; lore and past events stay |

`action` is either a keyword (`insult`, `buy`, `apologize`, `favor`, `amnesia`, optionally followed by the player's words) or free text, which one small LLM call sorts into the same kinds. With `amnesia` the addressed character drinks; in free text, the character the player names drinks. An event's `status` goes `pending`, `cognifying`, `stored` (or `failed`).

## SDK

```python
import grudge

grudge.remember("Mara", "The player insulted Mara's bread; Mara felt humiliated.")  # witness an event
grudge.react("Bram")                    # -> Decision, from a runtime Cognee recall
grudge.apologize("Mara", "I am sorry.") # recorded, then softened through cognee.improve()
grudge.favor("Mara", "I swept the shop.")
grudge.drink_amnesia("Bram")            # cognee.forget() on what Bram knows of the player
```

`remember`, `apologize`, `favor` and `drink_amnesia` return a `Future` at once and work in the background.

## Dev Console

`make run`, then open `http://localhost:8000/dev.html`. It is the game developer's side of Grudge, on its own page next to the game, with Hollowbrook as the sample world:

- **Tune.** Difficulty presets and knobs for grudge strength, gossip spread, reaction rate and how much an NPC weighs. The knobs are `grudge/tuning.py`'s `Tuning`, and they render to a `## Gossip rules` lore section: customs the characters would recall from the graph, never if-statements in `react`. A projection shows who would hear an insult along the ties in `/api/graph`.
- **Inspect.** What one character witnessed, was told, and missed: the one shared graph, scoped per character.
- **Connect.** Copy-paste SDK, HTTP, JavaScript and MCP snippets.
- **Your world.** Paste a lore file and see the cast and sections Grudge reads from it (`web/samples/saltmarsh_lore.md` is a second sample world).

**It is a placeholder for now and does not change the game.** A tuning is saved to `.grudge_tuning.json` (`GRUDGE_TUNING=/path` picks another file) and rendered, but not published to Cognee; a second world is previewed, but not loaded. None of the routes below calls the LLM.

| Endpoint | Body | Returns |
|---|---|---|
| `GET /api/dev/tuning` | | `{tuning, presets, rules, current_rules, published: false}` |
| `PUT /api/dev/tuning` | a `Tuning` | the same, after saving |
| `GET /api/dev/scope/{character}` | | `{witnessed, heard, missed, nodes: {lore, own, graph}}` |
| `POST /api/dev/world/preview` | `{lore}` | `{title, characters, checks, ready, load}` |

`../.venv/bin/python tests/test_dev_api.py` checks them offline (no store, nothing billed). With no backend, `web/dev.html?mock=1` runs on `web/dev-mock.js`, labelled MOCK throughout.
