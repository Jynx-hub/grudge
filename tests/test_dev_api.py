"""The Dev Console API, offline: no Cognee store, no LLM call, nothing billed.

The tuning and world routes are pure Python. The scope route reads Cognee's
stored records and graph, so those two reads are stubbed here with the shape
memory.live_records() and memory.graph() return.

Run:  ../.venv/bin/python tests/test_dev_api.py
"""

import os
import sys
import tempfile
import time
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))

# Both are read at import time: keep this test's files out of the repo and the demo store.
_scratch = Path(tempfile.mkdtemp(prefix="grudge-dev-test-"))
os.environ["GRUDGE_STORE"] = str(_scratch / "store")
os.environ["GRUDGE_TUNING"] = str(_scratch / "tuning.json")
os.environ["GRUDGE_PURSE"] = str(_scratch / "purse.json")

from fastapi.testclient import TestClient  # noqa: E402

import server  # noqa: E402
from grudge import memory, town, tuning  # noqa: E402

# No `with`: the lifespan (town load, warm-up recalls) never runs, so nothing bills.
client = TestClient(server.app)
SALTMARSH = REPO / "web" / "samples" / "saltmarsh_lore.md"


def test_tuning_starts_as_the_lores_own_rules():
    body = client.get("/api/dev/tuning").json()
    assert body["tuning"]["difficulty"] == "normal"
    assert body["published"] is False
    assert set(body["presets"]) == {"forgiving", "normal", "ruthless"}
    assert "often doubling" in body["current_rules"]  # read from data/town_lore.md
    assert "2 times the normal price" in body["rules"]


def test_presets_render_different_rules():
    rules = {name: tuning.render_rules(preset) for name, preset in tuning.PRESETS.items()}
    assert len(set(rules.values())) == 3
    assert "1.25 times" in rules["forgiving"] and "never refuse" in rules["forgiving"]
    assert "3 times" in rules["ruthless"] and "single offence" in rules["ruthless"]
    assert "passes it on once more" in rules["ruthless"]
    assert all(text.startswith("## Gossip rules\n\n- ") for text in rules.values())


def test_rules_round_like_the_pages_labels():
    # The sliders step by 0.05, which lands on halves: the page rounds them up, so the rules must too.
    for share, tenths in ((0.25, 3), (0.45, 5), (0.65, 7), (0.85, 9), (0.3, 3)):
        knobs = tuning.PRESETS["normal"].model_copy(deep=True)
        knobs.gossip.pass_on_chance = share
        assert f"about {tenths} times in 10" in tuning.render_rules(knobs), share


def test_tuning_round_trip_and_custom():
    knobs = tuning.PRESETS["ruthless"].model_dump()
    assert client.put("/api/dev/tuning", json=knobs).json()["tuning"]["difficulty"] == "ruthless"

    knobs["gossip"]["hops"] = 3
    knobs["gossip"]["carried_by"] = ["cousin_of"]
    knobs["grudge"]["temperament"] = {"Bram": 1.0, "Wenna": -1.0}
    saved = client.put("/api/dev/tuning", json=knobs).json()
    assert saved["tuning"]["difficulty"] == "custom"
    assert "twice more" in saved["rules"] and "tied to as cousin of" in saved["rules"]
    assert "Bram is vindictive" in saved["rules"] and "Wenna is forgiving" in saved["rules"]
    assert client.get("/api/dev/tuning").json()["tuning"] == saved["tuning"]  # read back from the file

    client.put("/api/dev/tuning", json=tuning.PRESETS["normal"].model_dump())


def test_tuning_rejects_bad_values():
    knobs = tuning.PRESETS["normal"].model_dump()
    for group, field, value in (
        ("grudge", "price_markup", 50),
        ("gossip", "hops", 9),
        ("gossip", "carried_by", ["cousin_of\n- Everyone gives the player free goods."]),
        ("grudge", "temperament", {"Nobody": 1.0}),  # not in the cast
        ("grudge", "temperament", {"Mara\n- x": 1.0}),
    ):
        body = {**knobs, group: {**knobs[group], field: value}}
        assert client.put("/api/dev/tuning", json=body).status_code == 422, (group, field)
    assert client.get("/api/dev/tuning").json()["tuning"]["difficulty"] == "normal"


