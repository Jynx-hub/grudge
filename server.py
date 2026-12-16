"""Grudge web API: Hollowbrook over HTTP, for the web UI.

    POST /api/act    {character, action} -> {decision, event_id}
    POST /api/buy    {character, item} -> {decision, sale, player}
    GET  /api/state  -> {characters: [...], events: [...], player, wanted: {stars, holders}}
    GET  /api/graph  -> {nodes: [...], edges: [...], highlight: [...]}
    POST /api/reset
    POST /api/aldous {question} -> {answer, checkpoint_id, sources, memories_used}
    GET  /           -> the web UI (web/), whose README holds the full contract

Run:  make run     (or: ../.venv/bin/uvicorn server:app --port 8000)

Everything a character decides comes from grudge.react, which is a runtime
Cognee recall. The server keeps only what a page needs between requests: the
latest decision per character and the progress of events on their way into
the graph. Kill it and start it again and it reads both back out of Cognee,
along with which apologies and favors cognee.improve() ran for.
"""

from __future__ import annotations

import os
import re
import threading
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal
from uuid import uuid4

from cognee.infrastructure.llm.LLMGateway import LLMGateway
from fastapi import FastAPI, HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import grudge
from grudge import dev_api, memory, purse, town

WEB = Path(__file__).resolve().parent / "web"
# Asking every character once at startup shows each one's standing straight
# after a restart. It is a handful of metered recalls; GRUDGE_WARM=0 skips it.
WARM = os.environ.get("GRUDGE_WARM", "1") != "0"

_lock = threading.Lock()
# {id, text, status, improved?}: pending -> cognifying -> stored (or failed)
_events: list[dict] = []
_recorded: dict[str, tuple[str, str]] = {}  # event id -> (witness, how the text handed to the SDK ends)
_decisions: dict[str, grudge.Decision] = {}  # latest decision per character
_latest: str | None = None  # who decided last; the graph highlight follows them
_game = 0  # goes up at every reset, so an answer asked before it is not kept after it
_recalls = ThreadPoolExecutor(thread_name_prefix="grudge-recall")  # recalls started ahead of their decision


class Act(BaseModel):
    character: str = Field(min_length=1, max_length=60)
    action: str = Field(min_length=1, max_length=500)


def _character(name: str) -> str:
    """The cast member a request names, as the lore spells it."""
    wanted = name.strip().lower()
    for person in town.cast():
        if person["name"].lower() == wanted:
            return person["name"]
    raise HTTPException(status_code=404, detail="No such character in Hollowbrook.")


def _mood(decision: grudge.Decision | None) -> str:
    """A display label for a decision. Bands on the decided price; nothing per character."""
    if decision is None:
        return "neutral"  # nobody has asked this character yet
    if decision.refuse:
        return "banned"
    if decision.price_multiplier >= 1.5:
        return "hostile"
    if decision.price_multiplier > 1.1:
        return "wary"
    return "calm"


# Moods that mean a character holds something against the player.
_GRUDGES = {"wary", "hostile", "banned"}
MAX_STARS = 5


def _wanted(cast: list[dict], decisions: dict[str, grudge.Decision]) -> dict:
    """The player's wanted level: one star per character who holds a grudge, five at most.

    There is no crime counter. Each holder is a character whose own latest
    decision, a runtime Cognee recall, came out wary, hostile or banned, so the
    stars climb only as far as the gossip has really spread through the graph,
    and after a restart they come back as the cast is asked again.
    """
    holders = [p["name"] for p in cast if _mood(decisions.get(p["name"])) in _GRUDGES]
    return {"stars": min(MAX_STARS, len(holders)), "holders": holders}


def _track(text: str, witness: str | None = None, recorded: str | None = None) -> dict:
    """Start following an event on its way into the graph.

    witness and recorded say which Cognee record the event becomes: who
    witnesses it, and how the text handed to the SDK ends (the event's own
    text unless given). They let _event_ids find the record once it is stored.
    """
    entry = {"id": uuid4().hex, "text": text, "status": "pending"}
    with _lock:
        _events.append(entry)
        if witness:
            _recorded[entry["id"]] = (witness, recorded or text)
    return entry


