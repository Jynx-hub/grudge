"""Aldous explains how the town was built, from the Entire checkpoint in Cognee.

Process A loads only the chronicle (the checkpoint entry) into a fresh store.
A NEW process B asks Aldous. His answer has to come out of the Cognee recall:
the store holds no town lore, and the code holds no build facts.

Run:  ../.venv/bin/python tests/test_aldous.py [--reuse]
--reuse keeps the already-loaded test store and skips the chronicle load.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
STORE = REPO / ".cognee_test_aldous"
CHECKPOINT_ID = "01M9XRD20RT84STP6ZDRRKS62H"
QUESTION = "How was this town built? Why does each villager only know what they saw?"

PROCESS_A = """
import os
import grudge
from grudge import memory
memory.reset()
entries = memory.load_chronicle()
grudge.flush()
print("RESULT " + __import__("json").dumps({"pid": os.getpid(), "entries": entries}))
"""

PROCESS_B = """
import os, sys
import grudge
reply = grudge.ask_aldous(sys.argv[1])
print("RESULT " + __import__("json").dumps({"pid": os.getpid(), **reply.model_dump()}))
"""


def _run(code: str, *args: str) -> dict:
    env = {**os.environ, "GRUDGE_STORE": str(STORE), "PYTHONPATH": str(REPO)}
    done = subprocess.run(
        [sys.executable, "-c", code, *args], cwd=REPO, env=env, capture_output=True, text=True
    )
    results = [line for line in done.stdout.splitlines() if line.startswith("RESULT ")]
    assert done.returncode == 0 and results, f"process failed:\n{done.stderr[-3000:]}"
    return json.loads(results[-1].removeprefix("RESULT "))


def test_aldous(reuse: bool = False) -> None:
    loader_pid = None
    if not reuse:
        a = _run(PROCESS_A)
        loader_pid = a["pid"]
        print(f"process A (pid {a['pid']}): loaded {a['entries']} chronicle entry")
        assert a["entries"] >= 1, "the checkpoint entry must be loaded"

    b = _run(PROCESS_B, QUESTION)
    print(f"process B (pid {b['pid']}): Aldous answers {json.dumps(b, indent=2)}")

    answer = b["answer"].lower().replace("-", " ")
    assert b["pid"] != loader_pid, "process B must be a new process"
    assert b["checkpoint_id"] == CHECKPOINT_ID, f"wrong checkpoint: {b['checkpoint_id']!r}"
    assert CHECKPOINT_ID in b["answer"], "Aldous must cite the checkpoint ID in his answer"
    assert "per character" in answer and "memory" in answer, (
        "Aldous must explain per-character memory"
    )
    assert "seal" in answer, "Aldous must name the decision: sealed per-character memory"
    assert b["sources"], "Aldous must name his sources"


if __name__ == "__main__":
    test_aldous(reuse="--reuse" in sys.argv[1:])
    print("PASS: Aldous explained the build from the checkpoint in the chronicle.")
