"""Grudge over MCP: the town's Cognee memory for any MCP client, on stdio.

Four tools. Each one is answered by a Cognee call made through Grudge's own
memory layer at the moment it is called, so a client sees the same memory the
game does: one graph, scoped per character by node set. Nothing about the town
is written here: who lives in it and how they are tied comes out of the graph.

Run from the repo root:  ../.venv/bin/python -m grudge.mcp_server
GRUDGE_STORE picks the store (default .cognee_store). The store is single-writer:
do not run this next to the game server on the same store.
"""

from __future__ import annotations

import asyncio
import os
import re
import sys
from io import TextIOWrapper

import anyio
from mcp.server.fastmcp import FastMCP
from mcp.server.stdio import stdio_server

import grudge
from grudge import memory, ontology

_NOT_LOADED = (
    "The town's memory is not loaded in this store. Load it first: scripts/demo_cli.py load"
)

server = FastMCP(
    "grudge",
    instructions=(
        "The memory of a small game town, held in a Cognee knowledge graph. Every character "
        "remembers what they witnessed or were told, and nothing else. Call town_graph first "
        "to see who lives there, then recall_town to ask what one of them knows, "
        "remember_event to have characters witness something new, and ask_aldous for what "
        "the whole town knows, or how it was built. Every tool but town_graph makes metered LLM calls."
    ),
)


def _cast() -> dict[str, str]:
    """The characters the graph holds: lowercase name -> display name."""
    cast = memory.run(memory._characters())
    if not cast:
        raise RuntimeError(_NOT_LOADED)
    return cast


def _resolve(name: str, cast: dict[str, str]) -> str:
    """The graph's own name for a character ("the baker Mara" -> "Mara")."""
    for word in re.findall(r"[A-Za-z]+", name):
        if word.lower() in cast:
            return cast[word.lower()]
    raise ValueError(
        f"The town's graph holds no character named {name!r}. "
        f"It holds: {', '.join(sorted(cast.values()))}."
    )


def _recall_town(question: str, character: str | None) -> dict:
    try:
        if character:
            who = _resolve(character, _cast())
            node_sets = [memory.LORE_SET, memory._knows(who)]
            answer = memory.recall(who, question)
        else:
            who, node_sets = None, []
            # No node sets: the recall ranges over the whole town dataset.
            results = memory.run(memory._recall(None, question))
            answer = "\n".join(text for r in results if (text := getattr(r, "text", None)))
    except memory.MemoryNotReady as error:
        raise RuntimeError(f"{_NOT_LOADED} (Cognee says: {error})") from error
    return {"answer": answer, "asked": who or "the whole town", "node_sets": node_sets}


def _remember_event(text: str, witnesses: list[str]) -> dict:
    if not text.strip():
        raise ValueError("Say what happened: the event text is empty.")
    cast = _cast()
    names = list(dict.fromkeys(_resolve(witness, cast) for witness in witnesses))
    if not names:
        raise ValueError("Name at least one character who witnessed the event.")
    # remember() returns at once; the writes queue up behind one another on the
    # Cognee loop. Wait for all of them, then flush, so the event is on disk
    # (and survives a restart) before the client hears back.
    waiting = [(name, grudge.remember(name, text)) for name in names]
    try:
        recorded = [{"witness": name, "told": future.result()} for name, future in waiting]
    finally:
        grudge.flush()
    knowers = dict.fromkeys(name for record in recorded for name in [record["witness"], *record["told"]])
    return {"event": text, "recorded": recorded, "now_known_by": list(knowers)}


def _ask_aldous(question: str) -> dict:
    try:
        return grudge.ask_aldous(question).model_dump()
    except LookupError as error:  # neither the town nor the chronicle is loaded in this store
        raise RuntimeError(f"Aldous has no records to read from. {error}") from error


def _town_graph() -> dict:
    cast = _cast()
    nodes, edges = memory.graph()
    properties = dict(nodes)

    def entity(node_id) -> str | None:
        node = properties.get(node_id, {})
        return str(node.get("name", "")) if node.get("type") == "Entity" else None

    relationships = sorted(
        {
            (source, label, target)
            for source_id, target_id, label, _ in edges
            if (source := entity(source_id)) and (target := entity(target_id))
        }
    )
    return {
        "characters": sorted(cast.values()),
        "entities_by_class": ontology.instances(nodes, edges, ontology.load(memory.ONTOLOGY)),
        "relationships": [
            {"source": source, "relationship": label, "target": target}
            for source, label, target in relationships
        ],
        "counts": {"nodes": len(nodes), "edges": len(edges)},
    }


# The tools are async and hand the work to a thread: Grudge's memory layer is
# synchronous (it waits on its own Cognee event loop), and a recall or a
# remember takes seconds that must not stall the MCP session.


@server.tool()
async def recall_town(question: str, character: str | None = None) -> dict:
    """Ask the town's memory a question, answered by a Cognee graph recall.

    With `character`, the recall is scoped to that character's node sets: the
    town's common lore plus what that character witnessed or was told. Two
    characters can answer the same question differently. Without `character`,
    the recall ranges over the whole town. Metered: one LLM call.
    """
    return await asyncio.to_thread(_recall_town, question, character)


@server.tool()
async def remember_event(text: str, witnesses: list[str]) -> dict:
    """Record an event that the named characters witnessed.

    Each witness remembers it, and the graph decides who they tell (gossip follows
    the ties it holds). Write the event explicitly: who did what to whom, how they
    felt, who saw it. Returns who was told, once the event is persisted. Takes
    about 20 s per witness. Metered: several LLM calls per witness.
    """
    return await asyncio.to_thread(_remember_event, text, witnesses)


@server.tool()
async def ask_aldous(question: str) -> dict:
    """Ask Aldous, the Town Historian, about the town: what has happened, or how it was built.

    He keeps the town's record: his recall reads the whole town graph (every
    villager's memories, so he can say what the town thinks of the player) and
    the chronicle dataset (the project's Entire checkpoints, loaded into Cognee),
    citing the checkpoint when he answers from it. Metered: one LLM call.
    """
    return await asyncio.to_thread(_ask_aldous, question)


@server.tool()
async def town_graph() -> dict:
    """What the town's graph holds right now, read from Cognee's graph engine.

    `characters` are the names the other tools accept. `entities_by_class` groups
    every entity by its ontology class, and `relationships` lists the edges
    between entities. No LLM call, so it is free and fast.
    """
    return await asyncio.to_thread(_town_graph)


async def _serve() -> None:
    # On stdio, stdout is the protocol channel, and Cognee and its libraries
    # print. Keep the real pipe for the protocol and point fd 1 at stderr, so a
    # stray print (Python or native) ends up in the client's log, not its parser.
    sys.stdout.flush()
    protocol = TextIOWrapper(os.fdopen(os.dup(1), "wb"), encoding="utf-8")
    os.dup2(2, 1)
    async with stdio_server(stdout=anyio.wrap_file(protocol)) as (read, write):
        # What FastMCP.run_stdio_async does, with our own stdout.
        low_level = server._mcp_server
        await low_level.run(read, write, low_level.create_initialization_options())


def main() -> None:
    try:
        anyio.run(_serve)
    finally:
        grudge.flush()  # nothing may still be writing when the process exits


if __name__ == "__main__":
    main()