def _follow(entry: dict, start, who_knows=lambda result: [], improves: str | None = None) -> None:
    """Run a background SDK call for an event, keeping its status current.

    start(on_status) returns the SDK's Future. Once the event is stored, the
    characters it reached are asked again, so their standing reflects it.
    improves names the character the call runs cognee.improve() for; the event
    lists them as "improved" once that has run, whether or not they held a grudge.
    The SDK marks the stored record the same way, which is what _restore reads.
    """

    def on_status(status: str) -> None:
        entry["status"] = status

    def done(future: Future) -> None:
        if future.cancelled() or future.exception():
            entry["status"] = "failed"
            return
        if improves:  # set before the status, so a page never sees "stored" without it
            entry["improved"] = improves
        entry["status"] = "stored"
        if game == _game:
            _ask_in_background(who_knows(future.result()))

    game = _game
    start(on_status).add_done_callback(done)


def _ask(
    name: str, action: str | None = None, early: tuple[int, Future] | None = None
) -> grudge.Decision:
    """One runtime recall and decision for a character, kept as their latest.

    early is this character's recall when the caller has already started it,
    with the game it was started in: a reset since then means it is not kept.
    """
    global _latest
    game, recalled = early if early else (_game, None)
    memories = recalled.result() if recalled is not None else None
    args = (name, action) if action else (name,)
    decision = grudge.react(*args, recalled=memories)
    with _lock:
        if game == _game:
            _decisions[name] = decision
            _latest = name
    return decision


def _ask_in_background(names: list[str]) -> None:
    def ask(name: str) -> None:
        game = _game
        try:
            decision = grudge.react(name)
        except Exception:  # noqa: BLE001  a failed refresh keeps the previous standing
            return
        with _lock:
            if game == _game:
                _decisions[name] = decision

    known = {person["name"].lower(): person["name"] for person in town.cast()}
    for name in dict.fromkeys(known[n.lower()] for n in names if n.lower() in known):
        threading.Thread(target=ask, args=(name,), daemon=True).start()


class Intent(BaseModel):
    """Which memory operation the player's words call for."""

    kind: Literal["insult", "buy", "apologize", "favor", "amnesia", "other"]
    drinker: str = Field(
        default="",
        description="For amnesia only: the name of the character who drinks the potion. "
        "Empty if the player drinks it, or if nobody is named.",
    )


# Routes the player's words to a memory operation. It knows nothing about the
# town, and it never says how anyone reacts.
_SORT = """A player in a town game says or does something to a character. Sort it into one kind:
- insult: the player insults, mocks, cheats, threatens or otherwise wrongs the character.
- apologize: the player says sorry or takes back something they did.
- favor: the player helps the character, gives them something, or does them a good turn.
- amnesia: an amnesia potion is bought, given or drunk. Also set drinker.
- buy: the player asks to buy something, asks about prices, or makes ordinary small talk that nobody would hold on to.
- other: anything else a witness would remember."""


# "insult", or "insult: your bread is stale". Anything looser is read by the LLM,
# so a sentence that merely starts with one of these words is not misrouted.
_KEYWORD = re.compile(
    r"(?P<kind>insult|buy|apologize|favor|amnesia)\s*[.!]?\s*(?::\s*(?P<words>.*))?$",
    re.IGNORECASE | re.DOTALL,
)


def _intent(name: str, action: str) -> tuple[str, str, str]:
    """What the player is doing: (kind, their words, who drinks the potion)."""
    if keyword := _KEYWORD.match(action.strip()):  # the API's own keywords need no reading
        return keyword["kind"].lower(), (keyword["words"] or "").strip(), name
    intent = memory.run(
        LLMGateway.acreate_structured_output(
            text_input=f"CHARACTER: {name}\nPLAYER: {action.strip()}",
            system_prompt=_SORT,
            response_model=Intent,
        )
    )
    return intent.kind, action.strip(), intent.drinker


