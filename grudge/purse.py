"""The player's coins and what they have bought, kept in a small JSON file.

This is game state, not memory: what a character thinks of the player lives in
Cognee. The purse only has to outlast a restart the way the graph does, so a
purchase made before the server was killed is still in the satchel after it.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path

from grudge import safe_paths

REPO = Path(__file__).resolve().parent.parent
FILE = safe_paths.confine(os.environ.get("GRUDGE_PURSE") or REPO / ".grudge_purse.json", "GRUDGE_PURSE")
START_COINS = 30  # what a newcomer walks into town with

_lock = threading.Lock()


def _fresh() -> dict:
    return {"coins": START_COINS, "satchel": {}}


def _load() -> dict:
    try:
        data = json.loads(FILE.read_text(encoding="utf-8"))
        return {"coins": int(data["coins"]), "satchel": {str(k): int(v) for k, v in data["satchel"].items()}}
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return _fresh()


def _save(data: dict) -> None:
    partial = FILE.with_name(FILE.name + ".part")
    partial.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    partial.replace(FILE)


def _view(data: dict) -> dict:
    return {
        "coins": data["coins"],
        "satchel": [{"item": item, "count": count} for item, count in data["satchel"].items()],
    }


def state() -> dict:
    """{coins, satchel: [{item, count}]}"""
    with _lock:
        return _view(_load())


def spend(item: str, price: int) -> tuple[bool, dict]:
    """Pay `price` coins for one `item`. Returns (paid, purse); nothing changes when it is short."""
    with _lock:
        data = _load()
        if price > data["coins"]:
            return False, _view(data)
        data["coins"] -= price
        data["satchel"][item] = data["satchel"].get(item, 0) + 1
        _save(data)
        return True, _view(data)


def reset() -> dict:
    """Back to a newcomer's purse and an empty satchel."""
    with _lock:
        data = _fresh()
        _save(data)
        return _view(data)
