"""The town's cast, read from data/town_lore.md. Plain text parsing, no Cognee.

This is display data for a front end (who exists, their trade, their map
symbol). What the characters know, and how they are tied to one another, is
never read from here: that comes out of the graph at recall time.
"""

import re
from pathlib import Path

LORE = Path(__file__).resolve().parent.parent / "data" / "town_lore.md"

# These also read lore a dev pastes in, so none may backtrack: the role starts on a
# non-space, and a ware's price is found on its own, with the item taken as what precedes it.
# - **Mara** — the baker. Runs Mara's Oven ...
_ENTRY = re.compile(r"^- \*\*(?P<name>[^*]+)\*\*\s*[—-]\s*(?P<role>[^.\s][^.]*)\.")
# - Mara: 🍞
_SYMBOL = re.compile(r"^- (?P<name>[^:*]+):\s*(?P<emoji>\S+)\s*$")
# - Mara's Oven (Mara): loaf of bread 2 coins, honey bun 1 coin, wedding cake 20 coins.
_SHOP = re.compile(r"^- [^(:]+\((?P<name>[^)]+)\):\s*(?P<wares>.+)$")
_PRICE = re.compile(r"\s(?P<price>\d+(?:\.\d+)?)\s+coins?\b")


def cast(path: Path = LORE) -> list[dict]:
    """Every character in the lore file: [{name, role, emoji, wares, townsfolk}], in the file's order.

    wares is the shop's price list as the lore gives it, [{item, base_price}];
    empty for a character who sells nothing. townsfolk is true for someone listed
    under "Townsfolk": they keep no shop and wander the square instead.
    """
    return cast_from_text(path.read_text(encoding="utf-8"))


def _wares(listing: str) -> list[dict]:
    """A shop's comma-separated wares, "loaf of bread 2 coins, honey bun 1 coin", as [{item, base_price}]."""
    wares = []
    for entry in listing.split(","):
        price = _PRICE.search(entry)
        item = entry[: price.start()].strip() if price else ""
        if item:
            wares.append({"item": item, "base_price": float(price["price"])})
    return wares


def sections(text: str) -> dict[str, str]:
    """A lore file's "## " sections, {title: body}, in the file's order."""
    found: dict[str, list[str]] = {}
    title = None
    for line in text.splitlines():
        if line.startswith("## "):
            title = line[3:].strip()
            found[title] = []
        elif title is not None:
            found[title].append(line)
    return {title: "\n".join(lines).strip() for title, lines in found.items()}


def cast_from_text(text: str) -> list[dict]:
    """cast() for lore held in a string, so a world can be read before it is a file here."""
    people: list[dict] = []
    symbols: dict[str, str] = {}
    shops: dict[str, list[dict]] = {}
    section = ""
    for line in text.splitlines():
        if line.startswith("## "):
            section = line[3:].strip()
        elif section in ("Characters", "Townsfolk") and (match := _ENTRY.match(line)):
            role = match["role"].strip().removeprefix("the ")
            people.append({"name": match["name"].strip(), "role": role, "townsfolk": section == "Townsfolk"})
        elif section == "Town map symbols" and (match := _SYMBOL.match(line)):
            symbols[match["name"].strip()] = match["emoji"]
        elif section == "Shops and base prices" and (match := _SHOP.match(line)):
            shops[match["name"].strip()] = _wares(match["wares"])
    return [
        {
            **person,
            "emoji": symbols.get(person["name"], ""),
            "wares": shops.get(person["name"], []),
        }
        for person in people
    ]
