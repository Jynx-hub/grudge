"""Thin wrapper over Cognee: one shared graph, one node set per character.

Every character's memory lives in the single dataset "hollowbrook". What a
character may recall is scoped by node sets: "town_lore" is common knowledge,
"knows_<name>" holds what that character witnessed or was told.
"""

from __future__ import annotations

import asyncio
import atexit
import json
import os
import re
import sys
import threading
from collections.abc import Callable
from concurrent.futures import Future
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

REPO = Path(__file__).resolve().parent.parent
DATA = REPO / "data"
LORE = DATA / "town_lore.md"
EVENT_LOG = DATA / "witnessed_events.md"
ONTOLOGY = DATA / "hollowbrook_ontology.owl"
DATASET = "hollowbrook"
LORE_SET = "town_lore"
LIVE_SET = "live_events"  # marks records made at runtime; no recall is scoped to it
# Marks the gossip rules the Dev Console published. The record is also in LORE_SET,
# so every character recalls it as a town custom; this set only finds it again.
RULES_SET = "gossip_rules"
# Starts the mark on an apology or favor that cognee.improve() has run for: "improved_<name>".
# It is kept on the stored record and out of the graph, so it changes no recall.
IMPROVED = "improved_"
# How far Cognee's feedback weights (moved by improve) shift recall ranking, 0 to 1.
FEEDBACK_INFLUENCE = 0.3
STORE = Path(os.environ.get("GRUDGE_STORE") or REPO / ".cognee_store").resolve()

# Cognee reads its env file and log level at import time, so set these first.
_env_file = REPO.parent / ".env"
if _env_file.is_file():
    os.environ.setdefault("COGNEE_ENV_FILE", str(_env_file))
os.environ.setdefault("LOG_LEVEL", "ERROR")
# improve() would also distill each feedback session into "lessons". They land
# outside every character's node set, so no recall could use them, and they
# cost a second cognify per apology.
os.environ.setdefault("IMPROVE_STAGES_DISABLED", "distill_sessions")
# Cognee would spend one more LLM call per recall guessing feedback from the next
# question. Grudge gives its feedback explicitly (see amend), so that is off.
os.environ.setdefault("AUTO_FEEDBACK", "false")

import cognee  # noqa: E402
from cognee import SearchType  # noqa: E402
from cognee.context_global_variables import set_database_global_context_variables  # noqa: E402
from cognee.infrastructure.databases.exceptions import DatabaseNotCreatedError  # noqa: E402
from cognee.infrastructure.databases.graph import get_graph_engine  # noqa: E402
from cognee.infrastructure.files.utils.open_data_file import open_data_file  # noqa: E402
from pydantic import BaseModel  # noqa: E402

from grudge import ontology  # noqa: E402

cognee.config.system_root_directory(str(STORE / "system"))
cognee.config.data_root_directory(str(STORE / "data"))

# [Day 1, morning] WITNESS: Mara | ACTOR: ... | EVENT: ... | FEELING: ... | TOLD: Bram, Oswin
_EVENT_LINE = re.compile(r"^\[[^\]]+\]\s*WITNESS:\s*(?P<witness>[^|<]+)\|.*\|\s*TOLD:\s*(?P<told>[^<]+)$")

# [2026-12-15 20:13:42 UTC] WITNESS: Mara | EVENT: ... | TOLD: Bram, Oswin   (written by _record)
_LIVE_LINE = re.compile(
    r"\[(?P<stamp>[^\]]+)\]\s*WITNESS:\s*(?P<witness>[^|]+)\|\s*EVENT:\s*(?P<event>.+)"
    r"\|\s*TOLD:\s*(?P<told>[^|]*)$",
    re.S,
)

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


def _improved(name: str) -> str:
    """The mark on a record saying cognee.improve() ran for it, on this character's memory."""
    return IMPROVED + _knows(name).removeprefix("knows_")