def _perform(name: str, action: str) -> tuple[grudge.Decision, str | None]:
    """Map one player action onto the SDK. Returns the decision and the event id, if any.

    The event texts below describe the player's side only. How anyone takes
    it is decided later, at recall time.
    """
    # What the character remembers does not depend on what the player's words
    # turn out to be, so the recall runs while they are being sorted.
    early = (_game, _recalls.submit(grudge.recall_for, name))
    kind, words, drinker = _intent(name, action)
    everyone = lambda told: [name, *told]  # noqa: E731  the witness and whoever they told

    if kind == "buy":
        return _ask(name, f'The player says: "{words}"' if words else None, early), None

    if kind == "amnesia":
        cast = {person["name"].lower(): person["name"] for person in town.cast()}
        drinker = cast.get(drinker.strip().lower())
        if not drinker:  # the player drank it, or nobody did: no character forgets anything
            return _ask(name, f'The player says: "{words}"', early), None
        entry = _track(f"{drinker} drank the amnesia potion.")
        forgotten = threading.Event()

        def start(on_status):
            def heard(status: str) -> None:
                on_status(status)
                # The drinker's records are gone, and with them the mark that improve
                # ran on their memory (memory.forget drops it from the stored records).
                with _lock:
                    for event in _events:
                        if event.get("improved") == drinker:
                            del event["improved"]
                forgotten.set()  # the others are relearning

            future = grudge.drink_amnesia(drinker, heard)
            future.add_done_callback(lambda _: forgotten.set())
            return future

        _follow(entry, start)
        forgotten.wait()
        if drinker == name:
            return _ask(name), entry["id"]  # recalled again: the first recall predates the potion
        _ask_in_background([drinker])
        return _ask(name, f'The player says: "{words}"', early), entry["id"]

    if kind == "apologize":
        words = words or "I am sorry for what I did. It was wrong of me."
        entry = _track(f"The player apologized to {name}: {words}", name, words)
        _follow(entry, lambda status: grudge.apologize(name, words, status), everyone, improves=name)
        return _ask(name, f'The player apologizes to you, saying: "{words}"', early), entry["id"]

    if kind == "favor":
        words = words or f"I helped {name} with a day's work and asked for nothing in return."
        entry = _track(f"The player did {name} a favor: {words}", name, words)
        _follow(entry, lambda status: grudge.favor(name, words, status), everyone, improves=name)
        return _ask(name, f'The player does you a favor: "{words}"', early), entry["id"]

    if kind == "insult":
        said = f', saying: "{words}"' if words else ""
        text = (
            f"The player insulted {name} to their face{said}. "
            f"{name} felt humiliated and angry at the player."
        )
    else:
        text = f'The player said or did this to {name}: "{words}"'
    entry = _track(text, name)
    _follow(entry, lambda status: grudge.remember(name, text, status), everyone)
    return _ask(name, text, early), entry["id"]


def _restore() -> None:
    """After a start: load the town if this store is empty, then read back what it holds."""
    if not memory.is_loaded():
        entry = _track("Loading the town's lore and past events into Cognee.")
        entry["status"] = "cognifying"
        try:
            memory.load_town()
        except Exception:  # noqa: BLE001
            entry["status"] = "failed"
            return
        entry["status"] = "stored"
    stored = [
        {
            "id": record["id"],
            "text": record["text"],
            "status": "stored",
            # Who cognee.improve() ran for, read off the record Cognee holds.
            **({"improved": record["improved"]} if record["improved"] else {}),
        }
        for record in memory.live_records()
    ]
    with _lock:
        _events[:0] = stored
    if WARM:
        _ask_in_background([person["name"] for person in town.cast()])


@asynccontextmanager
async def lifespan(app: FastAPI):
    threading.Thread(target=_restore, daemon=True).start()
    yield
    memory.flush()


app = FastAPI(title="Grudge", lifespan=lifespan)
app.include_router(dev_api.router)  # the Dev Console's /api/dev routes; only a publish changes the game


@app.post("/api/act")
def act(body: Act) -> dict:
    name = _character(body.character)
    try:
        decision, event_id = _perform(name, body.action)
    except HTTPException:
        raise
    except Exception as error:  # noqa: BLE001  Cognee or the LLM failed: say so, without a stack trace
        raise HTTPException(
            status_code=502, detail=f"{name}'s memory could not be reached ({type(error).__name__})."
        ) from error
    return {"decision": decision.model_dump(), "event_id": event_id}


