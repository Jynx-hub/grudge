"""Print the Hollowbrook characters and their roles from data/town_lore.md.

Plain text parsing of the "## Characters" section (grudge/town.py). No Cognee
call is made, though importing the grudge package loads Cognee.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from grudge.town import cast  # noqa: E402

if __name__ == "__main__":
    for person in cast():
        print(f"{person['emoji']} {person['name']}: {person['role']}")
