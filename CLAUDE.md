# CLAUDE.md: Grudge (read this first)

## What we're building
Grudge is a tiny town (Hollowbrook) where every character remembers what the player did and gossips about it. Memory lives in a **Cognee knowledge graph**, not in the session, so it survives a restart.
Demo moment: the player insults Mara the baker, we restart the app, and Bram the blacksmith (Mara's cousin) charges double, because the graph knows they're family and the gossip spread.
Pitch: drop-in character memory for indie game devs, with zero hand-written reaction scripts.
Hackathon: Agentic AI Hackathon 2.0 SF, Track 7 (Open Innovation). **Submission deadline: 4:30 PM PT, Dec 15, 2026.**

## Cognee operation = game mechanic
- `remember` = a character witnesses an event (or hears gossip)
- `recall` = a character decides how to treat the player
- `improve` / feedback = an apology or favor softens a grudge
- `forget` = Wenna's amnesia potion

## Hard rules (break any and we're disqualified)
1. At least 2 distinct sources loaded into Cognee: `data/town_lore.md` and `data/witnessed_events.md`.
2. Every reaction comes from a runtime Cognee recall. **Nothing hard-coded.** Family ties (Bram is Mara's cousin) must come from the graph, never from code or prompts.
3. Memory survives a fresh start (kill the server, restart, the grudge is still there).
4. Built with Entire: commit often so checkpoints link to commits.
5. Memory is load-bearing: with Cognee off, the shopkeepers have nothing to go on.

## Judging rubric
Full scorecard, bonus list and submission checklist: `judge.md`. Official statement: `docs/official-problem-statement.pdf`.

| Criterion | Weight | What judges look for |
|---|---|---|
| Depth of Cognee integration | 25% | Load-bearing graph memory, recalled at runtime, persistent across sessions |
| Technical execution | 25% | Working demo, clean architecture, sensible error handling |
| Real-world impact | 20% | A real bottleneck, a clear user, measurable time saved |
| Use of Entire | 15% | A decision story from a real checkpoint (tried, learned, changed); extra for giving it to the app or using a Trail |
| Demo and storytelling | 10% | Clear before-and-after, visible memory, tight live demo |
| Security | 5% | No vulnerabilities (Snyk) |

Memory that feels bolted on is scored down. Rule 4 also needs `entire enable` run before the first coding-agent change, and one decision checkpoint whose ID goes in the submission.

## Architecture
- Python 3.12, Cognee 1.6.x. The venv is `../.venv` and the env file is `../.env` (LLM_PROVIDER=openai). Never print or commit keys.
- Backend: a small FastAPI app.
- `grudge/sdk.py` is the public SDK: `grudge.remember(witness, event)` and `grudge.react(character, player_action) -> Decision`.
- `Decision` is a structured output, not free text: `{price_multiplier: float, refuse: bool, line: str, memories_used: [str]}`.
- Each character is an agent that shares one Cognee graph but only knows what it witnessed or was told (scope recalls per character, e.g. by node set/dataset).
- Ontology: Character, Family, Event, Grudge.
- cognify runs in the BACKGROUND after remember. Never block play on it.
- Frontend: one simple web page with emoji characters, a chat box, shop prices, and a **gossip graph panel** that lights up the path Mara → cousin → Bram. No game engine.
- Aldous the Town Historian: an Entire decision checkpoint is loaded into Cognee, so asking Aldous "how was this town built?" explains a real development decision.

## Measured timings (smoke test, 11:31 AM)
- Building the graph from both sources takes ~65 s, so pre-load before the demo.
- remember a new event takes ~15 s (background it).
- A reaction takes ~5 s, ~7 s for the first one after a restart (measured 2:45 PM; it was ~12 s). The recall is under 1 s: it stops at the graph context, and the decision call (~4 s) reads that. Show a "thinking…" beat.
- Write new events explicitly ("The player insulted Mara's bread; Mara felt humiliated; Oswin saw it"), or recall hedges.

## Characters (see data/town_lore.md)
Mara (baker), Bram (blacksmith, Mara's cousin), Oswin (tavern keeper, Mara's friend), Hilda (guard captain, Bram's rival), Wenna (herbalist, sells the amnesia potion, Aldous's niece), Aldous (Town Historian).

## Build order
1. SDK + Decision schema + load script
2. FastAPI endpoints: /act, /talk, /state, /graph
3. Web UI with the gossip panel
4. Restart-persistence test
5. improve/forget mechanics
6. Aldous + checkpoint memory
7. Snyk scan + fixes

## Don'ts
- Don't hard-code reactions, prices or relationships.
- Keep the scope shippable by 4:30 PM.
