"""An apology softens a grudge, through Cognee's improve loop.

Mara holds a grudge over the insult. The player apologizes: grudge.apologize
records the apology as an event Mara witnesses, rates her recalled grudge down
(session feedback) and runs cognee.improve(), which lowers feedback_weight on
the graph elements the grudge rests on. A new process then asks Mara again:
she must charge less than before.

Run:  ../.venv/bin/python tests/test_improve.py [--reuse]
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import insulted_town, react, reuse_flag, run

APOLOGY = "I am sorry I insulted your bread. It was unkind and untrue, and I regret it."

APOLOGIZE = """
import os, sys
import grudge
from grudge import memory

def lowered():
    nodes, edges = memory.graph()
    weights = [n[1].get("feedback_weight") for n in nodes] + [e[3].get("feedback_weight") for e in edges]
    return sum(1 for weight in weights if weight is not None and float(weight) < 0.5)

before = lowered()
told = grudge.apologize(sys.argv[1], sys.argv[2]).result()
grudge.flush()
print("RESULT " + __import__("json").dumps({"told": told, "before": before, "after": lowered()}))
"""


def test_improve(reuse: bool = False) -> None:
    insulted_town(reuse)

    before = react("Mara")
    assert before["refuse"] or before["price_multiplier"] > 1, "Mara should hold a grudge first"

    amends = run(APOLOGIZE, "Mara", APOLOGY)
    print(
        f"Mara heard the apology and told {amends['told']}; graph elements with a lowered "
        f"feedback weight: {amends['before']} -> {amends['after']}"
    )
    assert amends["after"] > amends["before"], "cognee.improve() must lower the grudge's weights"

    after = react("Mara")
    assert not after["refuse"], "after an apology Mara should deal with the player again"
    assert after["price_multiplier"] < before["price_multiplier"], (
        f"the apology should soften Mara: {before['price_multiplier']} -> {after['price_multiplier']}"
    )


if __name__ == "__main__":
    test_improve(reuse=reuse_flag())
    print("PASS: the apology softened Mara's grudge.")
