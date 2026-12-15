"""Paths from an env var or the command line stay inside the folders Grudge owns.

Offline: no Cognee store is opened, no LLM call, nothing billed. The store that
gets seeded is a made-up one in the system temp folder.

Run:  ../.venv/bin/python tests/test_safe_paths.py
"""

import importlib.util
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SEED_SCRIPT = REPO / "scripts" / "serve_seed.py"


def _load(name: str, file: Path):
    spec = importlib.util.spec_from_file_location(name, file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


serve_seed = _load("serve_seed", SEED_SCRIPT)
safe_paths = serve_seed.safe_paths  # the file itself: the grudge package would import Cognee
_scratch = Path(tempfile.mkdtemp(prefix="grudge-paths-test-")).resolve()
OUTSIDE = Path.home() / "grudge-paths-test-outside"  # never created: every use of it is refused


def _refused(path, what="a test path") -> str:
    try:
        safe_paths.confine(path, what)
    except safe_paths.UnsafePath as error:
        return str(error)
    raise AssertionError(f"{path} was allowed")


def _fake_store(name: str) -> Path:
    """The two tables serve_seed rewrites, holding paths inside the store, as Cognee writes them."""
    store = _scratch / name
    (store / serve_seed.METADATA).parent.mkdir(parents=True)
    (store / "data").mkdir()
    (store / "data" / "lore.txt").write_text("Bram is Mara's cousin.\n", encoding="utf-8")
    database = sqlite3.connect(store / serve_seed.METADATA)
    with database:
        database.execute("CREATE TABLE data (raw_data_location TEXT, original_data_location TEXT)")
        database.execute("CREATE TABLE dataset_database (vector_database_url TEXT, graph_database_url TEXT)")
        database.execute("INSERT INTO data VALUES (?, ?)", (f"file://{store}/data/lore.txt",) * 2)
        database.execute("INSERT INTO dataset_database VALUES (?, ?)", (f"{store}/vectors", f"{store}/graph"))
    database.close()
    return store


def _run_seed(source, target) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(SEED_SCRIPT), str(source), str(target)], capture_output=True, text=True, check=False
    )


def test_the_paths_the_app_uses_are_allowed():
    workspace = REPO.parent
    for path in (
        REPO / ".grudge_purse.json",  # the defaults
        REPO / ".grudge_tuning.json",
        workspace / "grudge-live" / ".cognee_store",  # scripts/serve.sh: the service's store
        workspace / "grudge-merge" / ".cognee_store",  # and the store it is seeded from
        Path(tempfile.gettempdir()) / "grudge-dev-test-x" / "purse.json",  # tests/test_dev_api.py
    ):
        assert safe_paths.confine(path, "a test path") == path.resolve()
    assert safe_paths.confine("data/../.grudge_purse.json", "a test path").is_absolute()


def test_paths_outside_are_refused():
    assert "outside" in _refused("/etc/passwd")
    assert "outside" in _refused(REPO / ".." / ".." / "elsewhere.json")  # climbs out of the workspace
    assert "outside" in _refused(OUTSIDE)
    assert "GRUDGE_PURSE" in _refused("/etc/passwd", "GRUDGE_PURSE")


def test_the_allowed_folders_themselves_and_home_are_refused():
    for folder in (*safe_paths.bases(), Path.home(), tempfile.gettempdir()):
        assert "must not" in _refused(folder), folder


def test_a_link_out_of_the_allowed_folders_is_refused():
    link = _scratch / "link-out"
    link.symlink_to("/etc")
    assert "outside" in _refused(link / "passwd")


def test_purse_and_tuning_refuse_a_file_outside():
    # In a new process: both read their env var at import. Importing them loads Cognee, calls nothing.
    for module, variable in (("grudge.purse", "GRUDGE_PURSE"), ("grudge.tuning", "GRUDGE_TUNING")):
        env = {**os.environ, "PYTHONPATH": str(REPO), "GRUDGE_STORE": str(_scratch / "store")}
        inside = subprocess.run(
            [sys.executable, "-c", f"import {module} as m; print(m.FILE)"],
            env={**env, variable: str(_scratch / "kept.json")}, capture_output=True, text=True, check=False,
        )
        assert inside.returncode == 0 and inside.stdout.strip() == str(_scratch / "kept.json"), inside.stderr[-400:]
        outside = subprocess.run(
            [sys.executable, "-c", f"import {module}"],
            env={**env, variable: str(OUTSIDE / "file.json")}, capture_output=True, text=True, check=False,
        )
        assert outside.returncode != 0 and "UnsafePath" in outside.stderr and variable in outside.stderr


def test_seed_copies_a_store_and_points_it_at_itself():
    source, target = _fake_store("loaded"), _scratch / "seeded"
    done = _run_seed(source, target)
    assert done.returncode == 0, done.stderr
    database = sqlite3.connect(target / serve_seed.METADATA)
    paths = [*database.execute("SELECT * FROM data").fetchone(), *database.execute("SELECT * FROM dataset_database").fetchone()]
    database.close()
    assert all(f"{target}/" in path and str(source) not in path for path in paths), paths
    assert (source / "data" / "lore.txt").is_file()  # the source is only read

    again = _run_seed(source, target)  # a store that is already there is left as it is
    assert again.returncode != 0 and "already holds a store" in again.stderr


def test_seed_refuses_to_copy_or_delete_outside():
    source = _fake_store("loaded-again")
    for bad_source, bad_target in (
        (source, OUTSIDE),  # a target outside
        (OUTSIDE, _scratch / "never"),  # a source outside
        (source, tempfile.gettempdir()),  # an allowed folder itself
        (source, Path.home()),
        (source, _scratch / ".." / ".." / ".." / "never"),  # climbs out
    ):
        done = _run_seed(bad_source, bad_target)
        assert done.returncode != 0 and "refusing" in done.stderr, (bad_target, done.stderr)
    assert not OUTSIDE.exists() and not (_scratch / "never").exists()

    # seed() checks for itself, whoever calls it.
    for bad_target in (OUTSIDE, Path(tempfile.gettempdir()), Path.home()):
        try:
            serve_seed.seed(source, bad_target)
        except safe_paths.UnsafePath:
            continue
        raise AssertionError(f"seed() copied to {bad_target}")
    assert not OUTSIDE.exists() and Path.home().is_dir()


if __name__ == "__main__":
    tests = [value for name, value in list(globals().items()) if name.startswith("test_")]
    try:
        for test in tests:
            test()
            print(f"ok  {test.__name__}")
    finally:
        shutil.rmtree(_scratch, ignore_errors=True)
    print(f"{len(tests)} passed")