async def _cognify() -> None:
    # The same file twice: Cognee grounds the extracted types in it, and the
    # prompt makes the extractor use its class and relationship names.
    await cognee.cognify(
        datasets=[DATASET],
        ontology_file_path=str(ONTOLOGY),
        custom_prompt=ontology.extraction_prompt(ONTOLOGY),
    )
    await _seal()


async def _seal() -> None:
    """Keep what a record said inside the node sets the record was added with.

    Cognee scopes a recall by node: a character sees every node in their node
    sets and every edge between two such nodes. Two things escape that scope,
    and both would also outlive a forget, so they are removed after each build:

    - Descriptions. An entity has one, readable by every node set it is in, and
      each cognify overwrites it with what the newest record said. An entity
      mentioned by records with different audiences keeps only its name.
    - Edges. "Mara told Bram" joins two characters the whole town knows, so
      the whole town could read it. An edge that someone outside its record's
      audience can see is deleted, unless the lore itself states it.

    What the record said stays in its own chunk and in the edges to the nodes
    only its audience has, which is what a scoped recall reads.
    """
    town = await _town()
    if town is None:
        return
    rows = await cognee.datasets.list_data(town.id)
    async with set_database_global_context_variables(town.id, town.owner_id):
        engine = await get_graph_engine()
        nodes, edges = await engine.get_graph_data()
        properties = dict(nodes)
        sets: dict = {}
        for source, target, label, _ in edges:
            if label == "belongs_to_set":
                sets.setdefault(source, set()).add(properties.get(target, {}).get("name"))

        audiences: dict = {}  # entity -> the node-set groups of the chunks that mention it
        for source, target, label, _ in edges:
            if label != "contains":
                continue
            for chunk, entity in ((source, target), (target, source)):
                if properties.get(chunk, {}).get("type") == "DocumentChunk":
                    audiences.setdefault(entity, set()).add(frozenset(sets.get(chunk, ())))
        for entity, groups in audiences.items():
            node = properties.get(entity, {})
            name = node.get("name")
            if node.get("type") == "Entity" and len(groups) > 1 and node.get("description") != name:
                await engine.update_node(str(entity), {"description": name})

        owners: dict = {}  # edge -> the node sets of each record that wrote it
        for row in rows:
            for edge in await engine.find_edge_source_refs_by_data(str(town.id), str(row.id)):
                owners.setdefault(edge, []).append(set(_sets(row)))
        exposed = []
        for edge, written_for in owners.items():
            if any(LORE_SET in audience for audience in written_for):
                continue  # common knowledge
            both_ends = sets.get(edge.source_id, set()) & sets.get(edge.target_id, set())
            viewers = {name for name in both_ends if name == LORE_SET or name.startswith("knows_")}
            if not all(viewers <= audience for audience in written_for):
                exposed.append(edge)
        await engine.delete_edge_triples(exposed)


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
        entries = [
            f"Source: {entry.name}\n\n{entry.read_text(encoding='utf-8')}"
            for entry in sorted(DATA.glob("checkpoint_*.md"))
        ]
        # The chronicle holds the entries in data/ and no others. A store loaded
        # before a checkpoint was superseded still has the old entry, and Aldous
        # could cite either one. Forgetting that one record is not enough: a node
        # it shares with a current entry outlives the forget. So the whole
        # chronicle goes and is built again. The town is another dataset, with
        # its own graph, and is not touched.
        chronicle = await _dataset(CHRONICLE)
        if chronicle is not None:
            for row in await cognee.datasets.list_data(chronicle.id):
                if await _stored_text(row) not in entries:
                    await cognee.forget(dataset_id=chronicle.id)
                    break
        for entry in entries:
            await cognee.add(entry, dataset_name=CHRONICLE, node_set=[CHRONICLE])
        if entries:
            await cognee.cognify(datasets=[CHRONICLE])
        return len(entries)


def load_chronicle() -> int:
    """Make the chronicle hold the checkpoint entries in data/, replacing any
    superseded ones. Returns how many entries it holds."""
    return run(_load_chronicle())


