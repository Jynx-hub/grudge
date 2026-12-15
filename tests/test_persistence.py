"""Memory survives a fresh start.

Process A loads the town and records the player insulting Mara. A NEW process B
asks how Bram reacts. Bram was never there: the grudge has to reach him through
the graph (Mara's family tie) and survive the restart.

Run:  ../.venv/bin/python tests/test_persistence.py [--reuse]
--reuse keeps the already-loaded test store and skips the ~65 s town load.

This test makes metered LLM calls and wipes the test store. Under pytest it is
skipped unless GRUDGE_LIVE_TESTS=1, so a plain `pytest` never spends money.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
STORE = REPO / ".cognee_test"
EVENT = "The player insulted Mara the baker's bread in front of Oswin; Mara felt humiliated."

PROCESS_A = """
import os, sys
import grudge
from grudge import memory
if sys.argv[2] != "reuse":
    memory.reset()
    memory.load_town()
told = grudge.remember("Mara", sys.argv[1]).result()
grudge.flush()
print("RESULT " + __import__("json").dumps({"pid": os.getpid(), "told": told}))
"""

PROCESS_B = """
import os
import grudge
decision = grudge.react("Bram")
print("RESULT " + __import__("json").dumps({"pid": os.getpid(), **decision.model_dump()}))
"""


def _run(code: str, *args: str) -> dict:
    env = {**os.environ, "GRUDGE_STORE": str(STORE), "PYTHONPATH": str(REPO)}
    done = subprocess.run(
        [sys.executable, "-c", code, *args],
        cwd=REPO,
        env=env,
        capture_output=True,
        text=True,
        timeout=600,
    )
    results = [line for line in done.stdout.splitlines() if line.startswith("RESULT ")]
    assert done.returncode == 0 and results, f"process failed:\n{done.stderr[-3000:]}"
    return json.loads(results[-1].removeprefix("RESULT "))


def test_persistence() -> None:
    if os.environ.get("GRUDGE_LIVE_TESTS") != "1":
        import pytest

        pytest.skip("billed test: set GRUDGE_LIVE_TESTS=1 to run it")
    check_persistence()


def check_persistence(reuse: bool = False) -> None:
    a = _run(PROCESS_A, EVENT, "reuse" if reuse else "fresh")
    print(f"process A (pid {a['pid']}): Mara witnessed the insult and told {a['told']}")

    b = _run(PROCESS_B)
    print(f"process B (pid {b['pid']}): Bram decides {json.dumps(b, indent=2)}")

    assert a["pid"] != b["pid"], "process B must be a new process"
    assert b["price_multiplier"] > 1, f"Bram should charge more, got {b['price_multiplier']}"
    assert "mara" in " ".join(b["memories_used"]).lower(), "Bram's decision must cite Mara"


if __name__ == "__main__":
    check_persistence(reuse="--reuse" in sys.argv[1:])
    print("PASS: the grudge survived a restart and reached Bram through the graph.")
