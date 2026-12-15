"""A grudge only reaches the characters the graph says were told.

After the player insults Mara, the gossip goes to her family and friends. Hilda
has no tie to Mara (she is Bram's rival), so nobody tells her: she must treat
the player as a stranger. Oswin saw it happen, so he must not.

Checked twice: on the graph itself (the nodes and edges in each character's
scope, no LLM), and on the decisions the two of them make.

Run:  ../.venv/bin/python tests/test_isolation.py [--reuse]
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import insulted_town, mentions_of_player, react, reuse_flag


def test_isolation(reuse: bool = False) -> None:
    insulted_town(reuse)

    # The graph itself, before any LLM is asked: nothing Hilda's recalls can
    # reach mentions the player, while Oswin's scope holds the story.
    leaked = mentions_of_player("Hilda")
    assert not leaked, f"Hilda's part of the graph must not mention the player: {leaked[:5]}"
    assert mentions_of_player("Oswin"), "Oswin's part of the graph must hold what the player did"

    hilda = react("Hilda")
    assert not hilda["refuse"], "Hilda was never told: she must not refuse the player"
    assert hilda["price_multiplier"] <= 1.1, (
        f"Hilda was never told: normal price expected, got {hilda['price_multiplier']}"
    )

    oswin = react("Oswin")
    assert oswin["refuse"] or oswin["price_multiplier"] > 1.1, (
        f"Oswin witnessed the insult: wary or worse expected, got {oswin['price_multiplier']}"
    )
    assert "mara" in " ".join(oswin["memories_used"]).lower(), "Oswin's decision must cite Mara"


if __name__ == "__main__":
    test_isolation(reuse=reuse_flag())
    print("PASS: Hilda (never told) is unaffected; Oswin (witness) holds the grudge.")
