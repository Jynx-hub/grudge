"""The web API end to end, against a real server process on the test store.

Drives the demo through HTTP only: reset, ask Aldous how the town was built,
insult Mara in free text, watch the event go pending -> cognifying -> stored,
see the grudge reach Bram without anyone asking him, read the gossip path off
/api/graph, apologize to Mara, give Bram the amnesia potion, then restart the
server and find the town's memory still listed, with the note that improve ran.

Run:  ../.venv/bin/python tests/test_server.py [--reuse]
"""

import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import REPO, STORE, insulted_town, mentions_of_player, reuse_flag, run

INSULT = "Your bread is stale garbage and you are a fraud of a baker."
APOLOGY = "I am sorry I insulted your bread. It was unkind and untrue, and I regret it."
CHECKPOINT_ID = "01M9XRD20RT84STP6ZDRRKS62H"  # the entry in data/checkpoint_*.md

# A reused store may have been built before the chronicle existed. Seeing
# whether it is there costs nothing; loading it is one metered cognify.
CHRONICLE = """
import os
import cognee
import grudge
from grudge import memory

async def held() -> bool:
    try:
        datasets = await cognee.datasets.list_datasets()
    except Exception:  # a store nothing was ever loaded into
        return False
    return any(dataset.name == memory.CHRONICLE for dataset in datasets)

loaded = 0 if memory.run(held()) else memory.load_chronicle()
grudge.flush()
print("RESULT " + __import__("json").dumps({"pid": os.getpid(), "loaded": loaded}))
"""


class Server:
    """A uvicorn process serving server:app on a free local port."""

    def __init__(self) -> None:
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            self.port = probe.getsockname()[1]
        # GRUDGE_WARM=0: the test asks the characters itself, so no startup recalls.
        env = {**os.environ, "GRUDGE_STORE": str(STORE), "GRUDGE_WARM": "0"}
        self.process = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "server:app", "--port", str(self.port)],
            cwd=REPO, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True,
        )
        deadline = time.monotonic() + 90
        while True:
            try:
                self.call("GET", "/api/state")
                return
            except (urllib.error.URLError, ConnectionError):
                if self.process.poll() is not None or time.monotonic() > deadline:
                    raise AssertionError(f"server did not start:\n{self.stop()[-3000:]}") from None
                time.sleep(1)

    def call(self, method: str, path: str, body: dict | None = None) -> dict:
        request = urllib.request.Request(
            f"http://127.0.0.1:{self.port}{path}",
            method=method,
            data=json.dumps(body).encode() if body is not None else None,
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request, timeout=180) as response:
            return json.load(response)

    def stop(self) -> str:
        self.process.terminate()  # the server flushes background writes before it exits
        try:
            return self.process.communicate(timeout=180)[1]
        except subprocess.TimeoutExpired:
            self.process.kill()
            return self.process.communicate()[1]


