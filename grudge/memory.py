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
from collections.abc import Callable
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
LIVE_SET = "live_events"  # marks records made at runtime; no recall is scoped to it
# How far Cognee's feedback weights (moved by improve) shift recall ranking, 0 to 1.
FEEDBACK_INFLUENCE = 0.3
STORE = Path(os.environ.get("GRUDGE_STORE") or REPO / ".cognee_store").resolve()

# Cognee reads its env file and log level at import time, so set these first.
_env_file = REPO.parent / ".env"
if _env_file.is_file():
    os.environ.setdefault("COGNEE_ENV_FILE", str(_env_file))
os.environ.setdefault("LOG_LEVEL", "ERROR")

import cognee  # noqa: E402
from cognee import SearchType  # noqa: E402
from cognee.context_global_variables import set_database_global_context_variables  # noqa: E402
from cognee.infrastructure.databases.graph import get_graph_engine  # noqa: E402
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
    return run(_load_town())


async def _recall(
    node_sets: list[str], question: str, response_model=None, session_id: str | None = None
) -> list:
    return await cognee.recall(
        question,
        query_type=SearchType.GRAPH_COMPLETION,
        datasets=[DATASET],
        node_name=node_sets,
        response_model=response_model,
        session_id=session_id,
        feedback_influence=FEEDBACK_INFLUENCE,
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


Status = Callable[[str], None]  # told "cognifying" once the record is in and the graph is building


async def _record(witness: str, event_text: str, on_status: Status | None) -> list[str]:
    """Gossip, add and cognify one event. The caller holds the write lock."""
    told = await _gossip_targets(witness)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    record = (
        f"[{stamp}] WITNESS: {witness} | EVENT: {event_text} "
        f"| TOLD: {', '.join(told) or 'none'}"
    )
    await cognee.add(
        f"Source: {EVENT_LOG.name} (live)\n\n{record}",
        dataset_name=DATASET,
        node_set=[LIVE_SET, *(_knows(name) for name in [witness, *told])],
    )
    if on_status:
        on_status("cognifying")
    await _cognify()
    return told


async def _remember(witness: str, event_text: str, on_status: Status | None) -> list[str]:
    async with _write_lock:
        return await _record(witness, event_text, on_status)


def remember(witness: str, event_text: str, on_status: Status | None = None) -> Future:
    """Record an event a character witnessed. Returns at once.

    Gossip and cognify run on the background loop; the Future resolves to the
    names the witness told.
    """
    return submit(_remember(witness, event_text, on_status))


def _amends_session(character: str) -> str:
    """Cognee session holding a character's rated grudge recalls."""
    return "amends_" + _knows(character)


async def _amend(
    character: str, event_text: str, grudge_question: str, on_status: Status | None
) -> list[str]:
    async with _write_lock:
        session = _amends_session(character)
        # The character recalls the grudge inside a session, so Cognee notes which
        # graph nodes and edges the grudge rests on. Rating that answer 1 of 5 is
        # the amends: improve() then moves those elements' feedback_weight down.
        await _recall([LORE_SET, _knows(character)], grudge_question, session_id=session)
        entries = await cognee.session.get_session(session, last_n=1)
        if entries:
            await cognee.session.add_feedback(
                session, entries[-1].qa_id, feedback_text=event_text, feedback_score=1
            )
        told = await _record(character, event_text, on_status)
        await cognee.improve(
            DATASET,
            session_ids=[session],
            review_conflicts=False,
            build_global_context_index=False,
        )
        return told


def amend(
    character: str, event_text: str, grudge_question: str, on_status: Status | None = None
) -> Future:
    """Record an apology or favor and let Cognee's improve loop soften the grudge.

    Two things happen. The character witnesses the event like any other, so it is
    recalled next time. And the grudge the character recalls for grudge_question
    gets negative feedback, which cognee.improve() turns into lower feedback
    weights on the grudge's graph elements. Returns at once, like remember().
    """
    return submit(_amend(character, event_text, grudge_question, on_status))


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


async def _town():
    """The town's dataset row, or None before the first load."""
    for dataset in await cognee.datasets.list_datasets():
        if dataset.name == DATASET:
            return dataset
    return None


async def _graph() -> tuple[list, list]:
    town = await _town()
    if town is None:
        return [], []
    async with set_database_global_context_variables(town.id, town.owner_id):
        engine = await get_graph_engine()
        return await engine.get_graph_data()


def graph() -> tuple[list, list]:
    """Every node (id, properties) and edge (source, target, label, properties) in the town's graph."""
    return run(_graph())


async def _reset() -> None:
    async with _write_lock:
        await cognee.prune.prune_data()
        await cognee.prune.prune_system(metadata=True)


def reset() -> None:
    """Wipe this store (STORE only): raw files, graph, vectors and metadata."""
    run(_reset())
