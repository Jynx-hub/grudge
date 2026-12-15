"""The town's ontology: read from the OWL file, never written in code.

The OWL file names kinds of things (Character, Family, Event, Grudge, Custom) and
kinds of ties (cousin_of, rival_of, holds_grudge, caused_by, ...). It declares
no individuals: who is whose cousin still comes only from the data.

Cognee 1.6 uses an ontology file in one way only: it matches each extracted
entity's type against the class names and marks the matches as grounded. It
does not show the ontology to the extractor, and it never reads the properties'
domain and range. Left alone the extractor invents its own names ("rivals_with",
"close_friend_of"), never types anything as a Family or a Grudge, and keeps the
town's customs only when it happens to.
extraction_prompt() closes that gap: it renders the same file as the vocabulary
the extractor must use, so what the resolver grounds is what was extracted.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from rdflib import OWL, RDF, RDFS, Graph, URIRef

IS_A = "is_a"  # the edge Cognee writes from an entity to its type, and up subClassOf


def _local(uri: URIRef) -> str:
    return re.split(r"[#/]", str(uri))[-1]


def _snake(name: str) -> str:
    """holdsGrudgeAgainst -> holds_grudge_against: how a property is named on a stored edge."""
    return re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", name).lower()


@dataclass(frozen=True)
class Kind:
    """An ontology class."""

    name: str
    comment: str
    parents: tuple[str, ...]


@dataclass(frozen=True)
class Tie:
    """An ontology property, under the name its edges carry in the graph."""

    name: str
    comment: str
    domain: str
    range: str
    parents: tuple[str, ...]
    symmetric: bool
    attribute: bool  # a datatype property: a value on the node, not an edge


@dataclass(frozen=True)
class Vocabulary:
    kinds: dict[str, Kind]
    ties: dict[str, Tie]

    def within(self, tie: str) -> set[str]:
        """A tie and every narrower tie under it (kin_of -> cousin_of, sibling_of, ...)."""
        found = {tie}
        while True:
            more = {t.name for t in self.ties.values() if found.intersection(t.parents)} - found
            if not more:
                return found
            found |= more

    def between(self, domain: str, range_: str) -> set[str]:
        """The ties that run from one class to another, attributes excluded."""
        return {
            t.name
            for t in self.ties.values()
            if not t.attribute and t.domain == domain and t.range == range_
        }


@lru_cache
def load(path: Path) -> Vocabulary:
    graph = Graph().parse(str(path))

    def comment(subject: URIRef) -> str:
        return " ".join(str(graph.value(subject, RDFS.comment) or "").split())

    def named(subject: URIRef, predicate: URIRef) -> tuple[str, ...]:
        return tuple(sorted(_local(o) for o in graph.objects(subject, predicate) if isinstance(o, URIRef)))

    kinds = {}
    for subject in graph.subjects(RDF.type, OWL.Class):
        if isinstance(subject, URIRef):
            kinds[_local(subject)] = Kind(_local(subject), comment(subject), named(subject, RDFS.subClassOf))

    ties = {}
    for kind, attribute in ((OWL.ObjectProperty, False), (OWL.DatatypeProperty, True)):
        for subject in graph.subjects(RDF.type, kind):
            tie = Tie(
                name=_snake(_local(subject)),
                comment=comment(subject),
                domain="".join(named(subject, RDFS.domain)[:1]),
                range="".join(named(subject, RDFS.range)[:1]),
                parents=tuple(_snake(parent) for parent in named(subject, RDFS.subPropertyOf)),
                symmetric=(subject, RDF.type, OWL.SymmetricProperty) in graph,
                attribute=attribute,
            )
            ties[tie.name] = tie
    return Vocabulary(kinds, ties)


def _outline(items: dict, render) -> list[str]:
    """Indented lines, broader item first and its narrower ones beneath it."""
    lines = []

    def walk(name: str, depth: int) -> None:
        lines.append("  " * (depth + 1) + "- " + render(items[name]))
        for child in sorted(n for n, item in items.items() if name in item.parents):
            walk(child, depth + 1)

    for name in sorted(n for n, item in items.items() if not set(item.parents) & set(items)):
        walk(name, 0)
    return lines


def _vocabulary_rules(vocabulary: Vocabulary) -> str:
    def kind(k: Kind) -> str:
        return f"**{k.name}**: {k.comment}"

    def tie(t: Tie) -> str:
        arrow = "<->" if t.symmetric else "->"
        return f"`{t.name}` ({t.domain} {arrow} {t.range}): {t.comment}"

    edges = {n: t for n, t in vocabulary.ties.items() if not t.attribute}
    attributes = [t for t in vocabulary.ties.values() if t.attribute]
    lines = [
        "# Ontology",
        "The graph you build follows a fixed ontology. Where it disagrees with the rules above, the ontology wins.",
        "**Node types**: when an entity fits one of these classes, its type MUST be the class name, spelled exactly."
        " A class listed under another is a narrower kind of it.",
        *_outline(vocabulary.kinds, kind),
        "  - Anything that fits no class keeps a basic type, as described above.",
        "**Relationships**: when a relationship fits one of these, its relationship_name MUST be the name given,"
        " spelled exactly, between nodes of the types shown. Pick the narrowest one that fits."
        " `<->` holds both ways: write it once.",
        *_outline(edges, tie),
        "  - A relationship the ontology does not cover keeps a free snake_case name.",
    ]
    if attributes:
        lines += [
            "**Attributes**: state these in the description of the node they belong to, as `name: value`.",
            *(f"  - `{t.name}` ({t.domain}): {t.comment}" for t in sorted(attributes, key=lambda t: t.name)),
        ]
    lines.append(
        "Stay with the text: extract a node or relationship of the ontology only when the text"
        " states it or plainly implies it. Never write a relationship to say that something"
        " did not happen or is not known."
    )
    return "\n".join(lines)


@lru_cache
def extraction_prompt(path: Path) -> str:
    """Cognee's own graph prompt, followed by the ontology as the vocabulary to use.

    Passed to cognify as custom_prompt. A custom prompt replaces Cognee's default,
    so the default is rendered first and kept whole.
    """
    from cognee.infrastructure.llm.config import get_llm_config
    from cognee.infrastructure.llm.prompts import render_prompt

    prompt_path = Path(get_llm_config().graph_prompt_path)
    default = render_prompt(
        prompt_path.name,
        {"temporal_hints": []},
        base_directory=str(prompt_path.parent) if prompt_path.is_absolute() else None,
    )
    return f"{default.rstrip()}\n{_vocabulary_rules(load(path))}\n"


def instances(nodes: list, edges: list, vocabulary: Vocabulary) -> dict[str, list[str]]:
    """Class name -> names of the graph's entities of that class, narrower classes included.

    Takes the (nodes, edges) that Cognee's graph engine returns. An entity counts
    when its is_a chain reaches a type node that Cognee grounded in the ontology.
    """
    props = dict(nodes)
    parents: dict[str, set[str]] = {}
    for source, target, relationship, _ in edges:
        if relationship == IS_A:
            parents.setdefault(source, set()).add(target)
    by_key = {name.lower(): name for name in vocabulary.kinds}

    def classes(node_id: str, seen: frozenset = frozenset()) -> set[str]:
        node = props.get(node_id, {})
        found = set()
        if node.get("type") == "EntityType" and node.get("ontology_valid"):
            name = by_key.get(str(node.get("name", "")).lower())
            if name:
                found.add(name)
        for parent in parents.get(node_id, ()):
            if parent not in seen:
                found |= classes(parent, seen | {node_id})
        return found

    found: dict[str, list[str]] = {name: [] for name in vocabulary.kinds}
    for node_id, node in nodes:
        if node.get("type") == "Entity":
            for name in classes(node_id):
                found[name].append(str(node.get("name", "")))
    return {name: sorted(names) for name, names in found.items()}


def links(nodes: list, edges: list, vocabulary: Vocabulary, kind: str) -> dict[str, dict[str, list[str]]]:
    """For each entity of a class: its ontology ties, as tie name -> the names at the other end.

    For a Grudge this reads as who holds it, whom it is against and what caused it.
    """
    props = dict(nodes)
    wanted = set(instances(nodes, edges, vocabulary)[kind])
    found: dict[str, dict[str, list[str]]] = {name: {} for name in sorted(wanted)}
    for source, target, relationship, _ in edges:
        if relationship not in vocabulary.ties:
            continue
        ends = [str(props.get(node_id, {}).get("name", "")) for node_id in (source, target)]
        for own, other in (ends, ends[::-1]):
            if own in wanted and props.get(source, {}).get("type") == props.get(target, {}).get("type") == "Entity":
                found[own].setdefault(relationship, []).append(other)
    return found
