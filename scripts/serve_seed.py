"""Seed the always-on server's store from a loaded one, by copying.

    ../.venv/bin/python scripts/serve_seed.py <loaded store> <new store>

Both stores must sit inside the folder that holds the repo, ../.venv and
../grudge-live (or the system temp folder); any other path is refused, and so
is that folder itself. grudge/safe_paths.py holds the check.

Cognee records absolute paths in a store's metadata: where each record's raw
file is, and where each dataset's vector database is. A plain copy would go on
reading and writing the original's vectors, and a forget would delete the
original's raw files. So once copied, those paths are pointed at the copy.

Nothing here calls Cognee or reads ../.env. The source is only read, and only
while no process has it open: a store is single-writer.
"""

from __future__ import annotations

import os
import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path

METADATA = Path("system") / "databases" / "cognee_db"

# The module alone: importing the grudge package would import Cognee and read ../.env.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "grudge"))
import safe_paths  # noqa: E402


def open_in(store: Path) -> list[str]:
    """The commands of every process that has a file under the store open."""
    listing = subprocess.run(
        ["lsof", "-Fc", "+D", str(store)], capture_output=True, text=True, check=False
    ).stdout
    return sorted({line[1:] for line in listing.splitlines() if line.startswith("c")})


def repoint(store: Path, original: Path) -> None:
    """Make the copied metadata name the copy's own files, and check that it does."""
    old, new = str(original), str(store)
    database = sqlite3.connect(store / METADATA)
    try:
        with database:
            database.execute(
                "UPDATE data SET raw_data_location = replace(raw_data_location, ?1, ?2), "
                "original_data_location = replace(original_data_location, ?1, ?2)",
                (old, new),
            )
            database.execute(
                "UPDATE dataset_database SET "
                "vector_database_url = replace(vector_database_url, ?1, ?2), "
                "graph_database_url = replace(graph_database_url, ?1, ?2)",
                (old, new),
            )
        elsewhere = [
            path
            for (path,) in database.execute(
                "SELECT raw_data_location FROM data "
                "UNION SELECT vector_database_url FROM dataset_database "
                "UNION SELECT graph_database_url FROM dataset_database"
            )
            if path and f"{new}/" not in path
        ]
    finally:
        database.close()
    if elsewhere:
        raise RuntimeError(
            f"the copy would still use files outside itself, such as {elsewhere[0]}"
        )


def seed(source: Path, target: Path) -> None:
    # Checked here, next to the copy and the delete, so no caller can skip it.
    source = safe_paths.confine(source, "the loaded store")
    target = safe_paths.confine(target, "the new store")
    if target.exists() and any(target.iterdir()):
        raise RuntimeError(f"{target} already holds a store; it is left as it is")
    if not (source / METADATA).is_file():
        raise RuntimeError(f"there is no store to copy at {source}")
    if users := open_in(source):
        raise RuntimeError(f"{source} is open in {', '.join(users)}; stop it and try again")
    shutil.copytree(source, target, dirs_exist_ok=True)
    try:
        repoint(target, source)
    except BaseException:
        shutil.rmtree(target)  # a half-pointed copy must never be served
        raise


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    # Refused here as resolved strings, the one form Snyk Code's path analysis
    # follows; seed() checks again through safe_paths before it copies or deletes.
    source = os.path.realpath(sys.argv[1])
    target = os.path.realpath(sys.argv[2])
    allowed = tuple(f"{base}{os.sep}" for base in safe_paths.bases())
    if not source.startswith(allowed) or not target.startswith(allowed):
        inside = " or ".join(str(base) for base in safe_paths.bases())
        sys.exit(f"serve: {source} and {target} must both sit inside {inside}; refusing")
    try:
        seed(Path(source), Path(target))
    except safe_paths.UnsafePath as error:
        sys.exit(f"serve: {error}; refusing")
    except (RuntimeError, OSError, sqlite3.Error) as error:
        sys.exit(f"serve: could not seed the store: {error}")
    print(f"serve: seeded {target} from a copy of {source}")
