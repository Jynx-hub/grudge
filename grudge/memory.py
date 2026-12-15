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
    """Wait for background remembers, so a process can exit without losing them."""
    for future in list(_pending):
        future.exception(timeout)  # waits; failures stay on the caller's Future
    run(cognee.wait_for_background_tasks(timeout))


atexit.register(flush)


def _names(field: str) -> list[str]:
    names = [name.strip() for name in field.split(",")]
    return [name for name in names if name and name.lower() != "none"]


def _knows(name: str) -> str:
    """Node set holding what a character witnessed or was told."""
    first = name.strip().split()[0].lower()
    return "knows_" + re.sub(r"[^a-z0-9]", "", first)


async def _cognify() -> None:
    await cognee.cognify(datasets=[DATASET], ontology_file_path=str(ONTOLOGY))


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
    return await cognee.recall(
        question,
        query_type=SearchType.GRAPH_COMPLETION,
        datasets=[DATASET],
        node_name=node_sets,
        response_model=response_model,
    )


async def _gossip_targets(witness: str) -> list[str]:
    """Ask the graph who this witness would tell. No relationship lives in code."""
    results = await _recall(
        [LORE_SET],
        f"Who would {witness} tell about something they witnessed? Apply the town's "
        f"gossip rules to {witness}'s own relationships and name each person.",
        response_model=GossipTargets,
    )
    told: dict[str, None] = {}
    for result in results:
        structured = getattr(result, "structured", None)
        if isinstance(structured, dict):
            structured = GossipTargets.model_validate(structured)
        for name in getattr(structured, "names", None) or []:
            if name.strip() and _knows(name) != _knows(witness):
                told[name.strip().split()[0]] = None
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
    return submit(_remember(witness, event_text))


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