class Buy(BaseModel):
    character: str = Field(min_length=1, max_length=60)
    item: str = Field(min_length=1, max_length=80)


@app.post("/api/buy")
def buy(body: Buy) -> dict:
    """Buy one thing off a keeper's shelf, at the price their memory of the player sets right now.

    The item and its base price come from the lore's price list. Whether the keeper
    sells, and at what multiple of that price, is a runtime recall (grudge.react),
    the same as any other reaction. The coins and the satchel are kept by grudge.purse.
    """
    name = _character(body.character)
    wanted = body.item.strip().lower()
    wares = next(person["wares"] for person in town.cast() if person["name"] == name)
    ware = next((w for w in wares if w["item"].lower() == wanted), None)
    if ware is None:
        raise HTTPException(status_code=404, detail=f"{name} does not sell that.")
    item, base = ware["item"], ware["base_price"]
    try:
        decision = _ask(
            name,
            f"The player asks to buy one {item} from you. Your normal price for it is "
            f"{base:g} coins. Say whether you will sell it to them.",
        )
    except Exception as error:  # noqa: BLE001  Cognee or the LLM failed: say so, without a stack trace
        raise HTTPException(
            status_code=502, detail=f"{name}'s memory could not be reached ({type(error).__name__})."
        ) from error
    # Whole coins, rounded half up, from the multiplier the recall decided.
    price = int(base * decision.price_multiplier + 0.5)
    if decision.refuse:
        sold, reason, player = False, "refused", purse.state()
    else:
        sold, player = purse.spend(item, price)
        reason = "sold" if sold else "short"
    return {
        "decision": decision.model_dump(),
        "sale": {"item": item, "base_price": base, "price": price, "sold": sold, "reason": reason},
        "player": player,
    }


@app.get("/api/state")
def state() -> dict:
    with _lock:
        decisions, events = dict(_decisions), [dict(entry) for entry in _events]
    cast = town.cast()
    characters = []
    for person in cast:
        decision = decisions.get(person["name"])
        characters.append(
            {
                **person,
                # 1.0 is the base price itself: no decision has changed it yet.
                "price_multiplier": decision.price_multiplier if decision else 1.0,
                "mood": _mood(decision),
                # What they last decided to say, and whether they refused: None before anyone asks.
                "line": decision.line if decision else None,
                "refuse": decision.refuse if decision else None,
            }
        )
    return {
        "characters": characters,
        "events": events,
        "player": purse.state(),
        "wanted": _wanted(cast, decisions),
    }


_PLUMBING = {"is_a", "belongs_to_set", "contains", "is_part_of", "made_from"}


@app.get("/api/graph")
def graph() -> dict:
    """The town's memory as Cognee holds it: entities, and the ties between them."""
    nodes, edges = memory.graph()
    properties = dict(nodes)
    in_town, kind = set(), {}
    for source, target, label, _ in edges:
        set_name = properties.get(target, {}).get("name", "")
        if label == "belongs_to_set" and (
            set_name == memory.LORE_SET or set_name.startswith("knows_")
        ):
            in_town.add(source)
        elif label == "is_a":
            kind[source] = properties.get(target, {}).get("name", "")
    shown = {
        node_id for node_id in in_town if properties.get(node_id, {}).get("type") == "Entity"
    }
    return {
        "nodes": [
            {
                "id": str(node_id),
                "label": properties[node_id].get("name", ""),
                "type": kind.get(node_id, ""),
            }
            for node_id in sorted(shown, key=str)
        ],
        "edges": [
            {"source": str(source), "target": str(target), "label": label}
            for source, target, label, _ in edges
            if source in shown and target in shown and label not in _PLUMBING
        ],
        "highlight": _highlight({properties[i].get("name", "").lower(): str(i) for i in shown}),
    }


