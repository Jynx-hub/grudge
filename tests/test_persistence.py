"""Memory survives a fresh start.

Process A loads the town and records the player insulting Mara. A NEW process B
asks how Bram reacts. Bram was never there: the grudge has to reach him through
the graph (Mara's family tie) and survive the restart.

Run:  ../.venv/bin/python tests/test_persistence.py [--reuse]
--reuse keeps the test store as an earlier run left it (town loaded, Mara
insulted) and only checks that a new process still finds the grudge.

This test makes metered LLM calls and, without --reuse, wipes the test store.
Under pytest it is skipped unless GRUDGE_LIVE_TESTS=1, so a plain `pytest`
never spends money.
"""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import insulted_town, react, reuse_flag


def test_persistence(reuse: bool = False) -> None:
    insulted_town(reuse)

    bram = react("Bram")
    assert bram["pid"] != os.getpid(), "Bram must decide in a new process"
    assert bram["price_multiplier"] > 1, f"Bram should charge more, got {bram['price_multiplier']}"
    assert "mara" in " ".join(bram["memories_used"]).lower(), "Bram's decision must cite Mara"


if __name__ == "__main__":
    test_persistence(reuse=reuse_flag())
    print("PASS: the grudge survived a restart and reached Bram through the graph.")
