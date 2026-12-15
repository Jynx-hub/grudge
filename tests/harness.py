"""Shared plumbing for the Grudge tests.

Each test drives the SDK in a fresh subprocess against one store, so every
answer has to come back out of the Cognee graph on disk. The store is
single-writer: tests run one process at a time.

--reuse means the test store already holds the town and the insult to Mara
(tests/test_persistence.py leaves it that way), so the ~65 s load is skipped.

Every test here makes metered LLM calls. Under pytest they are skipped unless
GRUDGE_LIVE_TESTS=1, so a plain `pytest` never spends money; run as scripts
(or through tests/run_all.py) they always bill.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
STORE = REPO / ".cognee_test"
EVENT = "The player insulted Mara the baker's bread in front of Oswin; Mara felt humiliated."

LOAD_AND_INSULT = """
import os, sys
import grudge
from grudge import memory
memory.reset()
memory.load_town()
told = grudge.remember("Mara", sys.argv[1]).result()
grudge.flush()
print("RESULT " + __import__("json").dumps({"pid": os.getpid(), "told": told}))
"""

REACT = """
import os, sys
import grudge
decision = grudge.react(sys.argv[1])
print("RESULT " + __import__("json").dumps({"pid": os.getpid(), **decision.model_dump()}))
"""


def run(code: str, *args: str, store: Path = STORE) -> dict:
    """Run code in a new Python process on the given store; return its RESULT line."""
    env = {**os.environ, "GRUDGE_STORE": str(store), "PYTHONPATH": str(REPO)}
    done = subprocess.run(
        [sys.executable, "-c", code, *args], cwd=REPO, env=env, capture_output=True, text=True
    )
    results = [line for line in done.stdout.splitlines() if line.startswith("RESULT ")]
    assert done.returncode == 0 and results, f"process failed:\n{done.stderr[-3000:]}"
    return json.loads(results[-1].removeprefix("RESULT "))


def insulted_town(reuse: bool) -> None:
    """Leave the test store holding the town plus the player's insult to Mara."""
    if "PYTEST_CURRENT_TEST" in os.environ and os.environ.get("GRUDGE_LIVE_TESTS") != "1":
        import pytest

        pytest.skip("billed test: set GRUDGE_LIVE_TESTS=1 to run it")
    if reuse:
        return
    a = run(LOAD_AND_INSULT, EVENT)
    print(f"setup (pid {a['pid']}): town loaded; Mara witnessed the insult and told {a['told']}")


def react(character: str) -> dict:
    """How a character treats the player, decided in a new process."""
    decision = run(REACT, character)
    print(f"{character} (pid {decision['pid']}): {json.dumps(decision, indent=2)}")
    return decision


IN_SCOPE = """
import sys
from grudge import memory
print("RESULT " + __import__("json").dumps({"text": memory.in_scope(sys.argv[1])}))
"""


def in_scope(character: str) -> str:
    """Everything in the graph a character's recalls can reach, lower-cased. No LLM involved."""
    return run(IN_SCOPE, character)["text"].lower()


def mentions_of_player(character: str) -> list[str]:
    """The lines in a character's part of the graph that mention the player."""
    return [line for line in in_scope(character).splitlines() if "player" in line]


def reuse_flag() -> bool:
    return "--reuse" in sys.argv[1:]
