"""The stored graph is grounded in the ontology.

After the town is loaded, the graph must hold entities of every ontology class
(Character, Family, Event, Grudge, ...), each class node must be one Cognee itself
matched to the OWL file, and Mara and Bram must be joined by a family tie. The
tie is found by asking the ontology which relationship names are kinship: the
names come from data/hollowbrook_ontology.owl, the people from data/town_lore.md.

Run:  ../.venv/bin/python tests/test_ontology.py [--reuse]
--reuse reads the already-loaded test store: no load, no LLM call, no cost.

Without --reuse this test makes metered LLM calls and wipes the test store.
Under pytest it is skipped unless GRUDGE_LIVE_TESTS=1.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
STORE = REPO / ".cognee_test"
KIN = "kin_of"  # the ontology's family tie; its narrower ties are read from the OWL file
COUSINS = ("mara", "bram")

PROCESS = """
import json, sys
from collections import Counter
from grudge import memory, ontology
from cognee.context_global_variables import set_database_global_context_variables
from cognee.infrastructure.databases.graph import get_graph_engine
from cognee.modules.data.methods import get_datasets_by_name
from cognee.modules.users.methods import get_default_user

if sys.argv[1] != "reuse":
    memory.reset()
    memory.load_town()
    memory.flush()


async def read_graph():
    user = await get_default_user()
    datasets = await get_datasets_by_name([memory.DATASET], user.id)
    async with set_database_global_context_variables(datasets[0].id, datasets[0].owner_id):
        return await (await get_graph_engine()).get_graph_data()


nodes, edges = memory.run(read_graph())
props = dict(nodes)
vocabulary = ontology.load(memory.ONTOLOGY)
entity_edges = [
    (props[s]["name"], r, props[t]["name"])
    for s, t, r, _ in edges
    if props.get(s, {}).get("type") == props.get(t, {}).get("type") == "Entity"
]
print("RESULT " + json.dumps({
    "stored_types": Counter(str(node.get("type")) for _, node in nodes),
    "type_nodes": {
        str(node.get("name")): [bool(node.get("ontology_valid")), node.get("ontology_uri")]
        for _, node in nodes if node.get("type") == "EntityType"
    },
    "entities_per_type": Counter(
        str(props[t].get("name")) for s, t, r, _ in edges
        if r == ontology.IS_A and props.get(s, {}).get("type") == "Entity"
    ),
    "instances": ontology.instances(nodes, edges, vocabulary),
    "classes": {name: list(kind.parents) for name, kind in vocabulary.kinds.items()},
    "ties": sorted(name for name, tie in vocabulary.ties.items() if not tie.attribute),
    "kin_ties": sorted(vocabulary.within(sys.argv[2])),
    "entity_edges": entity_edges,
    "grudges": ontology.links(nodes, edges, vocabulary, "Grudge"),
}))
"""


def _read_graph(reuse: bool) -> dict:
    env = {**os.environ, "GRUDGE_STORE": str(STORE), "PYTHONPATH": str(REPO)}
    done = subprocess.run(
        [sys.executable, "-c", PROCESS, "reuse" if reuse else "fresh", KIN],
        cwd=REPO,
        env=env,
        capture_output=True,
        text=True,
        timeout=600,
    )
    results = [line for line in done.stdout.splitlines() if line.startswith("RESULT ")]
    assert done.returncode == 0 and results, f"process failed:\n{done.stderr[-3000:]}"
    return json.loads(results[-1].removeprefix("RESULT "))


def test_ontology() -> None:
    if os.environ.get("GRUDGE_LIVE_TESTS") != "1":
        import pytest

        pytest.skip("billed test: set GRUDGE_LIVE_TESTS=1 to run it")
    check_ontology()


def check_ontology(reuse: bool = False) -> None:
    graph = _read_graph(reuse)

    print("Stored nodes per type:")
    for name, count in sorted(graph["stored_types"].items(), key=lambda item: -item[1]):
        print(f"  {name:<14} {count}")
    print("Entities per extracted type (* = grounded in the ontology by Cognee):")
    for name, count in sorted(graph["entities_per_type"].items(), key=lambda item: -item[1]):
        grounded = graph["type_nodes"].get(name, [False])[0]
        print(f"  {name:<14} {count} {'*' if grounded else ''}")
    print("Entities per ontology class (narrower classes included):")
    for name, names in graph["instances"].items():
        print(f"  {name:<14} {len(names)}  {', '.join(names)}")

    in_ontology = [edge for edge in graph["entity_edges"] if edge[1] in graph["ties"]]
    print(
        f"Entity-to-entity edges named by the ontology: {len(in_ontology)} of "
        f"{len(graph['entity_edges'])}"
    )
    print("Grudges and their ontology ties:")
    for name, ties in graph["grudges"].items():
        print(f"  {name}: {json.dumps(ties)}")

    # 1. Every class the ontology declares has entities in the graph. A narrower
    #    class (Person) may be empty: its entities count for the class above it.
    for name, parents in graph["classes"].items():
        if not parents:
            assert graph["instances"][name], f"no entity in the graph is a {name}"

    # 2. The class nodes are the ones Cognee matched to the OWL file, not merely
    #    types the extractor happened to spell the same way.
    for name in graph["classes"]:
        grounded, uri = graph["type_nodes"].get(name.lower(), [False, None])
        if graph["instances"][name]:
            assert grounded and uri and uri.endswith("#" + name), f"{name} is not grounded: {uri}"

    # 3. Mara and Bram are joined by a family tie, whichever way the edge points.
    between = [edge for edge in graph["entity_edges"] if {edge[0], edge[2]} == set(COUSINS)]
    family = [edge for edge in between if edge[1] in graph["kin_ties"]]
    print(f"Edges between {COUSINS[0]} and {COUSINS[1]}: {between}")
    assert family, f"no family tie ({graph['kin_ties']}) between {COUSINS}: {between}"

    # 4. A grudge says who holds it and whom it is against.
    assert any(len(ties) >= 2 for ties in graph["grudges"].values()), (
        f"no Grudge is tied to both a holder and a target: {graph['grudges']}"
    )


if __name__ == "__main__":
    check_ontology(reuse="--reuse" in sys.argv[1:])
    print("PASS: the graph is grounded in the ontology and the family tie comes from the data.")
