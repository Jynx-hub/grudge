"""Thin wrapper over Cognee: one shared graph, one node set per character.

Every character's memory lives in the single dataset "hollowbrook". What a
character may recall is scoped by node sets: "town_lore" is common knowledge,
"knows_<name>" holds what that character witnessed or was told.
"""

from __future__ import annotations

import asyncio
import atexit
import os
import re
import sys
import threading
from concurrent.futures import Future
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
DATA = REPO / "data"
LORE = DATA / "town_lore.md"
EVENT_LOG = DATA / "witnessed_events.md"
ONTOLOGY = DATA / "hollowbrook_ontology.owl"
DATASET = "hollowbrook"
LORE_SET = "town_lore"
STORE = Path(os.environ.get("GRUDGE_STORE") or REPO / ".cognee_store").resolve()

# Cognee reads its env file and log level at import time, so set these first.
_env_file = REPO.parent / ".env"
if _env_file.is_file():
    os.environ.setdefault("COGNEE_ENV_FILE", str(_env_file))
os.environ.setdefault("LOG_LEVEL", "ERROR")

import cognee  # noqa: E402
from cognee import SearchType  # noqa: E402
from pydantic import BaseModel  # noqa: E402

from grudge import ontology  # noqa: E402

cognee.config.system_root_directory(str(STORE / "system"))
cognee.config.data_root_directory(str(STORE / "data"))

# [Day 1, morning] WITNESS: Mara | ACTOR: ... | EVENT: ... | FEELING: ... | TOLD: Bram, Oswin
_EVENT_LINE = re.compile(r"^\[[^\]]+\]\s*WITNESS:\s*(?P<witness>[^|<]+)\|.*\|\s*TOLD:\s*(?P<told>[^<]+)$")

# One event loop thread owns every Cognee call: Cognee's async engines must not
# be shared across loops, and callers get a Future back instead of waiting.
_loop = asyncio.new_event_loop()
threading.Thread(target=_loop.run_forever, name="grudge-cognee", daemon=True).start()
_pending: set[Future] = set()
_write_lock = asyncio.Lock()  # one cognify at a time on the dataset
failures: list[str] = []  # background remembers that failed, for the caller to show


class MemoryNotReady(RuntimeError):
    """Cognee has no graph to answer from (not loaded yet, or its build failed)."""


class GossipTargets(BaseModel):
    """Who a witness would tell, as answered by the graph."""

    names: list[str]


def submit(coro) -> Future:
    """Schedule a coroutine on the Cognee loop and return at once."""
    future = asyncio.run_coroutine_threadsafe(coro, _loop)
    _pending.add(future)
    future.add_done_callback(_pending.discard)
    return future


def run(coro):
    """Run a coroutine on the Cognee loop and wait for its result."""
    return submit(coro).result()


def flush(timeout: float | None = None) -> None:
    """Wait for background remembers. Call it before the process exits.

    A failed remember is not raised here: it is on its own Future and in `failures`.
    """
    for future in list(_pending):
        future.exception(timeout)
    run(cognee.wait_for_background_tasks(timeout))


def _flush_at_exit() -> None:
    # Last resort only. Once the interpreter is shutting down Python refuses new
    # executor work, which Cognee's graph and vector stores need, so a remember
    # still running here usually cannot finish. Say so instead of losing it quietly.
    if _pending:
        print(
            f"grudge: {len(_pending)} remember(s) still running at exit and may be lost; "
            "call grudge.flush() before exiting.",
            file=sys.stderr,
        )
        try:
            flush(timeout=60)
        except Exception as error:
            print(f"grudge: could not finish them: {type(error).__name__}: {error}", file=sys.stderr)


atexit.register(_flush_at_exit)


def _report_failure(future: Future) -> None:
    """A background remember has no caller waiting, so record and print its failure."""
    if future.cancelled():
        return
    error = future.exception()
    if error is not None:
        failures.append(f"{type(error).__name__}: {error}")
        print(f"grudge: a remember failed: {failures[-1]}", file=sys.stderr)


