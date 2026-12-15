01M9XM27TYCTW1GG7N7MKY78JA

# The Chronicle of Hollowbrook: how the town's memory was built

Checkpoint ID: 01M9XM27TYCTW1GG7N7MKY78JA (an Entire checkpoint, recorded on 2026-12-15)
Commit: 9b65d12, "Add Cognee memory wrapper with per-character node sets"
Repository: https://github.com/Jynx-hub/grudge
Files in the checkpoint: grudge/memory.py and data/hollowbrook_ontology.owl

Aldous the Town Historian keeps this entry. It is a factual record of how the builders of Grudge built the town of Hollowbrook, taken from Entire checkpoint 01M9XM27TYCTW1GG7N7MKY78JA and the message of commit 9b65d12.

## What the builders set out to do

The builders wanted every villager of Hollowbrook to remember what the player did and to gossip about it, with no hand-written reactions. The memory had to live in a Cognee knowledge graph and survive a restart. Before any code was written, one question was flagged as the non-obvious design choice: how to scope per-character memory, so that each villager only knows what they saw or were told.

## The decision: per-character memory through Cognee node sets

Checkpoint 01M9XM27TYCTW1GG7N7MKY78JA records the decision: per-character memory isolation is a Cognee node set, not a dataset. The whole town shares one Cognee dataset, named "hollowbrook", and therefore one graph. Inside that graph, the node set "town_lore" is common knowledge, and each villager has a node set named "knows_<name>" that holds only what that villager witnessed or was told. When a villager recalls, the recall is scoped to those two node sets. This is why each villager only knows what they saw: a villager's recall cannot reach an event that was never tagged for them.

## The alternatives the builders considered

1. One Cognee dataset per villager. Rejected. With Cognee's access control each dataset gets its own graph, so a family tie written in the town lore and an insult recorded as an event could never meet in one graph traversal. A villager could not connect an insult to their own relative.
2. Chunk-level filtering. Not built. It is kept in reserve as the fix if the known limit below ever shows up.

## Why node sets won

One graph with node sets keeps the family tie and the event joinable, while still limiting who knows what. Gossip can travel along family and friendship because the lore and the events live in the same graph.

## The known limit

Node set tags are per entity. A shared node such as "player" can carry an edge into another villager's view once that villager knows any player event.

## Other decisions in the same checkpoint

- One background event loop thread owns every Cognee call. Remembering an event returns at once and cognify, about 15 seconds, runs behind it, so play never waits. Why: Cognee's async engines must not be shared across event loops, and a lock keeps two cognify runs off the dataset at the same time.
- The ontology (Character, Family, Event, Grudge) is a schema-only OWL file passed to every cognify. It declares no individuals, so no relationship is authored outside the town's two data sources. The alternative, Pydantic DataPoints, was not used.
- The builders read Cognee's installed source for node set filtering before writing code, instead of guessing its API.