def _until(what: str, check, timeout: float = 180):
    """Poll check() until it returns something truthy."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if found := check():
            return found
        time.sleep(2)
    raise AssertionError(f"timed out waiting for {what}")


def test_server(reuse: bool = False) -> None:
    insulted_town(reuse)
    loaded = run(CHRONICLE)["loaded"]  # before the server starts: the store is single-writer
    print(f"chronicle: {f'loaded {loaded} entry' if loaded else 'already in the test store'}")
    server = Server()
    try:
        assert server.call("POST", "/api/reset")["ok"]
        state = server.call("GET", "/api/state")
        assert state["events"] == [], "after a reset the town remembers nothing of the player"
        assert len(state["characters"]) >= 2
        for person in state["characters"]:
            assert person["name"] and person["role"] and person["emoji"], person
            assert set(person) == {"name", "role", "emoji", "wares", "price_multiplier", "mood"}, person
            assert all(set(ware) == {"item", "base_price"} for ware in person["wares"]), person
        names = [person["name"] for person in state["characters"]]
        print(f"cast from the lore file: {names}")

        try:
            server.call("POST", "/api/act", {"character": "Nobody", "action": "buy"})
            raise AssertionError("an unknown character must be refused")
        except urllib.error.HTTPError as error:
            assert error.code == 404

        told = server.call("POST", "/api/aldous", {})  # no question: the server asks its default
        assert set(told) == {"answer", "checkpoint_id", "sources"}, told
        print(f"Aldous: {told['answer']}")
        assert told["checkpoint_id"] == CHECKPOINT_ID, f"wrong checkpoint: {told['checkpoint_id']!r}"
        assert CHECKPOINT_ID in told["answer"], "Aldous must cite the checkpoint ID in his answer"
        assert told["sources"] and all(isinstance(source, str) for source in told["sources"]), told

        acted = server.call("POST", "/api/act", {"character": "Mara", "action": INSULT})
        assert set(acted["decision"]) == {"price_multiplier", "refuse", "line", "memories_used"}
        assert acted["event_id"], "an insult is remembered, so it has an event id"
        print(f"Mara, insulted: {acted['decision']['line']}")

        seen = []

        def stored():
            event = next(e for e in server.call("GET", "/api/state")["events"] if e["id"] == acted["event_id"])
            if event["status"] not in seen:
                seen.append(event["status"])
            return event["status"] == "stored"

        _until("the insult to be stored", stored)
        print(f"event status went {' -> '.join(seen)}")
        assert set(seen) <= {"pending", "cognifying", "stored"} and seen[-1] == "stored", seen

        def bram_heard():
            people = {p["name"]: p for p in server.call("GET", "/api/state")["characters"]}
            return people["Bram"] if people["Bram"]["price_multiplier"] > 1 else None

        bram = _until("the gossip to reach Bram", bram_heard)
        print(f"Bram, never asked, now shows x{bram['price_multiplier']} ({bram['mood']})")
        assert bram["mood"] in {"wary", "hostile", "banned"}

        asked = server.call("POST", "/api/act", {"character": "Bram", "action": "buy"})["decision"]
        assert asked["price_multiplier"] > 1 and "mara" in " ".join(asked["memories_used"]).lower()
        graph = server.call("GET", "/api/graph")
        labels = {node["id"]: node["label"].lower() for node in graph["nodes"]}
        assert graph["nodes"] and graph["edges"]
        assert all(set(node) == {"id", "label", "type"} for node in graph["nodes"])
        assert all(set(edge) == {"source", "target", "label"} for edge in graph["edges"])
        assert all(e["source"] in labels and e["target"] in labels for e in graph["edges"])
        # The highlight runs event -> teller -> whoever reacted: the event is an
        # /api/state event id, the people are graph node ids.
        assert graph["highlight"][0] == acted["event_id"], graph["highlight"]
        path = [labels[node_id] for node_id in graph["highlight"][1:]]
        print(f"graph: {len(graph['nodes'])} nodes, {len(graph['edges'])} edges, highlight {path}")
        assert path == ["mara", "bram"], f"the gossip path should run Mara -> Bram, got {path}"

        # Amends reach cognee.improve() through the API: the event names who improve ran for.
        sorry = server.call("POST", "/api/act", {"character": "Mara", "action": "apologize: " + APOLOGY})
        assert sorry["event_id"], "an apology is remembered, so it has an event id"

        def improved():
            events = {e["id"]: e for e in server.call("GET", "/api/state")["events"]}
            assert events[sorry["event_id"]]["status"] != "failed", "the amends did not reach Cognee"
            return events if events[sorry["event_id"]]["status"] == "stored" else None

        events = _until("cognee.improve() to finish for the apology", improved)
        assert events[sorry["event_id"]].get("improved") == "Mara", events[sorry["event_id"]]
        assert "improved" not in events[acted["event_id"]], "only amends are marked as improved"
        print("Mara's apology event is marked improved: cognee.improve() ran for it")

        potion = server.call("POST", "/api/act", {"character": "Bram", "action": "amnesia"})
        assert potion["event_id"]
        assert abs(potion["decision"]["price_multiplier"] - 1.0) < 0.05, potion["decision"]
        print(f"Bram, after the potion: {potion['decision']['line']}")
    finally:
        log = server.stop()
    assert "Traceback" not in log, f"the server logged an error:\n{log[-3000:]}"

    server = Server()  # a new process: what it lists has to come back out of Cognee
    try:
        events = server.call("GET", "/api/state")["events"]
        print(f"after a restart the town still lists: {[e['text'][:60] for e in events]}")
        assert any(INSULT in e["text"] and e["status"] == "stored" for e in events), events
        # The note that improve ran is on the record in Cognee, so it came back too.
        noted = {e.get("improved") for e in events if APOLOGY in e["text"]}
        assert noted == {"Mara"}, f"the apology lost its improve note in the restart: {events}"
        assert not any(e.get("improved") for e in events if APOLOGY not in e["text"]), events
        assert server.call("POST", "/api/reset")["ok"]
    finally:
        server.stop()
    for name in names:
        leaked = mentions_of_player(name)
        assert not leaked, f"after a reset {name}'s graph must not mention the player: {leaked[:5]}"


if __name__ == "__main__":
    test_server(reuse=reuse_flag())
    print("PASS: the API drives the whole loop, and its memory survives a server restart.")
