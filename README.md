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
| `POST /api/aldous` | `{question}` | `{answer, checkpoint_id, sources}`: Aldous explains how the town was built, from the Entire checkpoint in the chronicle |

`question` is optional; left out or empty, Aldous is asked how the town was built and why each villager only knows what they saw. A store with no chronicle in it answers `503` with a JSON `detail` (load it with `make load`).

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