async def _drop_session(session_id: str) -> None:
    """Delete a used-up session. A failed cleanup must not replace the caller's
    result or error; the session has a one-off name and is never read again."""
    try:
        await cognee.session.delete_session(session_id)
    except Exception:  # noqa: BLE001
        pass


async def _recall(
    node_sets: list[str] | None,
    question: str,
    response_model=None,
    session_id: str | None = None,
    only_context: bool = False,
    dataset: str = DATASET,
    query_type: SearchType = SearchType.GRAPH_COMPLETION,
) -> list:
    """One recall over a dataset scoped to node sets, answered from the graph alone.

    node_sets None reads the whole dataset: every villager's memory at once.
    Only the Town Historian recalls like that; a villager never does.

    With only_context Cognee stops after retrieval: the result is the question
    and the graph context it found for it, and no model writes an answer.

    Cognee puts a session's earlier questions and answers in front of the next
    answer, and without a session id it uses one default session for the whole
    dataset. That would hand one character's answers to another, and bring a
    forgotten grudge back. So each recall gets a session of its own, deleted
    as soon as it has answered, unless the caller wants to keep it.
    """
    throwaway = session_id is None
    session_id = session_id or f"recall_{uuid4().hex}"
    try:
        results = await cognee.recall(
            question,
            query_type=query_type,
            datasets=[dataset],
            node_name=node_sets,
            response_model=response_model,
            session_id=session_id,
            feedback_influence=FEEDBACK_INFLUENCE,
            only_context=only_context,
        )
    finally:
        if throwaway:
            await _drop_session(session_id)
    # Cognee answers a cold or failed graph with a "system" status marker, not an
    # error. A character must never mistake that message for a memory.
    answers = [r for r in results if getattr(r, "source", None) != "system"]
    if results and not answers:
        raise MemoryNotReady(getattr(results[0], "text", None) or "Cognee has no graph to answer from")
    return answers


async def _characters() -> dict[str, str]:
    """Everyone the graph types as a Character: lowercase name -> display name.

    Read from the graph, not from code: an entity counts when its is_a chain
    reaches the ontology class Character (the extractor's "person" is a subclass).
    """
    nodes, edges = await _graph()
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


Status = Callable[[str], None]  # told "cognifying" once the record is in and the graph is building


async def _record(
    witness: str, event_text: str, on_status: Status | None
) -> tuple[list[str], str, list[str]]:
    """Gossip, add and cognify one event. The caller holds the write lock.

    Returns who the witness told, and the record as Cognee stores it: its text
    and its node sets.
    """
    told = await _gossip_targets(witness)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    record = (
        f"[{stamp}] WITNESS: {witness} | EVENT: {event_text} "
        f"| TOLD: {', '.join(told) or 'none'}"
    )
    document = f"Source: {EVENT_LOG.name} (live)\n\n{record}"
    sets = [LIVE_SET, *(_knows(name) for name in [witness, *told])]
    await cognee.add(document, dataset_name=DATASET, node_set=sets)
    if on_status:
        on_status("cognifying")
    await _cognify()
    return told, document, sets


async def _remember(witness: str, event_text: str, on_status: Status | None) -> list[str]:
    async with _write_lock:
        told, _, _ = await _record(witness, event_text, on_status)
        return told


def _in_background(coro) -> Future:
    """Start a write nobody waits for: its failure is reported, and the exit hook stays first."""
    future = submit(coro)
    future.add_done_callback(_report_failure)
    # Exit hooks run newest first, and Cognee registers its own when it opens its
    # stores; those cancel work in flight. Re-register ours so the warning comes first.
    atexit.unregister(_flush_at_exit)
    atexit.register(_flush_at_exit)
    return future


def remember(witness: str, event_text: str, on_status: Status | None = None) -> Future:
    """Record an event a character witnessed. Returns at once.

    Gossip and cognify run on the background loop; the Future resolves to the
    names the witness told.
    """
    return _in_background(_remember(witness, event_text, on_status))


