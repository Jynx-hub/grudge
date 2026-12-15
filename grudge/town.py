"""The town's cast, read from data/town_lore.md. Plain text parsing, no Cognee.

This is display data for a front end (who exists, their trade, their map
symbol). What the characters know, and how they are tied to one another, is
never read from here: that comes out of the graph at recall time.
"""

import re
from pathlib import Path

LORE = Path(__file__).resolve().parent.parent / "data" / "town_lore.md"

# - **Mara** — the baker. Runs Mara's Oven ...
_ENTRY = re.compile(r"^- \*\*(?P<name>[^*]+)\*\*\s*[—-]\s*(?P<role>[^.]+)\.")
# - Mara: 🍞
_SYMBOL = re.compile(r"^- (?P<name>[^:*]+):\s*(?P<emoji>\S+)\s*$")


def cast(path: Path = LORE) -> list[dict[str, str]]:
    """Every character in the lore file: [{name, role, emoji}], in the file's order."""
    people: list[dict[str, str]] = []
    symbols: dict[str, str] = {}
    section = ""
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            section = line[3:].strip()
        elif section == "Characters" and (match := _ENTRY.match(line)):
            role = match["role"].strip().removeprefix("the ")
            people.append({"name": match["name"].strip(), "role": role})
        elif section == "Town map symbols" and (match := _SYMBOL.match(line)):
            symbols[match["name"].strip()] = match["emoji"]
    return [{**person, "emoji": symbols.get(person["name"], "")} for person in people]
