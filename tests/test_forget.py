"""The amnesia potion: the drinker forgets, and only the drinker.

Bram holds what the player did to Mara against the player. He drinks the
potion: grudge.drink_amnesia calls cognee.forget on every runtime record in
Bram's node set. A new process then asks Bram again: he has nothing on the
player and charges the normal price. Oswin, who knew the same story, still
does.

Run:  ../.venv/bin/python tests/test_forget.py [--reuse]
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import in_scope, insulted_town, react, reuse_flag, run

DRINK = """
import os, sys
import grudge
forgotten = grudge.drink_amnesia(sys.argv[1]).result()
grudge.flush()
print("RESULT " + __import__("json").dumps({"forgotten": forgotten}))
"""


def test_forget(reuse: bool = False) -> None:
    insulted_town(reuse)

    before = react("Bram")
    assert "mara" in " ".join(before["memories_used"]).lower(), "Bram should know the story first"

    drunk = run(DRINK, "Bram")
    print(f"Bram drank the amnesia potion and forgot {drunk['forgotten']} record(s)")
    assert drunk["forgotten"] > 0, "the potion must forget at least one record"
    assert "player" not in in_scope("Bram"), "nothing left in Bram's part of the graph may mention the player"
    assert "player" in in_scope("Oswin"), "Oswin's part of the graph must still hold the story"

    after = react("Bram")
    assert not after["refuse"], "Bram has forgotten: he must not refuse the player"
    assert abs(after["price_multiplier"] - 1.0) < 0.05, (
        f"Bram has forgotten: normal price expected, got {after['price_multiplier']}"
    )
    assert after["memories_used"] == [], f"Bram has forgotten: {after['memories_used']}"

    oswin = react("Oswin")
    assert "mara" in " ".join(oswin["memories_used"]).lower(), (
        "only the drinker forgets: Oswin must still remember what happened to Mara"
    )


if __name__ == "__main__":
    test_forget(reuse=reuse_flag())
    print("PASS: Bram forgot the player's history; Oswin still remembers it.")