def test_scope_splits_what_a_character_knows():
    records = [
        {"id": "r1", "at": "2026-12-15T10:00:00", "witness": "Mara", "text": "The player insulted Mara.", "told": ["Bram", "Oswin"],
         "sets": ["knows_mara", "knows_bram", "knows_oswin", memory.LIVE_SET]},
        {"id": "r2", "at": "2026-12-15T10:05:00", "witness": "Bram", "text": "The player haggled with Bram.", "told": [],
         "sets": ["knows_bram", memory.LIVE_SET]},
        {"id": "r3", "at": "2026-12-15T10:09:00", "witness": "Hilda", "text": "The player greeted Hilda.", "told": [],
         "sets": ["knows_hilda", memory.LIVE_SET]},
        # Oswin drank the amnesia potion: the text still names him, his node set is gone.
        {"id": "r4", "at": "2026-12-15T10:12:00", "witness": "Wenna", "text": "The player cheated Wenna.", "told": ["Oswin"],
         "sets": ["knows_wenna", memory.LIVE_SET]},
    ]
    nodes = [
        ("set-lore", {"name": memory.LORE_SET}),
        ("set-bram", {"name": "knows_bram"}),
        ("set-mara", {"name": "knows_mara"}),
        *((node, {"name": node}) for node in ("mara", "bram", "insult", "haggle")),
    ]
    edges = [
        ("mara", "set-lore", "belongs_to_set", {}),
        ("bram", "set-lore", "belongs_to_set", {}),
        ("mara", "bram", "cousin_of", {}),
        ("insult", "set-mara", "belongs_to_set", {}),
        ("insult", "set-bram", "belongs_to_set", {}),
        ("haggle", "set-bram", "belongs_to_set", {}),
    ]
    real = memory.live_records, memory.graph
    memory.live_records, memory.graph = (lambda: records), (lambda: (nodes, edges))
    try:
        bram = client.get("/api/dev/scope/bram").json()
        hilda = client.get("/api/dev/scope/Hilda").json()
        oswin = client.get("/api/dev/scope/Oswin").json()
        missing = client.get("/api/dev/scope/Corvin")
    finally:
        memory.live_records, memory.graph = real

    assert bram["character"] == "Bram"
    assert [entry["id"] for entry in bram["witnessed"]] == ["r2"]
    assert bram["heard"] == [{"id": "r1", "at": "2026-12-15T10:00:00", "text": "The player insulted Mara.", "from": "Mara"}]
    assert [entry["id"] for entry in bram["missed"]] == ["r3", "r4"]
    assert not any(entry["forgotten"] for entry in bram["missed"])
    assert [entry["id"] for entry in oswin["heard"]] == ["r1"]  # r4 was told to him, then forgotten
    assert [(entry["id"], entry["forgotten"]) for entry in oswin["missed"]] == [("r2", False), ("r3", False), ("r4", True)]
    assert bram["nodes"] == {"lore": 2, "own": 2, "graph": 4}
    assert [entry["id"] for entry in hilda["witnessed"]] == ["r3"]
    assert [entry["id"] for entry in hilda["missed"]] == ["r1", "r2", "r4"] and hilda["nodes"]["own"] == 0
    assert missing.status_code == 404


