"""Dev Console API: what a game dev looks at, next to the game's own /api routes.

    GET  /api/dev/tuning             -> {tuning, presets, rules, current_rules, published}
    PUT  /api/dev/tuning   {Tuning}  -> the same, after saving
    POST /api/dev/tuning/publish     -> the same, once the saved rules are on their way into Cognee
    GET  /api/dev/scope/{character}  -> what that character knows, and what they do not (or forgot)
    POST /api/dev/world/preview {lore} -> the cast and sections found in a lore file

A knob move only saves the tuning to a file and renders it as lore text. The
game changes when the dev publishes: the rules go into the town's lore in
Cognee (a metered cognify, in the background), and every character recalls
them as customs from then on. Nothing else here calls an LLM or writes to
Cognee; scope reads Cognee's stored records and graph.
"""

from __future__ import annotations

import re
import threading
from concurrent.futures import Future

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from grudge import memory, town, tuning

router = APIRouter(prefix="/api/dev", tags=["dev console"])

PUBLISH_SECONDS = 20  # one short record plus a cognify, of the order of a remember (~15 s)
LOAD_SECONDS = 65  # measured for Hollowbrook's two sources; a first load of any world is of this order
# What a world's lore needs before it can be loaded, then what only the UI reads.
_REQUIRED = ("Characters", "Family tree and relationships", tuning.SECTION)
_DISPLAY = ("Shops and base prices", "Town map symbols")

# The publish in flight or last finished, for this server's lifetime. What is live
# is read back from Cognee, so a restart loses only this progress note.
_publishing = {"status": "idle", "error": None}  # idle -> pending -> cognifying -> stored (or failed)
_publish_lock = threading.Lock()


class World(BaseModel):
    lore: str = Field(min_length=1, max_length=40_000)


def _cast_name(name: str) -> str:
    """The cast member a request names, as the lore spells it."""
    wanted = name.strip().lower()
    for person in town.cast():
        if person["name"].lower() == wanted:
            return person["name"]
    raise HTTPException(status_code=404, detail="No such character in this world.")


def _live_rules() -> str | None:
    """The rules last published into the graph; None when none were, or the store can't be read."""
    try:
        return memory.published_rules()
    except Exception:  # noqa: BLE001  an unloaded or unreadable store has published nothing
        return None


def _view(current: tuning.Tuning) -> dict:
    rules = tuning.render_rules(current)
    live = _live_rules()
    if live is None:
        lore = town.sections(town.LORE.read_text(encoding="utf-8"))
        live = f"## {tuning.SECTION}\n\n{lore.get(tuning.SECTION, '')}\n"
    with _publish_lock:
        progress = dict(_publishing)
    return {
        "tuning": current.model_dump(),
        "presets": {name: preset.model_dump() for name, preset in tuning.PRESETS.items()},
        "rules": rules,
        "current_rules": live,  # what the game runs on: the published rules, else the lore file's own
        # True once these exact rules are in the graph, which is what the characters recall.
        "published": progress["status"] in ("idle", "stored") and live.strip() == rules.strip(),
        "publish": {**progress, "seconds": PUBLISH_SECONDS, "billed": True},
    }


@router.get("/tuning")
def get_tuning() -> dict:
    return _view(tuning.load())


@router.put("/tuning")
def put_tuning(body: tuning.Tuning) -> dict:
    cast = {person["name"] for person in town.cast()}
    strangers = sorted(set(body.grudge.temperament) - cast)
    if strangers:
        raise HTTPException(status_code=422, detail=f"Not in this world's cast: {', '.join(strangers)}.")
    try:
        return _view(tuning.save(body))
    except OSError as error:
        raise HTTPException(status_code=500, detail="The tuning could not be saved.") from error


@router.post("/tuning/publish")
def publish_tuning() -> dict:
    """Publish the saved tuning's rules into the town's lore in Cognee. Returns at once.

    Billed: the cognify makes LLM calls. The characters recall the new rules once
    the status reaches "stored"; until then they recall the ones before.
    """
    if not memory.is_loaded():
        raise HTTPException(status_code=409, detail="The town is not loaded into Cognee yet.")
    current = tuning.load()
    with _publish_lock:
        if _publishing["status"] in ("pending", "cognifying"):
            raise HTTPException(status_code=409, detail="A publish is already running.")
        _publishing.update(status="pending", error=None)

    def on_status(status: str) -> None:
        with _publish_lock:
            _publishing["status"] = status

    def done(future: Future) -> None:
        error = future.exception()
        with _publish_lock:
            if error is None:
                _publishing.update(status="stored", error=None)
            else:
                _publishing.update(status="failed", error=f"The rules could not be published ({type(error).__name__}).")

    memory.publish_rules(tuning.render_rules(current), on_status).add_done_callback(done)
    return _view(current)


@router.get("/scope/{character}")
def scope(character: str) -> dict:
    """One character's part of the shared graph: what they saw, what they were told, what passed them by."""
    name = _cast_name(character)
    try:
        records = memory.live_records()
        nodes, edges = memory.graph()
    except Exception as error:  # noqa: BLE001  the store could not be read: say so, without a stack trace
        raise HTTPException(
            status_code=502, detail=f"{name}'s memory could not be read ({type(error).__name__})."
        ) from error

    # Whether a character knows a record is its node set. The text only says how they
    # came to know it, and still names them after an amnesia potion took it away.
    mine = memory._knows(name)
    witnessed, heard, missed = [], [], []
    for record in records:
        entry = {"id": record["id"], "at": record["at"], "text": record["text"]}
        named = record["witness"] == name or name in record["told"]
        if mine not in record["sets"]:
            missed.append(
                {**entry, "witness": record["witness"], "told": record["told"], "forgotten": named}
            )
        elif record["witness"] == name:
            witnessed.append({**entry, "told": record["told"]})
        else:
            heard.append({**entry, "from": record["witness"]})

    set_names = {node_id: properties.get("name", "") for node_id, properties in nodes}
    members: dict[str, set] = {}
    for source, target, label, _ in edges:
        if label == "belongs_to_set":
            members.setdefault(set_names.get(target, ""), set()).add(source)
    lore, own = members.get(memory.LORE_SET, set()), members.get(mine, set())
    everyone = set().union(*(ids for title, ids in members.items() if title.startswith("knows_")), lore)
    return {
        "character": name,
        "witnessed": witnessed,
        "heard": heard,
        "missed": missed,
        "nodes": {"lore": len(lore), "own": len(own - lore), "graph": len(everyone)},
    }


@router.post("/world/preview")
def preview_world(body: World) -> dict:
    """Read a lore file the way the SDK would. Nothing is loaded into Cognee."""
    found = town.sections(body.lore)
    characters = town.cast_from_text(body.lore)
    title = re.search(r"^# +(.+)$", body.lore, re.MULTILINE)

    def entries(section: str) -> int:
        return sum(1 for line in found.get(section, "").splitlines() if line.startswith("- "))

    counted = {"Characters": len(characters)}
    checks = [
        {
            "section": section,
            "required": section in _REQUIRED,
            "entries": counted.get(section, entries(section)),
        }
        for section in (*_REQUIRED, *_DISPLAY)
    ]
    return {
        "title": title[1].strip() if title else "",
        "characters": characters,
        "checks": checks,
        "ready": all(check["entries"] > 0 for check in checks if check["required"]),
        "load": {"seconds": LOAD_SECONDS, "billed": True, "wired": False},
    }
