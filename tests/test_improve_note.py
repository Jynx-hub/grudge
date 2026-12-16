"""The "Cognee improve ran on <name>'s memory of you" note outlives a restart, offline.

Each step below is a new Python process on one scratch store, so whatever a
step lists of the step before has to come back out of Cognee. Nothing is
billed: every process blocks outbound connections before Cognee is imported,
and the calls that need a model (recall, gossip, cognify, improve, the
decision) are stand-ins. What is real is the part under test: the record
Cognee stores for an apology, the mark put on it once improve has run, the
amnesia potion and the reset forgetting it, and the server reading it all back
at startup.

Run:  ../.venv/bin/python tests/test_improve_note.py
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent

INSULT = "Your bread is stale."
APOLOGY = "I am sorry I insulted your bread."
FAVOR = "I swept the guardhouse steps."
TOLD = ["Bram", "Oswin"]  # the stand-in for the gossip recall: who every witness tells

# One server process. argv: the step, then who a witness tells (JSON).
STEP = """
import json, os, socket, sys, time


def _blocked(*args, **kwargs):
    raise AssertionError("offline test: no network call may be made")


socket.socket.connect = socket.socket.connect_ex = _blocked
socket.create_connection = socket.getaddrinfo = _blocked

import cognee
from fastapi.testclient import TestClient

import grudge
import server
from grudge import memory

step, told = sys.argv[1], json.loads(sys.argv[2])
improve = {"ran": 0, "marked_before_it_ran": False, "fails": False}


async def _nothing(*args, **kwargs):
    return None


async def _no_memories(*args, **kwargs):
    return []


async def _gossip(witness):
    return [name for name in told if name != witness]


async def _improve(*args, **kwargs):
    if improve["fails"]:
        raise RuntimeError("cognee.improve() failed, as this test asked")
    improve["ran"] += 1
    improve["marked_before_it_ran"] = any(r.get("improved") for r in await memory._live_records())


# Everything that would call a model. The store, the records and the forgets are Cognee's own.
memory._recall = _no_memories
memory._gossip_targets = _gossip
memory._cognify = _nothing
memory._seal = _nothing
cognee.improve = _improve
memory.is_loaded = lambda: True  # the town's sources stay out: loading them is a metered cognify
grudge.recall_for = lambda name: ""
grudge.react = lambda *args, **kwargs: grudge.Decision(
    price_multiplier=1.0, refuse=False, line="(a stand-in: no model is asked here)", memories_used=[]
)

client = TestClient(server.app)  # no `with`: the lifespan never runs, _restore is called below


def events():
    return client.get("/api/state").json()["events"]


def act(character, action):
    # Returns the event once it is stored, or has failed.
    reply = client.post("/api/act", json={"character": character, "action": action})
    assert reply.status_code == 200, reply.text
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        event = next(e for e in events() if e["id"] == reply.json()["event_id"])
        if event["status"] in ("stored", "failed"):
            return event
        time.sleep(0.1)
    raise AssertionError(f"timed out waiting for {action!r}")


server._restore()
result = {"pid": os.getpid(), "restored": events()}
if step == "play":
    result["insult"] = act("Mara", "insult: " + sys.argv[3])
    result["apology"] = act("Mara", "apologize: " + sys.argv[4])
    improve["fails"] = True
    result["favor"] = act("Hilda", "favor: " + sys.argv[5])
elif step.startswith("amnesia:"):
    result["potion"] = act(step.removeprefix("amnesia:"), "amnesia")
elif step == "reset":
    assert client.post("/api/reset").json()["ok"]
result["events"] = events()
result["improve"] = improve
memory.flush()
print("RESULT " + json.dumps(result))
"""


def _run(scratch: Path, step: str, *args: str) -> dict:
    """Run one step in a new process on the scratch store; return its RESULT line."""
    env = {
        **os.environ,
        "PYTHONPATH": str(REPO),
        "GRUDGE_STORE": str(scratch / "store"),
        "GRUDGE_PURSE": str(scratch / "purse.json"),
        "GRUDGE_TUNING": str(scratch / "tuning.json"),
        "GRUDGE_WARM": "0",
        # Cognee's first add in a process tests the embedding endpoint, which is a metered call.
        "COGNEE_SKIP_CONNECTION_TEST": "true",
        "TELEMETRY_DISABLED": "1",
    }
    done = subprocess.run(
        [sys.executable, "-c", STEP, step, json.dumps(TOLD), *args],
        cwd=REPO, env=env, capture_output=True, text=True,
    )
    results = [line for line in done.stdout.splitlines() if line.startswith("RESULT ")]
    assert done.returncode == 0 and results, f"step {step!r} failed:\n{done.stderr[-3000:]}"
    return json.loads(results[-1].removeprefix("RESULT "))


def _note(events: list[dict], words: str) -> str | None:
    """Who the improve note names on the one event whose text holds these words."""
    (event,) = [event for event in events if words in event["text"]]
    assert event["status"] == "stored", event
    return event.get("improved")


def test_improve_note_survives_a_restart() -> None:
    scratch = Path(tempfile.mkdtemp(prefix="grudge-improve-note-test-"))
    try:
        played = _run(scratch, "play", INSULT, APOLOGY, FAVOR)
        assert played["restored"] == [], "a new store holds nothing of the player"
        assert played["apology"]["status"] == "stored" and played["apology"]["improved"] == "Mara"
        assert "improved" not in played["insult"], "only amends are marked as improved"
        assert played["favor"]["status"] == "failed" and "improved" not in played["favor"]
        assert played["improve"]["ran"] == 1
        assert not played["improve"]["marked_before_it_ran"], "the mark is written after improve returns"
        print(f"pid {played['pid']}: Mara's apology is marked improved; Hilda's failed favor is not")

        # A new process: the note has to come back out of Cognee with the event.
        second = _run(scratch, "amnesia:Bram")
        assert second["pid"] != played["pid"]
        assert len(second["restored"]) == 3, second["restored"]
        assert _note(second["restored"], APOLOGY) == "Mara", second["restored"]
        assert _note(second["restored"], INSULT) is None, "an insult never gets the note"
        assert _note(second["restored"], FAVOR) is None, "improve failed for the favor: no note"
        print(f"pid {second['pid']}: after a restart the apology still says improve ran for Mara")

        # Bram drank the potion in that process. Mara still holds the memory improve ran on.
        assert second["potion"]["status"] == "stored"
        assert _note(second["events"], APOLOGY) == "Mara"
        third = _run(scratch, "amnesia:Mara")
        assert _note(third["restored"], APOLOGY) == "Mara", third["restored"]
        print(f"pid {third['pid']}: Bram's amnesia and another restart leave the note in place")

        # Now Mara drank it. Oswin still knows of the apology, so it stays listed, without the note.
        assert third["potion"]["status"] == "stored"
        assert _note(third["events"], APOLOGY) is None, "the note goes with Mara's memory, at once"
        fourth = _run(scratch, "reset")
        assert _note(fourth["restored"], APOLOGY) is None, fourth["restored"]
        print(f"pid {fourth['pid']}: Mara's own amnesia takes the note away, before and after a restart")

        # A reset forgets everything the player did, the marked record included.
        assert fourth["events"] == []
        fifth = _run(scratch, "look")
        assert fifth["restored"] == [], fifth["restored"]
        print(f"pid {fifth['pid']}: after a reset and a restart nothing of the player is listed")
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


if __name__ == "__main__":
    test_improve_note_survives_a_restart()
    print("PASS: the improve note is read back from Cognee after a restart.")