def _names(field: str) -> list[str]:
    names = [name.strip() for name in field.split(",")]
    return [name for name in names if name and name.lower() != "none"]


def _knows(name: str) -> str:
    """Node set holding what a character witnessed or was told."""
    first = name.strip().split()[0].lower()
    return "knows_" + re.sub(r"[^a-z0-9]", "", first)


async def _cognify() -> None:
    # The same file twice: Cognee grounds the extracted types in it, and the
    # prompt makes the extractor use its class and relationship names.
    await cognee.cognify(
        datasets=[DATASET],
        ontology_file_path=str(ONTOLOGY),
        custom_prompt=ontology.extraction_prompt(ONTOLOGY),
    )


async def _load_town() -> int:
    async with _write_lock:
        await cognee.add(
            f"Source: {LORE.name}\n\n{LORE.read_text(encoding='utf-8')}",
            dataset_name=DATASET,
            node_set=[LORE_SET],
        )
        events = 0
        for line in EVENT_LOG.read_text(encoding="utf-8").splitlines():
            match = _EVENT_LINE.match(line.strip())
            if not match:
                continue
            knowers = _names(match["witness"]) + _names(match["told"])
            await cognee.add(
                f"Source: {EVENT_LOG.name}\n\n{line.strip()}",
                dataset_name=DATASET,
                node_set=[_knows(name) for name in knowers],
            )
            events += 1
        await _cognify()
        return events


def load_town() -> int:
    """Load both town sources into the graph. Returns the number of past events."""
    events = run(_load_town())
    load_chronicle()
    return events


# The build's own history (Entire checkpoints). Its own dataset, so its own
# graph: no villager's recall can reach it, and Aldous's cannot reach the town.
CHRONICLE = "chronicle"


async def _load_chronicle() -> int:
    async with _write_lock:
        entries = sorted(DATA.glob("checkpoint_*.md"))
        for entry in entries:
            await cognee.add(
                f"Source: {entry.name}\n\n{entry.read_text(encoding='utf-8')}",
                dataset_name=CHRONICLE,
                node_set=[CHRONICLE],
            )
        if entries:
            await cognee.cognify(datasets=[CHRONICLE])
        return len(entries)


def load_chronicle() -> int:
    """Load the checkpoint entries as a third source. Returns how many were loaded."""
    return run(_load_chronicle())


async def _recall(node_sets: list[str], question: str, response_model=None) -> list:
    results = await cognee.recall(
        question,
        query_type=SearchType.GRAPH_COMPLETION,
        datasets=[DATASET],
        node_name=node_sets,
        response_model=response_model,
    )
    # Cognee answers a cold or failed graph with a "system" status marker, not an
    # error. A character must never mistake that message for a memory.
    answers = [r for r in results if getattr(r, "source", None) == "graph"]
    markers = [r for r in results if getattr(r, "source", None) == "system"]
    if markers and not answers:
        raise MemoryNotReady(getattr(markers[0], "text", "Cognee has no graph to answer from"))
    return answers


