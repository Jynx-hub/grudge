"""Keep a path that came from outside the code inside the folders Grudge owns.

An env var (GRUDGE_PURSE, GRUDGE_TUNING) or a command-line argument
(scripts/serve_seed.py) may name a file or a store. Before anything is read,
written, copied or deleted there, confine() resolves it and checks that it sits
inside one of:

- the project folder (this checkout),
- the folder that holds it: every checkout, ../.venv and ../grudge-live,
- the system temp folder, where the tests keep their scratch files.

Standard library only, and imported by nothing heavy: scripts/serve_seed.py
loads this file on its own, without the grudge package and so without Cognee.
"""

from __future__ import annotations

import tempfile
from pathlib import Path

PROJECT = Path(__file__).resolve().parent.parent
WORKSPACE = PROJECT.parent


class UnsafePath(ValueError):
    """A path that resolves outside the allowed folders, or to one of them."""


def bases() -> tuple[Path, ...]:
    """The folders a path may sit inside."""
    return (PROJECT, WORKSPACE, Path(tempfile.gettempdir()).resolve())


def confine(path: str | Path, what: str) -> Path:
    """`path` resolved, or UnsafePath when it is not strictly inside an allowed folder.

    `what` names the path in the error: an env var, or "the new store". An
    allowed folder itself is refused, and so is the home folder: a caller may
    go on to overwrite or delete what it is given.
    """
    resolved = Path(path).resolve()
    allowed = bases()
    if resolved == Path.home().resolve() or resolved in allowed:
        raise UnsafePath(f"{what} is {resolved}, a folder Grudge must not write over or delete")
    if not any(resolved.is_relative_to(base) for base in allowed):
        raise UnsafePath(
            f"{what} is {resolved}, which is outside {', '.join(str(base) for base in allowed)}"
        )
    return resolved
