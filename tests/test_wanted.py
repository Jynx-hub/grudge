"""The wanted level, offline: stars count the characters whose decision holds a grudge.

No server, no Cognee call, no LLM: it hands server._wanted made-up decisions,
the shape a runtime recall returns, and checks what the stars make of them.

Run:  ../.venv/bin/python tests/test_wanted.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402
from grudge import Decision  # noqa: E402

CAST = [{"name": name} for name in ("Mara", "Bram", "Oswin", "Hilda", "Wenna", "Aldous", "Pip", "Tamsin", "Fen")]


def decision(price: float = 1.0, refuse: bool = False) -> Decision:
    return Decision(price_multiplier=price, refuse=refuse, line="...", memories_used=[])


def test_wanted() -> None:
    assert server._wanted(CAST, {}) == {"stars": 0, "holders": []}, "nobody asked yet: no stars"

    calm = {"Mara": decision(), "Bram": decision(1.05)}
    assert server._wanted(CAST, calm)["stars"] == 0, "calm decisions are not grudges"

    three = {"Bram": decision(2.0), "Mara": decision(refuse=True), "Pip": decision(1.3), "Wenna": decision()}
    wanted = server._wanted(CAST, three)
    assert wanted == {"stars": 3, "holders": ["Mara", "Bram", "Pip"]}, wanted  # in cast order

    everyone = {person["name"]: decision(2.0) for person in CAST[:7]}
    wanted = server._wanted(CAST, everyone)
    assert wanted["stars"] == server.MAX_STARS and len(wanted["holders"]) == 7, wanted
    print("ok: wanted level counts grudges from decisions, capped at five stars")


if __name__ == "__main__":
    test_wanted()