async def _retag(document: str, sets: list[str]) -> None:
    """Replace the node sets on a record Cognee already holds. The caller holds the write lock.

    Cognee skips content it has already added. With that skip off, adding the
    same text again patches its record: the node sets are replaced, and the
    graph built from it is left as it is, so nothing is cognified again.
    """
    await cognee.add(
        document,
        dataset_name=DATASET,
        node_set=sets,
        incremental_loading=False,
        data_cache=False,
    )


async def _amend(
    character: str, event_text: str, grudge_question: str, on_status: Status | None
) -> list[str]:
    async with _write_lock:
        session = f"amends_{_knows(character)}_{uuid4().hex}"
        try:
            # The character recalls the grudge inside a session, so Cognee notes which
            # graph nodes and edges the grudge rests on. Rating that answer 1 of 5 is
            # the amends: improve() then moves those elements' feedback_weight down.
            await _recall([LORE_SET, _knows(character)], grudge_question, session_id=session)
            entries = await cognee.session.get_session(session, last_n=1)
            if entries:
                await cognee.session.add_feedback(
                    session, entries[-1].qa_id, feedback_text=event_text, feedback_score=1
                )
            told, document, sets = await _record(character, event_text, on_status)
            await cognee.improve(
                DATASET,
                session_ids=[session],
                review_conflicts=False,
                build_global_context_index=False,
            )
            # improve also stores the session's Q&A as a document of its own. It
            # quotes the grudge outside every character's node set, so it is
            # forgotten again at once; the lowered weights are what stays.
            await _forget_session_documents()
            await _seal()
            # Last, so the record says improve ran only when all of the above did.
            # The mark is in Cognee with the record: it is read back after a restart
            # (see _live_records) and goes when the record is forgotten.
            await _retag(document, [*sets, _improved(character)])
            return told
        finally:
            await _drop_session(session)


def amend(
    character: str, event_text: str, grudge_question: str, on_status: Status | None = None
) -> Future:
    """Record an apology or favor and let Cognee's improve loop soften the grudge.

    Two things happen. The character witnesses the event like any other, so it is
    recalled next time. And the grudge the character recalls for grudge_question
    gets negative feedback, which cognee.improve() turns into lower feedback
    weights on the grudge's graph elements. Once improve has run, the stored
    record is marked with it. Returns at once, like remember().
    """
    return _in_background(_amend(character, event_text, grudge_question, on_status))


async def _recall_text(character: str, question: str, only_context: bool = False) -> str:
    results = await _recall([LORE_SET, _knows(character)], question, only_context=only_context)
    return "\n".join(text for r in results if (text := getattr(r, "text", None)))


def recall(character: str, question: str) -> str:
    """Answer a question using only town lore and what this character knows."""
    return run(_recall_text(character, question))


async def recall_context(
    question: str,
    node_sets: list[str] | None = None,
    dataset: str = DATASET,
    query_type: SearchType = SearchType.GRAPH_COMPLETION,
) -> str:
    """The context Cognee retrieves for a question, with no answer written from it.

    Left unscoped it reads the whole town: the lore and everything any villager
    witnessed or was told, events recorded at runtime included.
    """
    results = await _recall(node_sets, question, only_context=True, dataset=dataset, query_type=query_type)
    return "\n".join(text for r in results if (text := getattr(r, "text", None)))


async def _recall_all(character: str, questions: list[str], only_context: bool) -> list[str]:
    return list(
        await asyncio.gather(*(_recall_text(character, q, only_context) for q in questions))
    )


def recall_all(character: str, questions: list[str], only_context: bool = False) -> list[str]:
    """Several scoped recalls at once, so they cost one recall's wait.

    With only_context each result is the graph context Cognee retrieved for the
    question, not an answer written from it: one model call fewer per recall.
    """
    return run(_recall_all(character, questions, only_context))


