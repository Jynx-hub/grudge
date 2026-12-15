01M9XRD20RT84STP6ZDRRKS62H

# The Chronicle of Hollowbrook: how the town's memory was built and sealed

Checkpoint ID: 01M9XRD20RT84STP6ZDRRKS62H (an Entire checkpoint, recorded on 2026-12-15)
Commit: 0073083, "Merge core-next into main"
Repository: https://github.com/Jynx-hub/grudge
Files in the checkpoint: grudge/memory.py, grudge/__init__.py and .claude/handoffs/grudge-build.md

Aldous the Town Historian keeps this entry. It is a factual record of how the builders of Grudge built the town of Hollowbrook, taken from Entire checkpoint 01M9XRD20RT84STP6ZDRRKS62H and the message of commit 0073083.

## What the builders set out to do

The builders wanted every villager of Hollowbrook to remember what the player did and to gossip about it, with no hand-written reactions. The memory had to live in a Cognee knowledge graph and survive a restart. Two lines of work had grown apart: one taught Cognee the town's ontology, the other built the game on top of the memory (apologies, favors, the amnesia potion, the server). Commit 0073083 merged them, and the merge had to settle one question: when the whole town shares one graph, how is a villager's event kept from villagers who were never told?

## The decision: sealed per-character memory

Checkpoint 01M9XRD20RT84STP6ZDRRKS62H records the decision, which this chronicle names sealed per-character memory: the ontology drives extraction AND shared Character descriptions are sealed after cognify, so a villager's event never leaks through a shared node.

The decision has two halves, and both are in grudge/memory.py:

1. The ontology drives extraction. The same ontology file, data/hollowbrook_ontology.owl, is given to every cognify twice: once as the ontology Cognee grounds its entities in, and once rendered as the extraction prompt. This makes Cognee extract Character, Family, Event and Grudge with the town's own relationship names.
2. Shared descriptions are sealed after cognify. Cognee keeps one description per entity. After each cognify, a seal step finds every entity that is mentioned by records with different audiences and strips its description down to its name.

## How per-character memory works, and why each villager only knows what they saw

Per-character memory uses Cognee node sets in one shared graph. That was the earlier decision of this build, and this checkpoint keeps it. The whole town shares one Cognee dataset, named "hollowbrook", and therefore one graph. Inside that graph, the node set "town_lore" is common knowledge, and each villager has a node set named "knows_<name>" that holds only what that villager witnessed or was told. When a villager recalls, the recall is scoped to those two node sets. This is why each villager only knows what they saw: a villager's recall cannot reach an event that was never tagged for them.

## How sealing protects that isolation

Node sets alone left one hole. A character the whole town knows, such as Mara, is a single shared node: it sits in the town lore and in every villager's view. Cognee keeps one description on that node, readable from every node set the node is in, and each cognify overwrites it with what the newest record said. So an event told only to some villagers could be written into the description of a shared Character node, and every villager's recall could then read it there.

Sealing closes the hole. Once a shared node's description is only its name, the node tells nobody anything. What a record said stays where it is scoped: in the record's own chunk and edges, which only its audience's node sets hold. A villager who was never told still finds the shared Character node, and finds no event on it.

## The alternatives the builders rejected

1. Per-villager datasets. Rejected. Each dataset gets its own graph, so a family tie and an event could not meet in one traversal. A villager could not connect an insult to their own relative.
2. Unsealed shared nodes. Rejected. They leak what only some villagers were told.

## Why the builders chose this

The ontology makes Cognee extract Character, Family, Event and Grudge with the town's own relationship names. Sealing strips the one shared description Cognee keeps per entity, which differently scoped records would otherwise overwrite and expose to every villager. Together they keep one graph, where gossip can travel along family and friendship, and still limit who knows what.
