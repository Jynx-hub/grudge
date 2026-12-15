"""Run every Grudge test, one process at a time, on one test store.

The first test builds the store (town load + the insult to Mara, ~90 s); the
rest reuse it, in an order where each one still finds what it needs:
improve softens Mara's grudge, forget wipes Bram's memory, and the server test
starts by making the whole town forget the player. The MCP test only reads,
so it goes last.

Run:  ../.venv/bin/python tests/run_all.py     (metered: every step calls the LLM)
"""

import subprocess
import sys
import time
from pathlib import Path

TESTS = Path(__file__).resolve().parent
ORDER = [
    "test_persistence",
    "test_isolation",
    "test_cognee_off",
    "test_improve",
    "test_forget",
    "test_server",
    "test_mcp",
]


def main() -> int:
    failed = []
    for index, name in enumerate(ORDER):
        started = time.perf_counter()
        print(f"\n=== {name} ===", flush=True)
        args = [sys.executable, str(TESTS / f"{name}.py"), *(["--reuse"] if index else [])]
        code = subprocess.run(args, cwd=TESTS.parent).returncode
        print(f"--- {name}: {'ok' if code == 0 else 'FAILED'} ({time.perf_counter() - started:.0f}s)")
        if code:
            failed.append(name)
    print(f"\n{len(ORDER) - len(failed)}/{len(ORDER)} passed" + (f"; failed: {failed}" if failed else ""))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