async def _dataset(name: str):
    """A dataset's row, or None before its first load."""
    try:
        datasets = await cognee.datasets.list_datasets()
    except DatabaseNotCreatedError:  # a store nothing was ever loaded into
        return None
    return next((dataset for dataset in datasets if dataset.name == name), None)


async def _town():
    """The town's dataset row, or None before the first load."""
    return await _dataset(DATASET)


async def _is_loaded() -> bool:
    town = await _town()
    if town is None:
        return False
    # Cognee's own record of the last cognify. A load that was cut short leaves
    # the dataset in place but not COMPLETED, and load_town() can pick it up:
    # add skips what is already stored and cognify builds what is missing.
    status = (await cognee.datasets.get_status([town.id])).get(str(town.id))
    return getattr(status, "value", status) == "DATASET_PROCESSING_COMPLETED"


def is_loaded() -> bool:
    """True once the town's sources are in this store and its graph is built."""
    return run(_is_loaded())


async def _live_records() -> list[dict]:
    town = await _town()
    if town is None:
        return []
    records = []
    for row in await cognee.datasets.list_data(town.id):
        sets = _sets(row)
        if LIVE_SET not in sets:
            continue
        match = _LIVE_LINE.search(await _stored_text(row))
        if match:
            witness = match["witness"].strip()
            records.append(
                {
                    "id": str(row.id),
                    "at": match["stamp"],
                    "witness": witness,
                    "text": match["event"].strip(),
                    "told": _names(match["told"]),
                    # Who can recall it now. The text keeps naming someone who has since forgotten.
                    "sets": sets,
                    # Who cognee.improve() ran for when this was recorded: the witness of
                    # an apology or favor (see _amend). None for any other record.
                    "improved": witness if _improved(witness) in sets else None,
                }
            )
    return sorted(records, key=lambda record: record["at"])


def live_records() -> list[dict]:
    """What the town remembers the player doing, oldest first, read back from Cognee."""
    return run(_live_records())


_RULES_HEADER = (
    "These are Hollowbrook's current gossip rules, set by the game's developer. "
    'They replace the "Gossip rules" in town_lore.md wherever the two differ.'
)


async def _publish_rules(rules: str, on_status: Status | None) -> None:
    async with _write_lock:
        town = await _town()
        if town is None:
            raise MemoryNotReady("The town is not loaded yet, so there is no lore to publish into.")
        # One published set of rules at a time: the last publish replaces the one before.
        for row in await cognee.datasets.list_data(town.id):
            if RULES_SET in _sets(row):
                await cognee.forget(data_id=row.id, dataset_id=town.id)
        await cognee.add(
            f"Source: gossip_rules.md (published from the Dev Console)\n\n{_RULES_HEADER}\n\n{rules}",
            dataset_name=DATASET,
            node_set=[LORE_SET, RULES_SET],
        )
        if on_status:
            on_status("cognifying")
        await _cognify()


def publish_rules(rules: str, on_status: Status | None = None) -> Future:
    """Put a "## Gossip rules" section into the town's lore, replacing any published before.

    It goes in as common knowledge (LORE_SET), so every character's customs recall
    and every gossip recall reads it from then on. Returns at once; the cognify
    runs on the background loop, like remember().
    """
    return _in_background(_publish_rules(rules, on_status))


async def _published_rules() -> str | None:
    town = await _town()
    if town is None:
        return None
    for row in await cognee.datasets.list_data(town.id):
        if RULES_SET in _sets(row):
            text = await _stored_text(row)
            start = text.find("## ")
            return text[start:] if start >= 0 else text
    return None


def published_rules() -> str | None:
    """The gossip rules last published into the graph, or None if none were."""
    return run(_published_rules())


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