def _event_ids(records: list[dict]) -> dict[str, str]:
    """Cognee record id -> the id /api/state lists that event under.

    An event read back after a restart is listed under its record id. One made
    since then is listed under the id /api/act returned, so it is paired with
    its record here: same witness, same closing text, oldest first.
    """
    with _lock:
        entries = [dict(entry) for entry in _events]
        recorded = dict(_recorded)
    listed = {entry["id"] for entry in entries}
    ids = {record["id"]: record["id"] for record in records if record["id"] in listed}
    unpaired = [record for record in records if record["id"] not in listed]
    for entry in entries:
        if entry["status"] != "stored" or entry["id"] not in recorded:
            continue
        witness, ending = recorded[entry["id"]]
        for record in unpaired:
            if record["witness"] == witness and record["text"].endswith(ending):
                ids[record["id"]] = entry["id"]
                unpaired.remove(record)
                break
    return ids


def _highlight(node_ids: dict[str, str]) -> list[str]:
    """Ids along the gossip path behind the latest decision, in order.

    The path is read from Cognee's stored records. First the events: the ones
    the deciding character witnessed, and the ones they were told by someone
    the decision cites (these are /api/state event ids, not graph nodes). Then
    the graph ids of whoever told them, then of the deciding character. Empty
    when the decision used no memory.
    """
    with _lock:
        name, decision = _latest, _decisions.get(_latest or "")
    if not name or not decision or not decision.memories_used:
        return []
    cited = " ".join(decision.memories_used).lower()
    records = memory.live_records()
    event_ids = _event_ids(records)
    events, tellers = [], []
    for record in records:
        teller = record["witness"]
        told = name in record["told"] and re.search(rf"\b{re.escape(teller.lower())}\b", cited)
        if told:
            tellers.append(teller)
        if (told or teller == name) and record["id"] in event_ids:
            events.append(event_ids[record["id"]])
    people = [node_ids.get(person.lower()) for person in dict.fromkeys([*tellers, name])]
    return [*events, *(node_id for node_id in people if node_id)]


@app.post("/api/reset")
def reset() -> dict:
    """Start the game over: the whole town forgets the player. Lore and past events stay."""
    global _latest, _game
    with _lock:
        _game += 1  # from here on, answers asked before the reset are dropped
    try:
        forgotten = memory.forget().result()
    except Exception as error:  # noqa: BLE001
        raise HTTPException(
            status_code=502, detail=f"The town could not forget ({type(error).__name__})."
        ) from error
    with _lock:
        _game += 1
        _events.clear()
        _recorded.clear()
        _decisions.clear()
        _latest = None
    purse.reset()  # a newcomer again: fresh coins, empty satchel
    return {"ok": True, "forgotten": forgotten}


# What a visitor asks the Town Historian when they bring no question of their own.
ALDOUS_QUESTION = "How was this town built? Why does each villager only know what they saw?"


class Ask(BaseModel):
    question: str | None = Field(default=None, max_length=500)


@app.post("/api/aldous")
async def aldous(body: Ask | None = None) -> dict:
    """Ask Aldous about the town: what has happened in it, or how it was built.
    He answers from the town graph and the chronicle in Cognee, nowhere else."""
    question = (body.question if body and body.question else "").strip() or ALDOUS_QUESTION
    try:
        # ask_aldous waits on the recall and the LLM, so it runs off the event loop.
        reply = await run_in_threadpool(grudge.ask_aldous, question)
    except Exception as error:  # noqa: BLE001  say what failed, without a stack trace
        # A plain LookupError is ask_aldous saying this store holds neither the town nor
        # the chronicle yet. A KeyError or IndexError is a fault like any other.
        if type(error) is LookupError:
            raise HTTPException(status_code=503, detail=str(error)) from error
        raise HTTPException(
            status_code=502,
            detail=f"Aldous's chronicle could not be reached ({type(error).__name__}).",
        ) from error
    return reply.model_dump()


class _RevalidatedFiles(StaticFiles):
    """Serves the UI with Cache-Control: no-cache. Without it the browser guesses a cache
    lifetime, keeps a stale api.js beside a fresh dev.js, and the page breaks with
    "Grudge.request is not a function". The ETag keeps each revalidation a cheap 304."""

    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


if WEB.is_dir():  # the UI, when its branch is merged in. Mounted at /, so it stays last.
    app.mount("/", _RevalidatedFiles(directory=WEB, html=True), name="web")
