"""Memory is load-bearing: without Cognee the app has nothing to go on.

Same process, same store, same code, same question, asked twice. First with
Cognee's recall switched off (it returns nothing), then with it back on. The
store holds the player's insult to Mara the whole time.

With recall off Bram has no grudge context at all: he treats the player as a
stranger (price 1.0, no refusal, no memories cited). With recall on he charges
more and cites Mara. No name, family tie, price or reaction lives in the code or
the prompts, so the only place Bram's grudge can come from is the Cognee graph.

Run:  ../.venv/bin/python tests/test_cognee_off.py [--reuse]
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import insulted_town, reuse_flag, run

OFF_THEN_ON = """
import os, sys
import cognee
import grudge

real_recall, attempts = cognee.recall, []

async def no_recall(*args, **kwargs):
    attempts.append(args[0])
    return []

cognee.recall = no_recall
off = grudge.react(sys.argv[1])
cognee.recall = real_recall
on = grudge.react(sys.argv[1])
print("RESULT " + __import__("json").dumps(
    {"attempts": len(attempts), "off": off.model_dump(), "on": on.model_dump()}
))
"""


def test_cognee_off(reuse: bool = False) -> None:
    insulted_town(reuse)

    result = run(OFF_THEN_ON, "Bram")
    off, on = result["off"], result["on"]
    print(f"Cognee recall OFF: Bram decides {json.dumps(off, indent=2)}")
    print(f"Cognee recall ON:  Bram decides {json.dumps(on, indent=2)}")

    assert result["attempts"] > 0, "react() must go through Cognee recall"
    assert not off["refuse"], "with no memory Bram has no reason to refuse"
    assert abs(off["price_multiplier"] - 1.0) < 0.05, (
        f"with no memory Bram should charge the normal price, got {off['price_multiplier']}"
    )
    assert off["memories_used"] == [], f"with no memory nothing can be cited: {off['memories_used']}"

    assert on["price_multiplier"] > 1, f"with memory Bram should charge more, got {on['price_multiplier']}"
    assert "mara" in " ".join(on["memories_used"]).lower(), "with memory Bram must cite Mara"


if __name__ == "__main__":
    test_cognee_off(reuse=reuse_flag())
    print("PASS: without Cognee recall Bram is a stranger to the player; with it he holds the grudge.")