def in_scope(character: str) -> str:
    """All the text a character's recalls can draw on: the nodes in the lore and in
    the character's own node set, and the edges between those nodes."""
    nodes, edges = graph()
    properties = dict(nodes)
    mine = {LORE_SET, _knows(character)}
    visible = {
        source
        for source, target, label, _ in edges
        if label == "belongs_to_set" and properties.get(target, {}).get("name") in mine
    }
    fields = ("name", "description", "text")
    parts = [str(properties[node].get(field) or "") for node in visible for field in fields]
    parts += [
        f"{label} {edge.get('edge_text') or ''}"
        for source, target, label, edge in edges
        if source in visible and target in visible
    ]
    return "\n".join(parts)


def _sets(row) -> list[str]:
    """Node sets a stored record was added with."""
    sets = row.node_set
    return list((json.loads(sets) if isinstance(sets, str) else sets) or [])


def _is_town_record(sets: list[str]) -> bool:
    """True for the town's own sources (lore, past events, published gossip rules):
    nothing the player's actions wrote, so no forget or reset takes it away."""
    return bool(sets) and all(
        name in (LORE_SET, RULES_SET) or name.startswith("knows_") for name in sets
    )


async def _stored_text(row) -> str:
    async with open_data_file(row.raw_data_location, mode="r") as file:
        return file.read()


async def _forget_session_documents() -> None:
    """Forget what improve() persisted from feedback sessions. The caller holds the write lock."""
    town = await _town()
    for row in await cognee.datasets.list_data(town.id):
        sets = _sets(row)
        if LIVE_SET not in sets and not _is_town_record(sets):
            await cognee.forget(data_id=row.id, dataset_id=town.id)


async def _forget(character: str | None, on_status: Status | None) -> int:
    """Forget what the player did: for one character, or for the whole town (None)."""
    async with _write_lock:
        town = await _town()
        if town is None:
            return 0
        mine = _knows(character) if character else None
        rows = [(row, _sets(row)) for row in await cognee.datasets.list_data(town.id)]
        live = [
            (row, sets) for row, sets in rows if LIVE_SET in sets and (mine is None or mine in sets)
        ]
        # Anything improve() persisted from a feedback session and an interrupted
        # apology left behind. It goes first: it shares the player's graph nodes,
        # and a shared node outlives a forget.
        derived = [
            row for row, sets in rows if LIVE_SET not in sets and not _is_town_record(sets)
        ]
        # A record is one stored item shared by everyone who knows it, so the
        # others get it back under their own node sets once it is forgotten.
        # The mark that improve ran on this character's memory goes with that memory.
        dropped = (mine, _improved(character)) if character else ()
        relearn = []
        for row, sets in live:
            others = [name for name in sets if name not in dropped]
            if mine and any(name.startswith("knows_") for name in others):
                relearn.append((await _stored_text(row), others))
        for row in [*derived, *(row for row, _ in live)]:
            await cognee.forget(data_id=row.id, dataset_id=town.id)
        if on_status:
            on_status("cognifying")
        for text, others in relearn:
            audience = [name for name in others if not name.startswith(IMPROVED)]
            await cognee.add(text, dataset_name=DATASET, node_set=audience)
        if relearn:
            await _cognify()
        # An improve mark someone else still holds goes back on its record, after
        # the graph is built: like the first time, it stays out of the graph.
        for text, others in relearn:
            if any(name.startswith(IMPROVED) for name in others):
                await _retag(text, others)
        return len(live)


def forget(character: str | None = None, on_status: Status | None = None) -> Future:
    """Make a character forget what the player did, with cognee.forget. Returns at once.

    Every runtime record in the character's node set is forgotten; the town's
    lore and past events stay. With no character the whole town forgets the
    player. on_status hears "cognifying" once the forgetting is done and the
    other knowers are getting their copies back. Resolves to the number of
    records forgotten.
    """
    return submit(_forget(character, on_status))


async def _reset() -> None:
    async with _write_lock:
        await cognee.prune.prune_data()
        await cognee.prune.prune_system(metadata=True)


def reset() -> None:
    """Wipe this store (STORE only): raw files, graph, vectors and metadata."""
    run(_reset())
