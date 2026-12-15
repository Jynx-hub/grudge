"""Print the Hollowbrook characters and their roles from data/town_lore.md.

Plain text parsing of the "## Characters" section. No Cognee involved.
"""

import re
from pathlib import Path

LORE = Path(__file__).resolve().parent.parent / "data" / "town_lore.md"

# - **Mara** — the baker. Runs Mara's Oven ...
ENTRY = re.compile(r"^- \*\*(?P<name>[^*]+)\*\*\s*[—-]\s*(?P<role>[^.]+)\.")


def list_characters(path: Path = LORE) -> list[tuple[str, str]]:
    characters = []
    in_section = False
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            in_section = line.strip() == "## Characters"
        elif in_section and (match := ENTRY.match(line)):
            role = match["role"].strip().removeprefix("the ")
            characters.append((match["name"].strip(), role))
    return characters


if __name__ == "__main__":
    for name, role in list_characters():
        print(f"{name}: {role}")
