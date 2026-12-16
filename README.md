# Grudge

**Live demo:** [gmc-medicaid-neck-enb.trycloudflare.com](https://gmc-medicaid-neck-enb.trycloudflare.com) (game) · [Dev Console](https://gmc-medicaid-neck-enb.trycloudflare.com/dev.html)

Grudge is a tiny town where every character remembers what you did to them, and they gossip: insult the baker, restart the game, and the blacksmith (her cousin) charges you double, because the town's memory lives in a Cognee knowledge graph rather than in the current session. Characters witness events (remember), decide how to treat you from memory (recall), soften grudges when you apologize or do a favor (improve), and forget when you buy the herbalist's amnesia potion (forget). Built for Agentic AI Hackathon 2.0 (Track 7, Open Innovation) with Cognee as the graph memory layer and Entire linking coding-agent sessions to commits as checkpoints. Grudge is pitched as drop-in character memory for indie game developers, who otherwise script every NPC reaction by hand.

## Run it

The shared virtualenv is `../.venv` and the keys are in `../.env` (never committed). Every command below except `make characters` calls the LLM, so it is metered.

```bash
make run          # web API on http://localhost:8000 (PORT=8010 make run for another port)
make test         # all five tests, in order, on the .cognee_test store (~5 min)
make characters   # the cast, read from data/town_lore.md
```

`../.venv/bin/python tests/test_improve_note.py` is not metered: it restarts the server on a scratch store with the network blocked, and checks that the note saying Cognee improve ran for an apology is read back from Cognee each time.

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

## Always on (macOS)

`make serve-install` keeps Grudge up on http://localhost:8000 as a LaunchAgent, `dev.grudge.server`: launchd starts it at login and starts it again whenever it exits.

```bash
make serve-install     # set up the live checkout and its store, load the service, check it
make serve-status      # the service, the port, the live checkout, the store and the log
make serve-check       # fails unless the service is loaded and /api/state lists the characters
make serve-logs        # the last lines of ~/Library/Logs/grudge/server.log (FOLLOW=1 keeps reading)
make serve-refresh     # move the live checkout to the local main and restart the service
make serve-uninstall   # unload the service and remove its plist
```

- **Code.** The service runs `../grudge-live`, a git worktree of this repo detached at `main`, which the first install creates. Work in any other checkout does not change what is served until `make serve-refresh` moves the live checkout to the local `main` (no fetch) and restarts the service with `launchctl kickstart -k`. A refresh refuses to run when the live checkout has uncommitted changes or commits that `main` lacks, and while an event is still on its way into the graph.
- **Store.** `../grudge-live/.cognee_store` belongs to the service alone, and the store is single-writer: do not point `make run`, the MCP server or a test at it while the service is up. An empty one is seeded at install from a copy of `../grudge-merge/.cognee_store`, taken only while no process has that store open. `scripts/serve_seed.py` then points the copy's metadata at the copy. Cognee records absolute paths there (each record's raw file, each dataset's vector database), so a plain `cp -R` of a store goes on writing vectors into the original, and a reset in the copy deletes the original's raw files.
- **Cost.** The plist sets `GRUDGE_WARM=0`, so starting and restarting make no metered call; a price shows 1.0 until its character is next asked. Playing is metered as always. A store with no loaded town would make the server load one when it starts (~65 s, metered), so the install stops there unless it is run as `GRUDGE_ALLOW_LOAD=1 make serve-install`.
- **Keys.** None are in the plist, the scripts or the log: the app reads `../.env` itself. The plist is rendered from `scripts/dev.grudge.server.plist.template` into `~/Library/LaunchAgents/`.
- **Port 8000.** The install first stops a Grudge `uvicorn server:app` left on the port by hand. Anything else on the port is left running and the install stops. While the service is up, run a second server with `PORT=8010 make run`.
- **Uninstall** leaves the live checkout, its store and the log in place. `git worktree remove --force ../grudge-live` deletes the checkout together with the store.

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

**Aldous recalls through the official `cognee-mcp`.** Aldous is the one character whose memory is not scoped to what he witnessed: he reads the whole town dataset and the chronicle. The stock `recall` tool can do exactly that (`datasets`, `search_type`, `only_context`), so `grudge/cognee_mcp.py` starts `cognee-mcp` as a stdio subprocess on the same store and `grudge/historian.py` sends his three recalls through it. Villagers stay on the SDK because their recalls filter by node set, which the stock tool has no parameter for. Install it in its own venv so its extras stay out of the game's: `uv venv ../.venv-cogneemcp --python 3.12 && VIRTUAL_ENV=../.venv-cogneemcp uv pip install cognee-mcp==0.5.13` (or point `GRUDGE_COGNEE_MCP` at a `cognee-mcp` binary). Without it, or if it fails, Aldous recalls through the SDK as before.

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

## Dev Console

`make run` (or the always-on server above), then open `http://localhost:8000/dev.html`. It is the game developer's side of Grudge, on its own page next to the game, with Hollowbrook as the sample world:

- **Tune.** Difficulty presets and knobs for grudge strength, gossip spread, reaction rate and how much an NPC weighs. The knobs are `grudge/tuning.py`'s `Tuning`, and they render to a `## Gossip rules` lore section: customs the characters recall from the graph, never if-statements in `react`. **Publish to Cognee** (two presses, billed) adds that section to the town's lore. A projection shows who would hear an insult along the ties in `/api/graph`.
- **Inspect.** What one character witnessed, was told, and missed: the one shared graph, scoped per character.
- **Connect.** Copy-paste SDK, HTTP, JavaScript and MCP snippets.
- **Your world.** Paste a lore file and see the cast and sections Grudge reads from it (`web/samples/saltmarsh_lore.md` is a second sample world).

**Moving a knob does not change the game; publishing does.** A knob move saves the tuning to `.grudge_tuning.json` (`GRUDGE_TUNING=/path` picks another file, inside this repo, the folder that holds it, or the system temp folder) and renders it. Publishing adds the rendered rules to the `hollowbrook` dataset in node sets `town_lore` and `gossip_rules`, replacing any published before, and cognifies in the background (about 20 s, metered). From then on every character's customs recall and every gossip recall reads them, a reset keeps them, and they survive a restart. The rules say they replace the lore file's own "Gossip rules" where the two differ; that file is not edited. A second world is previewed, but not loaded. Only the publish route calls the LLM.

| Endpoint | Body | Returns |
|---|---|---|
| `GET /api/dev/tuning` | | `{tuning, presets, rules, current_rules, published, publish: {status, error, seconds, billed}}` |
| `PUT /api/dev/tuning` | a `Tuning` | the same, after saving |
| `POST /api/dev/tuning/publish` | | the same, once the saved rules are on their way into Cognee (billed; `409` while one runs or before the town is loaded) |
| `GET /api/dev/scope/{character}` | | `{witnessed, heard, missed, nodes: {lore, own, graph}}` |
| `POST /api/dev/world/preview` | `{lore}` | `{title, characters, checks, ready, load}` |

`../.venv/bin/python tests/test_dev_api.py` checks them offline (no store, nothing billed). With no backend, `web/dev.html?mock=1` runs on `web/dev-mock.js`, labelled MOCK throughout.
