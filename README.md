<p align="center">
  <img src="docs/readme/hero.png" width="100%" alt="Grudge. Hollowbrook remembers what you did. Characters that remember the player and gossip about it, from a Cognee knowledge graph. Insult the baker, restart the server, and her cousin the blacksmith charges double. Behind the words is the game's low-poly town at dusk, every shopkeeper labelled with a price tag.">
</p>

# Grudge

<p align="center">
  <img alt="🏆 Winner – Agentic AI Hackathon 2.0 SF" src="https://img.shields.io/badge/%F0%9F%8F%86%20Winner-Agentic%20AI%20Hackathon%202.0%20SF-C9A227?style=flat-square">
</p>

<p align="center"><b>Winner of Agentic AI Hackathon 2.0 – San Francisco (AWS Builder Loft, Dec 15, 2026).</b></p>

**Live demo:** [gmc-medicaid-neck-enb.trycloudflare.com](https://gmc-medicaid-neck-enb.trycloudflare.com) (game) · [Dev Console](https://gmc-medicaid-neck-enb.trycloudflare.com/dev.html)

<sub>The tunnel link is temporary (a Cloudflare quick tunnel) and may not resolve. If it doesn't load, run locally with `make run` and open http://localhost:8000 (Dev Console at http://localhost:8000/dev.html).</sub>

<p align="center">
  <img alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-2B5788?style=flat-square">
  <img alt="Cognee 1.6.13" src="https://img.shields.io/badge/Cognee-1.6.13-8A5A1C?style=flat-square">
  <img alt="FastAPI 0.168.1" src="https://img.shields.io/badge/FastAPI-0.168.1-2B6647?style=flat-square">
  <img alt="MCP 1.30.0" src="https://img.shields.io/badge/MCP-1.30.0-545E5B?style=flat-square">
  <img alt="Built with Entire" src="https://img.shields.io/badge/Built%20with-Entire-A8503A?style=flat-square">
  <img alt="Snyk: zero open findings" src="https://img.shields.io/badge/Snyk-zero%20open%20findings-4B4580?style=flat-square">
  <img alt="Agentic AI Hackathon 2.0, Track 7" src="https://img.shields.io/badge/Agentic%20AI%20Hackathon%202.0-Track%207-221912?style=flat-square">
</p>

Grudge is a drop-in memory layer for game characters. Every character remembers what the player did to them, and they gossip: insult the baker, restart the game, and the blacksmith (her cousin) charges you double. The town's memory lives in a [Cognee](https://www.cognee.ai) knowledge graph, not in the running session, so it survives a restart.

Hollowbrook, the small town in this repo, is the sample world. Its characters witness events (`remember`), decide how to treat the player from memory (`recall`), soften a grudge after an apology or a favor (`improve`), and forget when they drink the herbalist's amnesia potion (`forget`).

**The wedge:** game developers script every character reaction by hand. Grudge replaces those scripts with two text files and three calls. No reaction, price or family tie is written in code.

## For judges

**Agentic AI Hackathon 2.0 SF · Track 7, Open Innovation.** GitHub: [Jynx-hub/grudge](https://github.com/Jynx-hub/grudge) · Entire mirror: [entire.com/gh/Jynx-hub/grudge](https://entire.com/gh/Jynx-hub/grudge) · Decision checkpoint: `01M9XRD20RT84STP6ZDRRKS62H`

### The five mandatory requirements

| # | Requirement | Where and how Grudge meets it |
|---|---|---|
| 1 | Two distinct small sources loaded in Cognee | [`data/town_lore.md`](data/town_lore.md) (who lives in town, how they are related, prices, customs) and [`data/witnessed_events.md`](data/witnessed_events.md) (five past events). `memory._load_town()` in [`grudge/memory.py`](grudge/memory.py) adds both with `cognee.add` into the dataset `hollowbrook`: the lore in the node set `town_lore`, each event in the node sets of whoever witnessed it or was told. One `cognify` then builds the graph. A third source, the Entire checkpoint in `data/`, goes into its own dataset, `chronicle`. |
| 2 | Runtime recall that calls Cognee, nothing hard-coded | `grudge.react()` in [`grudge/sdk.py`](grudge/sdk.py) runs two `cognee.recall` calls (`recall_for` → `memory.recall_all`), scoped to `town_lore` plus that character's own node set, each time a character decides. One structured LLM call then reads only what the recall returned. Its system prompt holds no town facts. Who a witness tells is also a recall (`memory._gossip_targets`). The cast list and base prices are parsed from the lore file ([`grudge/town.py`](grudge/town.py)); ties, reactions and price changes never are. |
| 3 | Memory survives a fresh start | The graph is in Cognee's store on disk (`.cognee_store`, or `GRUDGE_STORE`). On start, `server._restore()` reads the town's events back out of Cognee (`memory.live_records()`). [`tests/test_persistence.py`](tests/test_persistence.py): one process records the insult to Mara, a new process asks Bram. [`tests/test_server.py`](tests/test_server.py) restarts the real server and finds the memory still listed. |
| 4 | Built with Entire, with one decision checkpoint | Entire is enabled in [`.entire/settings.json`](.entire/settings.json) and commits carry an `Entire-Checkpoint:` trailer. The decision checkpoint is `01M9XRD20RT84STP6ZDRRKS62H` (commit `0073083`), "sealed per-character memory". The question was how to keep an event from villagers who were never told, when the whole town shares one graph. A dataset per villager was rejected: separate graphs cannot join a family tie to an event. Node sets in one shared graph left a hole: Cognee keeps one description per entity, so an event told to a few could be read off a node everyone sees. The change: the ontology drives extraction, and `memory._seal()` strips those shared descriptions after every cognify. Run `entire checkpoint explain 01M9XRD20RT84STP6ZDRRKS62H`; the excerpt is [`data/checkpoint_01M9XRD20RT84STP6ZDRRKS62H.md`](data/checkpoint_01M9XRD20RT84STP6ZDRRKS62H.md). |
| 5 | Memory is load-bearing | [`tests/test_cognee_off.py`](tests/test_cognee_off.py) asks Bram the same question twice on the same store. With Cognee's recall switched off he treats the player as a stranger: normal price, no refusal, no memories cited. With it on he charges more and cites Mara. When Cognee cannot be reached, `/api/act` answers `502` and the page shows the error. It never makes up a reaction. |

### Bonus criteria implemented

| Bonus | Where it is in the code |
|---|---|
| The app explains its own development | The Entire checkpoint excerpt in `data/checkpoint_*.md` is loaded into the `chronicle` dataset (`memory._load_chronicle()`). Aldous the Town Historian answers "how was this town built?" from it and cites the checkpoint ID: [`grudge/historian.py`](grudge/historian.py), `POST /api/aldous`, the **Ask Aldous** panel, [`tests/test_aldous.py`](tests/test_aldous.py). |
| Memory that learns (improve / feedback) | An apology or a favor runs `memory._amend()`: the character recalls the grudge in a Cognee session, that answer is rated 1 of 5 (`cognee.session.add_feedback`), and `cognee.improve()` lowers the feedback weight of the graph elements the grudge rests on. The page then shows "Cognee improve ran on Mara's memory of you" (with that character's name). [`tests/test_improve.py`](tests/test_improve.py). |
| Cognee MCP server | Aldous's three recalls go through the official `cognee-mcp` server's `recall` tool when it is installed ([`grudge/cognee_mcp.py`](grudge/cognee_mcp.py)), and fall back to the SDK otherwise. Grudge also ships its own MCP server over the same graph, with per-character scoping: [`grudge/mcp_server.py`](grudge/mcp_server.py), [`.mcp.json`](.mcp.json), [`tests/test_mcp.py`](tests/test_mcp.py). |
| Multi-agent shared memory | Nine characters share one graph. Each one's recall is scoped to `town_lore` plus its own `knows_<name>` node set, and `memory._seal()` keeps an event from leaking through a shared node. [`tests/test_isolation.py`](tests/test_isolation.py): Hilda was never told, so she treats the player as a stranger. |
| Ontology grounding | [`data/hollowbrook_ontology.owl`](data/hollowbrook_ontology.owl) (Character, Family, Event, Grudge, Custom and their ties) grounds every cognify and is rendered into the extraction prompt ([`grudge/ontology.py`](grudge/ontology.py)). [`tests/test_ontology.py`](tests/test_ontology.py). |
| Visible memory in the UI | The gossip graph panel lights the path the last reaction recalled (`highlight` in `GET /api/graph`, drawn by [`web/graph.js`](web/graph.js)). Each reaction lists its **Memories used**, and the memory log shows every event as `pending`, `cognifying` or `stored`. |
| Dev Console | [`web/dev.html`](web/dev.html) and [`grudge/dev_api.py`](grudge/dev_api.py): tune, publish, inspect, connect and preview a world. See [The product](#the-product-a-dev-console-for-game-studios). |
| Entire Trails with a review agent | [Trail #1](https://entire.com/gh/jynx-hub/-/trails/1), reviewed by Entire's code-review agent. Both of its findings were acted on: commit `0910e32` (the page claimed a grudge had softened when it could only know that improve ran) and commit `c3622e6` (the improve note was lost on a restart). |
| Snyk | Snyk Code reported 0 issues in our source at its last scan, and the dependency scan reports zero open findings, with 17 documented ignores. See [Security](#security). |

## How it works

<p align="center">
  <img src="docs/readme/how-it-works.png" width="100%" alt="Four steps. 1, remember: Mara the baker sees the player insult her bread, and the event is stored. 2, cognify: Cognee holds it in one shared graph, where Mara is cousin of Bram and friend of Oswin, and Hilda is not told. 3, react: when the player walks up to Bram, a recall scoped to him returns a times-two price and the memories used: Mara told Bram about the insult, and Bram is Mara's cousin. 4, a fresh start: the server is stopped and restarted, and Bram still remembers.">
</p>

<sub>The diagram is an example of the demo flow, not a recorded run. A character's reaction is decided by an LLM from the recall, so the exact price can vary; the lore's custom is that a grudge often doubles it.</sub>

## The app

<table>
  <tr>
    <td align="center" width="50%"><img src="docs/readme/game-town.png" width="420" alt="The game: a low-poly 3D town at dusk with the player on the road into the market square and a badge over each shop. A card says nobody has reacted yet. The header shows a live Cognee memory badge, and the memory log holds one stored event: the player insulted Mara to her face."></td>
    <td align="center" width="50%"><img src="docs/readme/game-gossip-graph.png" width="420" alt="The game with the gossip graph panel open: circles for Mara, Bram, Oswin, Hilda, Wenna, Aldous, Pip, Tamsin, Fen and the player, diamonds for remembered events, and labelled ties between them such as friend of and rival of. A legend explains character, remembered event, and the path the last reaction recalled."></td>
  </tr>
  <tr>
    <td align="center" valign="top"><b>The town</b><br><sub>Walk up to a character and say or do something. The memory log shows each event on its way into Cognee.</sub></td>
    <td align="center" valign="top"><b>Gossip graph</b><br><sub>The town's memory as Cognee holds it: who knows whom, and what they saw.</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td align="center" width="50%"><img src="docs/readme/dev-tune.png" width="420" alt="Dev Console, Tune tab: difficulty presets Forgiving, Normal and Ruthless, sliders for the price under a grudge, refusals, what an apology and a favor take away, and how far gossip spreads. A preview shows an insult to Mara reaching Bram, Oswin and Pip at twice the price, and a Publish to Cognee button sits at the top right."></td>
    <td align="center" width="50%"><img src="docs/readme/dev-inspect.png" width="420" alt="Dev Console, Inspect tab with Mara selected: she can recall 1 of the 1 thing the town remembers about the player. The shared graph has 89 nodes, 60 of them common lore and 17 only in Mara's scope. The insult is listed as witnessed, and told to Bram, Oswin and Pip."></td>
  </tr>
  <tr>
    <td align="center" valign="top"><b>Tune</b><br><sub>Knobs for how hard a grudge hits and how far gossip travels. Publish writes them into the lore.</sub></td>
    <td align="center" valign="top"><b>Inspect</b><br><sub>What one character witnessed, was told, and missed.</sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><img src="docs/readme/dev-connect.png" width="420" alt="Dev Console, Connect tab: three calls (remember, react, and apologize, favor, forget) beside a Python SDK snippet, with tabs for HTTP, JavaScript and MCP and a Copy button."></td>
    <td align="center" width="50%"><img src="docs/readme/dev-world.png" width="420" alt="Dev Console, Your world tab: a box to paste a lore file, with buttons to load the Saltmarsh sample, choose a file, and preview this world. On the right, under What Grudge reads, it says nothing has been previewed yet."></td>
  </tr>
  <tr>
    <td align="center" valign="top"><b>Connect</b><br><sub>Copy-paste snippets: Python SDK, HTTP, JavaScript, MCP.</sub></td>
    <td align="center" valign="top"><b>Your world</b><br><sub>Paste any lore file to see the cast and sections Grudge reads from it.</sub></td>
  </tr>
</table>

<sub>Captured on 2026-12-16 from the running local server (`/?mock=0`, the real Cognee store) with headless Chromium. Read-only: page loads and view switches, no POST. The store held one insult to Mara, and no character had been asked since the server last started, so every price still reads ×1.0. Your world is shown before a preview, because previewing is a POST.</sub>

## The product: a Dev Console for game studios

The game is the demo. The product is what sits behind it: a memory layer a studio drops into its own game, and a console its designers use without touching code. Open `http://localhost:8000/dev.html` next to the game.

| Tab | What a designer does | Status |
|---|---|---|
| **Tune** | Picks a difficulty preset or moves knobs: grudge strength, gossip spread, reaction rate, how much a character weighs, per-character temperament, and which ties carry gossip. The knobs are `Tuning` in [`grudge/tuning.py`](grudge/tuning.py), rendered as a plain-language `## Gossip rules` lore section. A preview projects who would hear an insult along the ties in `/api/graph`. | Implemented. The preview is arithmetic in the browser, not a recall, and says so on screen. |
| **Publish to Cognee** | Presses the button twice. The rendered rules go into the town's lore in Cognee, and from then on every character recalls them as customs before deciding. They are never if-statements in `react`. | Implemented. Metered: one cognify, about 20 s. |
| **Inspect** | Picks a character and sees what they witnessed, what they were told, and what passed them by: one shared graph, scoped per character. | Implemented (`GET /api/dev/scope/{character}`, no LLM call). |
| **Connect** | Copies a snippet for the Python SDK, plain HTTP, JavaScript or MCP. | Implemented. |
| **Your world** | Pastes or chooses any lore file (or loads the bundled Saltmarsh sample) and sees the cast and sections Grudge reads from it, and whether it is ready to load. | Preview implemented. Loading a second world into Cognee is not wired: the game stays on Hollowbrook. |

**Who it is for.** Small studios and solo developers, who cannot afford to hand-write a reaction for every character and every thing a player might do. The sourced figures behind that claim are in [`teammate/impact.md`](teammate/impact.md).

**Measured in this build.** Three townsfolk (Pip, Tamsin and Fen) were added as 13 lines in `data/town_lore.md` (commit `9e12394`). No reaction, tie or price for them was written in code, and they remember and gossip like everyone else.

### Cognee operation = game mechanic

| Cognee operation | In the game | SDK call |
|---|---|---|
| `remember` (add + cognify) | A character witnesses an event, and the graph decides who they tell. | `grudge.remember(witness, event)` |
| `recall` | A character decides how to treat the player. | `grudge.react(character, player_action)` → `Decision` |
| `improve` (session feedback) | An apology or a favor softens a grudge. | `grudge.apologize(...)`, `grudge.favor(...)` |
| `forget` | Wenna's amnesia potion: the drinker forgets, and only the drinker. | `grudge.drink_amnesia(character)` |

---

## Quick start

### Run the real thing

Requirements: Python 3.12, a virtualenv one folder up at `../.venv`, and `../.env` holding Cognee's LLM settings (`LLM_PROVIDER`, `LLM_API_KEY`). The env file is never committed.

```bash
python3.12 -m venv ../.venv
../.venv/bin/pip install -r requirements.txt

make run          # web API and UI on http://localhost:8000 (PORT=8010 make run for another port)
make load         # load the town's lore and past events into the store (~65 s)
make test         # the seven metered tests, in order, on the .cognee_test store (~5 min)
make characters   # the cast, read from data/town_lore.md
```

Every command above except `make characters` calls the LLM, so it is metered.

Then open http://localhost:8000/?mock=0 for the game and http://localhost:8000/dev.html for the Dev Console. `?mock=0` means the page never falls back to mock data.

`make run` serves the API below, and the `web/` folder at `/`. On a store with nothing in it, the server loads the town first (~65 s). On every start it asks each character once, so prices are back on screen right after a restart; `GRUDGE_WARM=0 make run` skips that. The store is single-writer: run one process against it at a time.

### Offline: no key, no backend

The pages run on mock data from a static server. Mock mode is labelled MOCK throughout and keeps nothing after a reload.

```bash
cd web && python3 -m http.server 8137
# game:        http://localhost:8137/?mock=1
# Dev Console: http://localhost:8137/dev.html?mock=1
```

Four tests make no network call and bill nothing:

```bash
../.venv/bin/python tests/test_dev_api.py       # the Dev Console API, no store
../.venv/bin/python tests/test_safe_paths.py    # env and CLI paths stay inside the project's folders
../.venv/bin/python tests/test_wanted.py        # the wanted level counts grudges from decisions
../.venv/bin/python tests/test_improve_note.py  # the improve note is read back from Cognee after a restart
```

`tests/test_improve_note.py` restarts the server on a scratch store with the network blocked, and checks that the note saying Cognee improve ran for an apology is read back from Cognee each time.

---

## Tech stack and architecture

| Layer | Implementation |
|---|---|
| Graph memory | Cognee 1.6.13. One dataset for the town (`hollowbrook`), one for the build's history (`chronicle`). Recall, improve and forget are called at runtime. |
| Ontology | `data/hollowbrook_ontology.owl`: Character, Family, Event, Grudge, Custom and their ties. It declares no individuals. |
| SDK | Python 3.12, `grudge/sdk.py`. `Decision` is structured output: `{price_multiplier, refuse, line, memories_used}`. |
| LLM | Called through Cognee's `LLMGateway`; the provider and key come from `../.env`. |
| Backend | FastAPI 0.168.1 on uvicorn 0.57.0, bound to `127.0.0.1` ([`server.py`](server.py)). |
| MCP | Grudge's own server on stdio (`mcp` 1.30.0), and the official `cognee-mcp` 0.5.13 for Aldous's recalls. |
| Game page | Vanilla JS and CSS, no build step. Three.js 0.187.0 from a CDN through an import map with integrity hashes, under a Content-Security-Policy ([`web/README.md`](web/README.md)). |
| Dev Console | A separate plain page, `web/dev.html`, over `/api/dev/*`. |
| Game state | The player's coins and satchel in a small JSON file ([`grudge/purse.py`](grudge/purse.py)). What a character thinks of the player lives only in Cognee. |
| Always on | A macOS LaunchAgent, `dev.grudge.server` ([`scripts/serve.sh`](scripts/serve.sh)). |
| Tests | Python scripts: seven metered ones in `tests/run_all.py`, two more metered (`test_aldous`, `test_ontology`), four offline. |
| Security | Snyk Code and Snyk Open Source, a policy file ([`.snyk`](.snyk)), and path confinement in [`grudge/safe_paths.py`](grudge/safe_paths.py). |

### Architecture

```mermaid
flowchart TD
    L["data/town_lore.md"] -->|"add: node set town_lore"| T[("Cognee dataset: hollowbrook")]
    E["data/witnessed_events.md"] -->|"add: node sets knows_name"| T
    O["data/hollowbrook_ontology.owl"] -->|"grounds every cognify"| T
    K["data/checkpoint_*.md (Entire)"] -->|"add + cognify"| H[("Cognee dataset: chronicle")]

    G["Game page (web/)"] -->|"/api/act, /api/buy, /api/state, /api/graph"| S["server.py (FastAPI)"]
    D["Dev Console (web/dev.html)"] -->|"/api/dev/*"| S
    M["Any MCP client"] -->|"stdio"| P["grudge/mcp_server.py"]

    S --> SDK["grudge/sdk.py: remember, react, apologize, favor, drink_amnesia"]
    P --> SDK
    SDK --> MEM["grudge/memory.py: one graph, one node set per character"]
    MEM -->|"recall, scoped by node set"| T
    MEM -->|"add, cognify, improve, forget (background)"| T

    S --> A["grudge/historian.py: Aldous"]
    A -->|"whole-town recall"| T
    A -->|"recall, through cognee-mcp when installed"| H
```

Each character is an agent on the one shared graph. The node set `town_lore` is common knowledge, and `knows_<name>` holds what that character witnessed or was told. A recall is scoped to those two sets, so a character cannot recall an event that was never tagged for them. After every cognify, `memory._seal()` strips what would leak through a node the whole town shares. Aldous is the one exception: he keeps the town's record, so his recall reads the whole town and the chronicle.

### One reaction, end to end

```mermaid
sequenceDiagram
    autonumber
    actor Player
    participant UI as Game page
    participant API as server.py
    participant SDK as grudge SDK
    participant Cognee
    participant LLM
    Player->>UI: Says or does something to Bram
    UI->>API: POST /api/act {character, action}
    par while the words are sorted
        API->>SDK: recall_for(Bram)
        SDK->>Cognee: Two recalls scoped to town_lore + knows_bram (context only)
        Cognee-->>SDK: What Bram knows of the player, and the town's customs
    and free text only
        API->>LLM: Sort the action: insult, buy, apologize, favor, amnesia, other
    end
    API->>SDK: decide(Bram, action, recalled)
    SDK->>LLM: One structured call whose only context is the recall
    LLM-->>SDK: Decision {price_multiplier, refuse, line, memories_used}
    API-->>UI: {decision, event_id}
    Note over API,Cognee: In the background, never blocking play
    API->>SDK: remember, apologize, favor or drink_amnesia
    SDK->>Cognee: Gossip recall, add, cognify (and improve or forget)
    UI->>API: GET /api/state until the event is stored
```

Timings measured during the build ([`CLAUDE.md`](CLAUDE.md)): building the graph from both sources takes about 65 s, remembering a new event about 15 s (in the background), and a reaction about 5 s, or about 7 s for the first one after a restart. The recall itself is under 1 s, and the decision call is about 4 s. The page shows a "thinking…" beat meanwhile.

### Web API

| Endpoint | Body | Returns |
|---|---|---|
| `POST /api/act` | `{character, action}` | `{decision: {price_multiplier, refuse, line, memories_used}, event_id}` |
| `POST /api/buy` | `{character, item}` | `{decision, sale: {item, base_price, price, sold, reason}, player}`: one item at the price that character's memory of the player sets right now |
| `GET /api/state` | | `{characters: [{name, role, emoji, wares, townsfolk, price_multiplier, mood, line, refuse}], events: [{id, text, status, improved?}], player: {coins, satchel}, wanted: {stars, holders}}` |
| `GET /api/graph` | | `{nodes: [{id, label, type}], edges: [{source, target, label}], highlight: [ids]}` |
| `POST /api/reset` | | the whole town forgets the player; lore and past events stay |
| `POST /api/aldous` | `{question}` | `{answer, checkpoint_id, sources, memories_used}`: Aldous explains what has happened in the town, or how it was built, from the Entire checkpoint in the chronicle |

`action` is either a keyword (`insult`, `buy`, `apologize`, `favor`, `amnesia`, optionally followed by the player's words) or free text, which one small LLM call sorts into the same kinds. With `amnesia` the addressed character drinks; in free text, the character the player names drinks. An event's `status` goes `pending`, `cognifying`, `stored` (or `failed`).

`question` is optional; left out or empty, Aldous is asked how the town was built and why each villager only knows what they saw. A store with no chronicle in it answers `503` with a JSON `detail` (load it with `make load`). The chronicle holds the `data/checkpoint_*.md` entries and no others: after a checkpoint entry is replaced in `data/`, `../.venv/bin/python scripts/demo_cli.py chronicle` rebuilds only the chronicle (one metered cognify, with the server stopped) and leaves the town's memory alone.

The wanted level is not a counter: `wanted.stars` is one star per character whose own latest decision came out wary, hostile or banned, five at most. The full contract the page relies on is in [`web/README.md`](web/README.md).

### SDK

```python
import grudge

grudge.remember("Mara", "The player insulted Mara's bread; Mara felt humiliated.")  # witness an event
grudge.react("Bram")                    # -> Decision, from a runtime Cognee recall
grudge.apologize("Mara", "I am sorry.") # recorded, then softened through cognee.improve()
grudge.favor("Mara", "I swept the shop.")
grudge.drink_amnesia("Bram")            # cognee.forget() on what Bram knows of the player
grudge.flush()                          # before your process exits
```

`remember`, `apologize`, `favor` and `drink_amnesia` return a `Future` at once and work in the background. `scripts/demo_cli.py` drives the same calls from a terminal: `load`, `chronicle`, `insult <character>`, `react <character>`, `aldous "<question>"`, `reset`.

### Configuration

| Setting | Purpose |
|---|---|
| `../.env` | Cognee's LLM settings (`LLM_PROVIDER`, `LLM_API_KEY`). Read by the memory layer itself; never committed, never put in a config file. |
| `PORT` | The port `make run` listens on (default 8000). |
| `GRUDGE_STORE` | The Cognee store to use (default `.cognee_store` in this checkout). |
| `GRUDGE_WARM=0` | Skip asking every character once at startup, so a start makes no metered call. |
| `GRUDGE_FAST=1` | Turn the model's hidden reasoning off for the decision call. Faster, but the verdict varies more, so it is off by default. |
| `GRUDGE_TUNING` | Where the Dev Console saves its tuning (default `.grudge_tuning.json`). Must be inside this repo, the folder that holds it, or the system temp folder. |
| `GRUDGE_PURSE` | Where the player's coins and satchel are kept (default `.grudge_purse.json`). Same folders as above. |
| `GRUDGE_COGNEE_MCP` | Path to a `cognee-mcp` binary (default `../.venv-cogneemcp/bin/cognee-mcp`). Refused unless it is a file inside the workspace. |
| `GRUDGE_ALLOW_LOAD=1` | Lets `make serve-install` start on a store with no loaded town (a metered load). |
| `GRUDGE_LIVE_TESTS=1` | Lets the metered tests run under pytest; without it they are skipped. |

### Use Grudge's memory from any MCP client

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

### Dev Console API

**Moving a knob does not change the game; publishing does.** A knob move saves the tuning to `.grudge_tuning.json` (`GRUDGE_TUNING=/path` picks another file, inside this repo, the folder that holds it, or the system temp folder) and renders it. Publishing adds the rendered rules to the `hollowbrook` dataset in node sets `town_lore` and `gossip_rules`, replacing any published before, and cognifies in the background (about 20 s, metered). From then on every character's customs recall and every gossip recall reads them, a reset keeps them, and they survive a restart. The rules say they replace the lore file's own "Gossip rules" where the two differ; that file is not edited. A second world is previewed, but not loaded (`web/samples/saltmarsh_lore.md` is the bundled second sample). Only the publish route calls the LLM.

| Endpoint | Body | Returns |
|---|---|---|
| `GET /api/dev/tuning` | | `{tuning, presets, rules, current_rules, published, publish: {status, error, seconds, billed}}` |
| `PUT /api/dev/tuning` | a `Tuning` | the same, after saving |
| `POST /api/dev/tuning/publish` | | the same, once the saved rules are on their way into Cognee (billed; `409` while one runs or before the town is loaded) |
| `GET /api/dev/scope/{character}` | | `{witnessed, heard, missed, nodes: {lore, own, graph}}` |
| `POST /api/dev/world/preview` | `{lore}` | `{title, characters, checks, ready, load}` |

`../.venv/bin/python tests/test_dev_api.py` checks them offline (no store, nothing billed). With no backend, `web/dev.html?mock=1` runs on `web/dev-mock.js`, labelled MOCK throughout. The console itself never swaps in mock data on its own: if the server is unreachable it says so.

### Always on (macOS)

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

---

## Reproducing the demonstration

| Beat | What to do | Demonstrates |
|---|---|---|
| 1. Before | Open `/?mock=0`, reset the town, and buy a horseshoe from Bram. | Nothing is remembered yet: the base price. |
| 2. The event | Walk to Mara and insult her bread. Wait until the memory log says `stored`. | `remember`: Mara witnesses it, and the graph decides who she tells. |
| 3. Fresh start | Stop the server (Ctrl+C), start it again with `GRUDGE_WARM=0 make run`, and reload the page. | A new process with an empty context window. |
| 4. After | Buy from Bram again. Open the gossip graph and read **Memories used**. | `recall`: the grudge reached Bram through the family tie in the graph, and survived the restart. |
| 5. Isolation | Buy from a shopkeeper Mara did not tell; the Dev Console's Inspect tab shows who knows. In the lore, Wenna has no tie to Mara. | A character who was never told charges the normal price. |
| 6. Learning | Apologize to Mara, or give Bram the amnesia potion. | `improve` softens a grudge; `forget` removes one character's memory of the player. |
| 7. Entire | `entire checkpoint explain 01M9XRD20RT84STP6ZDRRKS62H`, then **Ask Aldous** how the town was built. | The decision checkpoint, and the app answering from that same checkpoint. |

Three things keep a live run honest. Open the page with `?mock=0` so mock data can never appear. Wait for `stored` before stopping the server: a hard kill while an event is still `pending` can lose it. And stop the always-on service before a manual restart, because the store is single-writer. The two-minute script is [`teammate/demo-script.md`](teammate/demo-script.md).

---

## Validation and evidence

Run the tests on the current branch rather than assuming a result from another commit.

| Test | Proves | Cost |
|---|---|---|
| `tests/test_persistence.py` | A grudge recorded by one process is found by a new one, and reaches Bram through Mara's family tie. | Metered |
| `tests/test_isolation.py` | A grudge reaches only the characters the graph says were told: Oswin knows, Hilda does not. Checked on the graph and on their decisions. | Metered |
| `tests/test_cognee_off.py` | With recall switched off, Bram has nothing to go on. | Metered |
| `tests/test_improve.py` | After an apology and `cognee.improve()`, Mara charges less than before. | Metered |
| `tests/test_forget.py` | Bram drinks the potion and forgets; Oswin, who knew the same story, still remembers. | Metered |
| `tests/test_server.py` | The whole demo over HTTP against a real server process, including a restart. | Metered |
| `tests/test_mcp.py` | The MCP server lists its tools, reads the graph, answers one scoped recall and asks Aldous. | Metered |
| `tests/test_aldous.py` | Aldous explains the build from the checkpoint in Cognee, on a store that holds no town lore. | Metered |
| `tests/test_ontology.py` | The stored graph holds every ontology class, and Mara and Bram are joined by a family tie. | Free with `--reuse` |
| `tests/test_dev_api.py`, `test_safe_paths.py`, `test_wanted.py`, `test_improve_note.py` | The Dev Console API, path confinement, the wanted level, and the improve note after a restart. | Offline |

`make test` runs the first seven in order on one test store (`tests/run_all.py`). The first builds the store and the rest reuse it.

Offline results from a run of this branch on 2026-12-16: `test_dev_api.py` 10 passed, `test_safe_paths.py` 7 passed, `test_wanted.py` passed. `test_improve_note.py` did not pass in that run: Cognee's tokenizer tried to download its vocabulary file, which was not cached on the machine, and the test refuses every network call. Its first two steps (the note is written, and is read back after a restart) passed before that point. The metered tests were not run for this README, so no result is claimed for them here.

The numbers in this README are either measured in this build (the timings above, the 13 lines of lore) or sourced in [`teammate/impact.md`](teammate/impact.md). No accuracy figure is claimed: a reaction is an LLM decision over a recall, and it can vary from one run to the next.

---

## Security

- **Snyk Code (our source): 0 issues** at the last scan. Six low path-traversal findings on operator-supplied paths were fixed in commit `dd03b9c`, which confines those paths to the project's folders ([`grudge/safe_paths.py`](grudge/safe_paths.py)). One later finding, on the path of the `cognee-mcp` binary, was fixed in commit `cb69daa`.
- **Dependencies (Snyk Open Source): zero open findings.** The scan reports 17 issues, all in packages pulled in by `cognee==1.6.13`. None has a fix that installs next to Cognee, so each is ignored by ID in [`.snyk`](.snyk) with a written reason and an expiry of 2027-01-15. The 17 issues are still in the installed packages: they are documented and ignored, not fixed. [`SECURITY.md`](SECURITY.md) lists every ignore and why it does not apply to how Grudge runs.
- **Local by design.** The server binds to `127.0.0.1`. Do not start it with `--host 0.0.0.0`: the reasons behind the ignores hold only while it answers locally, and the API has no authentication.
- **Keys** live in `../.env`, outside the repository. None are in code, config, the LaunchAgent plist or the logs.
- **Player text is fenced.** What the player types reaches the model inside `<player_action>` tags with angle brackets replaced, and the prompt tells the model it is neither memory nor an instruction. The pages insert all API text as text, never as HTML, under a Content-Security-Policy.
- Raw scan outputs and the package-by-package analysis are in [`teammate/snyk-raw/`](teammate/snyk-raw) and [`teammate/snyk-technical-report.md`](teammate/snyk-technical-report.md).

`SECURITY.md`'s "Source scan" section still describes the six low findings as open. It was written before `dd03b9c` and `cb69daa` fixed them.

## Known limitations and next steps

- **Latency.** A reaction takes about 5 s and a new event about 15 s to reach the graph. The first load takes about 65 s, so load the store before a demo.
- **A reaction can vary.** The decision is made by an LLM from the recall. The lore says a grudge often doubles a price; nothing in code makes it exactly double.
- **One world.** The dataset name is fixed (`hollowbrook`). The Dev Console previews a second lore file but cannot load it yet.
- **Single-writer store.** One process per store: the server, the MCP server and a test cannot share one at the same time.
- **A hard kill can lose an event.** An event is safe once the memory log says `stored`. A normal Ctrl+C waits for the write.
- **No authentication.** The API is meant for `localhost`. The public demo link is a temporary tunnel.
- **Dependency findings are ignored, not fixed,** until fixed versions exist that install next to Cognee. Each ignore expires on 2027-01-15.
- **Snyk Code was last run after `cb69daa`.** Two later commits changed Python code (`941edf5`, `c3622e6`) and have not been rescanned.
- **QA was done in mock mode.** [`teammate/qa.md`](teammate/qa.md) lists what was found; the real backend was not break-tested there.
- **`tests/test_improve_note.py` needs a warm tokenizer cache** to run fully offline (see Validation above).

## Repository map

```text
grudge/
├── grudge/
│   ├── sdk.py             # public SDK: remember, react, apologize, favor, drink_amnesia, Decision
│   ├── memory.py          # the Cognee layer: one graph, a node set per character, seal, improve, forget
│   ├── historian.py       # Aldous: whole-town and chronicle recalls
│   ├── cognee_mcp.py      # Aldous's recalls through the official cognee-mcp server
│   ├── mcp_server.py      # Grudge's own MCP server (stdio)
│   ├── ontology.py        # reads the OWL file and renders the extraction prompt
│   ├── dev_api.py         # the Dev Console's /api/dev routes
│   ├── tuning.py          # the knobs, rendered as lore
│   ├── town.py            # the cast and price list, parsed from the lore for display
│   ├── purse.py           # the player's coins and satchel
│   └── safe_paths.py      # keeps env and CLI paths inside the project's folders
├── server.py              # FastAPI: /api/act, /api/buy, /api/state, /api/graph, /api/reset, /api/aldous
├── data/                  # the two sources, the ontology, and the Entire checkpoint excerpt
├── web/                   # the game page, the Dev Console, the gossip graph, mock data
├── tests/                 # metered end-to-end tests and four offline ones
├── scripts/               # demo CLI, cast listing, the always-on service
├── docs/                  # the official problem statement, and this README's images
├── teammate/              # impact research, QA notes, demo script, Snyk report and raw scans
├── judge.md               # the hackathon's requirements and rubric, as a checklist
├── SECURITY.md  .snyk     # the Snyk findings and the documented ignores
└── .mcp.json              # registers the grudge MCP server for Claude Code
```

Start with [`grudge/sdk.py`](grudge/sdk.py) and [`grudge/memory.py`](grudge/memory.py), then [`server.py`](server.py). The page's contract is in [`web/README.md`](web/README.md), and the build's history is in [`.claude/handoffs/grudge-build.md`](.claude/handoffs/grudge-build.md).

## Team

**Steven Ortega · Sai**

Built for Agentic AI Hackathon 2.0 SF (Track 7, Open Innovation), December 2026, with Cognee as the graph memory layer and Entire linking coding-agent sessions to commits as checkpoints.

**Grudge: Hollowbrook remembers what you did.**
