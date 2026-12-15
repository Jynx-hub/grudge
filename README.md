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

`question` is optional; left out or empty, Aldous is asked how the town was built and why each villager only knows what they saw. A store with no chronicle in it answers `503` with a JSON `detail` (load it with `make load`). The chronicle holds the `data/checkpoint_*.md` entries and no others: after a checkpoint entry is replaced in `data/`, `../.venv/bin/python scripts/demo_cli.py chronicle` rebuilds only the chronicle (one metered cognify, with the server stopped) and leaves the town's memory alone.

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

## Use Grudge's memory from any MCP client

`grudge/mcp_server.py` is an MCP server (stdio) over the town's Cognee memory, so Claude Code, Claude Desktop or any other MCP client can read and add to the same graph the game runs on.

It is Grudge's own server, built with the official `mcp` Python SDK, rather than the official `cognee-mcp` package. `cognee-mcp` exposes generic `remember` / `recall` / `forget` tools that know nothing about per-character node sets, gossip or Aldous, so a client could read across every character's memory and write events no character can recall. This server goes through Grudge's memory layer instead: the same scoped Cognee calls the game makes. (`cognee-mcp` 0.5.13 would also pull torch, torchvision and Cognee's docs, neo4j and postgres extras into the venv.)

**Install.** `mcp` is pinned in `requirements.txt`:

```bash
../.venv/bin/pip install -r requirements.txt
```

**Configure.** Claude Code picks up `.mcp.json` when it is started from the repo root (approve the `grudge` server when asked):

```json
{
  "mcpServers": {
    "grudge": {
      "command": "../.venv/bin/python",
      "args": ["-m", "grudge.mcp_server"]
    }
  }
}
```

A client that does not start servers in the repo root (Claude Desktop) needs absolute paths: set `command` to the venv's python and add `"env": {"PYTHONPATH": "/absolute/path/to/this/repo"}`. No keys go in the config: the memory layer reads `../.env` itself. `GRUDGE_STORE` in `env` picks another store.

**Tools.** Each one is a Cognee call made when the tool is called; no name, tie or price is written in the server.

| Tool | Arguments | What it does |
|---|---|---|
| `recall_town` | `question`, optional `character` | A Cognee graph recall. With `character` it is scoped to the town's lore plus what that character witnessed or was told; without, it ranges over the whole town. |
| `remember_event` | `text`, `witnesses` (list) | Each witness remembers the event, and the graph decides who they tell. Returns who was told, once the event is persisted (~20 s per witness). |
| `ask_aldous` | `question` | The Town Historian answers how the town was built, from the `chronicle` dataset, and cites the Entire checkpoint. |
| `town_graph` | | The characters, the entities per ontology class and the relationships, read from Cognee's graph engine. No LLM call. |

Every tool but `town_graph` is metered. A character name the graph does not hold is refused before any LLM call.

**Try it.** In Claude Code, from the repo root:

```
Use the grudge tools to ask what Bram remembers about the player.
```

**Test.** `../.venv/bin/python tests/test_mcp.py --reuse` starts the server over stdio with the MCP client SDK, lists the tools, reads the graph and makes one scoped recall (metered) on the loaded test store; `GRUDGE_STORE=/path` picks another loaded store.

The store is single-writer, so do not run the MCP server and `make run` on the same store at once. The protocol owns stdout, so everything Cognee logs goes to stderr.