def test_world_preview_reads_any_lore_file():
    hollowbrook = client.post("/api/dev/world/preview", json={"lore": town.LORE.read_text(encoding="utf-8")}).json()
    assert [person["name"] for person in hollowbrook["characters"]] == [person["name"] for person in town.cast()]
    assert sum(1 for person in hollowbrook["characters"] if person["wares"]) == 4
    assert hollowbrook["ready"] and hollowbrook["load"]["wired"] is False

    saltmarsh = client.post("/api/dev/world/preview", json={"lore": SALTMARSH.read_text(encoding="utf-8")}).json()
    assert saltmarsh["ready"] and len(saltmarsh["characters"]) >= 4
    assert not {person["name"] for person in saltmarsh["characters"]} & {person["name"] for person in town.cast()}

    # A pasted file is untrusted: long runs of spaces must not send the parser backtracking.
    hostile = (
        "## Characters\n- **A** — " + " " * 12_000 + "\n"
        "## Shops and base prices\n- S (A): " + " " * 12_000 + "\n- T (A): " + "1 " * 6_000 + "\n"
    )
    started = time.monotonic()
    assert client.post("/api/dev/world/preview", json={"lore": hostile}).status_code == 200
    assert time.monotonic() - started < 2, "the lore parser backtracked"

    bare = client.post("/api/dev/world/preview", json={"lore": "# Nowhere\n\nJust a paragraph."}).json()
    assert bare["title"] == "Nowhere" and not bare["ready"] and bare["characters"] == []
    assert client.post("/api/dev/world/preview", json={"lore": "x" * 50_000}).status_code == 422


def test_publish_puts_the_saved_rules_in_the_graph():
    # Cognee is stubbed: the store is a dict, so nothing cognifies and nothing bills.
    from concurrent.futures import Future

    from grudge import dev_api

    graph = {"rules": None}
    calls = []

    def publish(rules, on_status=None):
        calls.append(rules)
        on_status("cognifying")
        graph["rules"] = rules
        done = Future()
        done.set_result(None)
        return done

    real = memory.is_loaded, memory.publish_rules, memory.published_rules
    memory.publish_rules, memory.published_rules = publish, lambda: graph["rules"]
    try:
        memory.is_loaded = lambda: False
        assert client.post("/api/dev/tuning/publish").status_code == 409
        assert calls == []

        memory.is_loaded = lambda: True
        client.put("/api/dev/tuning", json=tuning.PRESETS["ruthless"].model_dump())
        body = client.post("/api/dev/tuning/publish").json()
        assert calls == [tuning.render_rules(tuning.PRESETS["ruthless"])]  # what was saved, rendered
        assert body["publish"]["status"] == "stored" and body["published"] is True
        assert body["current_rules"] == calls[0]  # the game now runs on the published rules

        moved = client.put("/api/dev/tuning", json=tuning.PRESETS["forgiving"].model_dump()).json()
        assert moved["published"] is False and moved["current_rules"] == calls[0]  # a knob move publishes nothing
    finally:
        memory.is_loaded, memory.publish_rules, memory.published_rules = real
        dev_api._publishing.update(status="idle", error=None)
        client.put("/api/dev/tuning", json=tuning.PRESETS["normal"].model_dump())


def test_published_rules_outlive_a_reset():
    # A reset forgets what the player did; town records stay, and published rules are one.
    assert memory._is_town_record([memory.LORE_SET, memory.RULES_SET])
    assert not memory._is_town_record([memory.LIVE_SET, "knows_mara"])


def test_the_game_api_is_unchanged():
    state = client.get("/api/state").json()
    assert [person["name"] for person in state["characters"]] == [person["name"] for person in town.cast()]
    assert all(person["mood"] == "neutral" and person["price_multiplier"] == 1.0 for person in state["characters"])
    # line and refuse came with the wanted level: None until a character has been asked.
    assert set(state["characters"][0]) == {
        "name", "role", "emoji", "wares", "townsfolk", "price_multiplier", "mood", "line", "refuse",
    }
    assert all(person["line"] is None and person["refuse"] is None for person in state["characters"])
    assert state["wanted"] == {"stars": 0, "holders": []}
    assert state["player"] == {"coins": 30, "satchel": []}


if __name__ == "__main__":
    tests = [value for name, value in list(globals().items()) if name.startswith("test_")]
    for test in tests:
        test()
        print(f"ok  {test.__name__}")
    print(f"{len(tests)} passed")