async def _characters() -> dict[str, str]:
    """Everyone the graph types as a Character: lowercase name -> display name.

    Read from the graph, not from code: an entity counts when its is_a chain
    reaches the ontology class Character (the extractor's "person" is a subclass).
    """
    from cognee.context_global_variables import set_database_global_context_variables
    from cognee.infrastructure.databases.graph import get_graph_engine
    from cognee.modules.data.methods import get_datasets_by_name
    from cognee.modules.users.methods import get_default_user

    user = await get_default_user()
    datasets = await get_datasets_by_name([DATASET], user.id)
    if not datasets:
        return {}
    async with set_database_global_context_variables(datasets[0].id, datasets[0].owner_id):
        nodes, edges = await (await get_graph_engine()).get_graph_data()
    props = dict(nodes)
    parents: dict[str, set[str]] = {}
    for source, target, relationship, _ in edges:
        if relationship == "is_a":
            parents.setdefault(source, set()).add(target)

    def is_character(node_id: str, seen: frozenset = frozenset()) -> bool:
        node = props.get(node_id, {})
        if node.get("type") == "EntityType" and str(node.get("name", "")).lower() == "character":
            return True
        return any(
            is_character(parent, seen | {node_id})
            for parent in parents.get(node_id, ())
            if parent not in seen
        )

    names = {}
    for node_id, node in nodes:
        name = str(node.get("name", "")).strip()
        if node.get("type") == "Entity" and name.isalpha() and is_character(node_id):
            names[name.lower()] = name.capitalize()
    return names


async def _gossip_targets(witness: str) -> list[str]:
    """Ask the graph who this witness would tell. No relationship lives in code."""
    results = await _recall(
        [LORE_SET],
        f"Who would {witness} tell about something they witnessed? Apply the town's "
        f"gossip rules to {witness}'s own relationships and name each person.",
        response_model=GossipTargets,
    )
    # The answer is free text from an LLM ("Mara's cousin Bram", "Oswin and Hilda").
    # Keep only words that name a Character in the graph, so gossip is never
    # tagged to a node set that no character reads.
    characters = await _characters()
    if not characters:
        print("grudge: the graph holds no Character entities, so gossip cannot spread.", file=sys.stderr)
    told: dict[str, None] = {}
    for result in results:
        structured = getattr(result, "structured", None)
        if isinstance(structured, dict):
            structured = GossipTargets.model_validate(structured)
        for answer in getattr(structured, "names", None) or []:
            for word in re.findall(r"[A-Za-z]+", answer):
                name = characters.get(word.lower())
                if name and _knows(name) != _knows(witness):
                    told[name] = None
    return list(told)


async def _remember(witness: str, event_text: str) -> list[str]:
    async with _write_lock:
        told = await _gossip_targets(witness)
        stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
        record = (
            f"[{stamp}] WITNESS: {witness} | EVENT: {event_text} "
            f"| TOLD: {', '.join(told) or 'none'}"
        )
        await cognee.add(
            f"Source: {EVENT_LOG.name} (live)\n\n{record}",
            dataset_name=DATASET,
            node_set=[_knows(name) for name in [witness, *told]],
        )
        await _cognify()
        return told


def remember(witness: str, event_text: str) -> Future:
    """Record an event a character witnessed. Returns at once.

    Gossip and cognify run on the background loop; the Future resolves to the
    names the witness told.
    """
    future = submit(_remember(witness, event_text))
    future.add_done_callback(_report_failure)
    # Exit hooks run newest first, and Cognee registers its own when it opens its
    # stores; those cancel work in flight. Re-register ours so the warning comes first.
    atexit.unregister(_flush_at_exit)
    atexit.register(_flush_at_exit)
    return future


async def _recall_text(character: str, question: str) -> str:
    results = await _recall([LORE_SET, _knows(character)], question)
    return "\n".join(text for r in results if (text := getattr(r, "text", None)))


def recall(character: str, question: str) -> str:
    """Answer a question using only town lore and what this character knows."""
    return run(_recall_text(character, question))


async def _recall_all(character: str, questions: list[str]) -> list[str]:
    return list(await asyncio.gather(*(_recall_text(character, q) for q in questions)))


def recall_all(character: str, questions: list[str]) -> list[str]:
    """Several scoped recalls at once, so they cost one recall's wait."""
    return run(_recall_all(character, questions))


async def _reset() -> None:
    async with _write_lock:
        await cognee.prune.prune_data()
        await cognee.prune.prune_system(metadata=True)


def reset() -> None:
    """Wipe this store (STORE only): raw files, graph, vectors and metadata."""
    run(_reset())
