"""Dev-facing tuning for a Grudge world: how hard a grudge hits, how far gossip travels.

A Tuning is never read by react(). It renders to a "## Gossip rules" section:
the same plain-language customs the lore file already carries, which every
character recalls from the graph before deciding. This module validates, saves
and renders; memory.publish_rules() puts the rendered section into the graph,
and only then does the game change.

Pure Python: no Cognee call, no LLM call.
"""

from __future__ import annotations

import json
import math
import os
import threading
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, ValidationError

from grudge import safe_paths

REPO = Path(__file__).resolve().parent.parent
FILE = safe_paths.confine(os.environ.get("GRUDGE_TUNING") or REPO / ".grudge_tuning.json", "GRUDGE_TUNING")
SECTION = "Gossip rules"  # the lore section a Tuning rewrites
_saving = threading.Lock()  # the API saves from a thread pool, one knob move after another

Share = Annotated[float, Field(ge=0.0, le=1.0)]
# Both end up inside the rendered rules, so neither may carry markup or a line break.
Name = Annotated[str, StringConstraints(pattern=r"^[^\W\d_][\w' -]{0,59}$")]
TieLabel = Annotated[str, StringConstraints(pattern=r"^[A-Za-z][A-Za-z_ ]{0,39}$")]


class GrudgeStrength(BaseModel):
    """What a grudge does to the offender, and what buys it back."""

    price_markup: float = Field(2.0, ge=1.0, le=5.0, description="Price multiplier under a grudge")
    refuse_after: int = Field(3, ge=0, le=5, description="Offences before a refusal; 0 never refuses")
    apology_relief: Share = Field(0.5, description="Share of a grudge an apology takes away")
    favor_relief: Share = Field(0.35, description="Share of a grudge a favor takes away")
    temperament: dict[Name, Annotated[float, Field(ge=-1.0, le=1.0)]] = Field(
        default_factory=dict, description="Per character: -1 forgiving, 0 like most, 1 vindictive"
    )


class GossipSpread(BaseModel):
    """How far and how reliably word travels."""

    hops: int = Field(1, ge=1, le=3, description="How many times an event is passed on")
    pass_on_chance: Share = Field(1.0, description="How often a witness tells anyone")
    carried_by: list[TieLabel] = Field(
        default_factory=list,
        max_length=12,
        description="Graph ties that carry gossip; empty keeps 'close friends and family'",
    )


class ReactionRate(BaseModel):
    """How often a witness holds on to each kind of action, 0 to 1."""

    insult: Share = 1.0
    apologize: Share = 1.0
    favor: Share = 1.0
    other: Share = 0.3


class Smarts(BaseModel):
    """How much a character brings to bear when deciding."""

    memory_depth: int = Field(3, ge=1, le=10, description="Remembered events weighed per decision")
    connects_dots: bool = Field(False, description="Repeat offences add up; a family takes it together")


class Tuning(BaseModel):
    difficulty: Literal["forgiving", "normal", "ruthless", "custom"] = "normal"
    grudge: GrudgeStrength = Field(default_factory=GrudgeStrength)
    gossip: GossipSpread = Field(default_factory=GossipSpread)
    reaction_rate: ReactionRate = Field(default_factory=ReactionRate)
    smarts: Smarts = Field(default_factory=Smarts)


# "normal" restates the customs Hollowbrook's lore already holds.
PRESETS: dict[str, Tuning] = {
    "forgiving": Tuning(
        difficulty="forgiving",
        grudge=GrudgeStrength(price_markup=1.25, refuse_after=0, apology_relief=1.0, favor_relief=0.75),
        gossip=GossipSpread(hops=1, pass_on_chance=0.5),
        reaction_rate=ReactionRate(insult=0.6, other=0.1),
        smarts=Smarts(memory_depth=2),
    ),
    "normal": Tuning(),
    "ruthless": Tuning(
        difficulty="ruthless",
        grudge=GrudgeStrength(price_markup=3.0, refuse_after=1, apology_relief=0.2, favor_relief=0.15),
        gossip=GossipSpread(hops=2, pass_on_chance=1.0),
        reaction_rate=ReactionRate(apologize=0.5, favor=0.7, other=0.8),
        smarts=Smarts(memory_depth=8, connects_dots=True),
    ),
}


def normalize(tuning: Tuning) -> Tuning:
    """Name the preset the knobs match, or "custom" once any of them was moved."""
    knobs = tuning.model_dump(exclude={"difficulty"})
    for name, preset in PRESETS.items():
        if preset.model_dump(exclude={"difficulty"}) == knobs:
            return tuning.model_copy(update={"difficulty": name})
    return tuning.model_copy(update={"difficulty": "custom"})


def load(path: Path | None = None) -> Tuning:
    """The saved tuning, or "normal" when nothing valid has been saved."""
    try:
        return normalize(Tuning.model_validate_json((path or FILE).read_text(encoding="utf-8")))
    except (OSError, ValidationError):
        return PRESETS["normal"]


def save(tuning: Tuning, path: Path | None = None) -> Tuning:
    """Write the tuning next to the project and return it as stored."""
    path = path or FILE
    stored = normalize(tuning)
    partial = path.with_name(path.name + ".part")
    with _saving:
        partial.write_text(json.dumps(stored.model_dump(), indent=2) + "\n", encoding="utf-8")
        partial.replace(path)
    return stored


def _number(value: float) -> str:
    return f"{value:g}"


def _often(share: float) -> str:
    """A share as lore would say it: "always", "about 6 times in 10", "never"."""
    tenths = math.floor(share * 10 + 0.5)  # halves up, as the page's own labels round
    if tenths >= 10:
        return "always"
    if tenths <= 0:
        return "never"
    return f"about {tenths} times in 10"


def _relief(what: str, share: float) -> str:
    percent = round(share * 100)
    if percent >= 100:
        return f"{what} clears a grudge completely"
    if percent <= 0:
        return f"{what} does not soften a grudge"
    return f"{what} takes away about {percent}% of a grudge"


def _held(action: str, share: float) -> str:
    if share >= 0.95:
        return f"A character always holds on to {action}."
    if share <= 0.05:
        return f"A character never holds on to {action}."
    return f"A character holds on to {action} {_often(share)}; the rest of the time they shrug it off."


def render_rules(tuning: Tuning) -> str:
    """The tuning as the lore's "## Gossip rules" section: what the characters would recall.

    Covers what the knobs cover. Customs that belong to one world (Hollowbrook's
    amnesia potion) are not restated here.
    """
    grudge, gossip, rate, smarts = tuning.grudge, tuning.gossip, tuning.reaction_rate, tuning.smarts
    ties = [label.replace("_", " ").strip() for label in gossip.carried_by]
    listeners = "anyone they are tied to as " + ", ".join(ties) if ties else "close friends and family"

    lines = [
        "When a character witnesses an event, they remember it.",
        _held("an insult", rate.insult),
        _held("an apology", rate.apologize),
        _held("a favor", rate.favor),
        _held("small talk and other minor things the player does", rate.other),
    ]

    told = f"Characters tell {listeners} what they witnessed"
    if gossip.pass_on_chance >= 0.95:
        lines.append(f"{told}, so a grudge can reach someone who was never there.")
    elif gossip.pass_on_chance <= 0.05:
        lines.append("Characters keep what they witnessed to themselves: nobody is told.")
    else:
        lines.append(f"{told} {_often(gossip.pass_on_chance)}, so a grudge can reach someone who was never there.")
    if gossip.pass_on_chance > 0.05:
        if gossip.hops == 1:
            lines.append("Word stops there: someone who was only told does not pass it on.")
        else:
            times = "once more" if gossip.hops == 2 else "twice more"
            lines.append(f"Whoever is told passes it on {times}, each to their own {listeners}.")

    if grudge.price_markup > 1.0:
        price = f"charges the offender {_number(grudge.price_markup)} times the normal price"
    else:
        price = "does not change their prices"
    if grudge.refuse_after == 0:
        refusal = "They never refuse to sell."
    elif grudge.refuse_after == 1:
        refusal = "After a single offence they refuse to sell and ban the offender."
    else:
        refusal = f"After {grudge.refuse_after} offences they refuse to sell and ban the offender."
    lines.append(f"A character who holds a grudge {price}. {refusal}")

    lines.append(f"{_relief('An apology', grudge.apology_relief)}; {_relief('a favor', grudge.favor_relief)}.")

    events = "the last thing" if smarts.memory_depth == 1 else f"the last {smarts.memory_depth} things"
    lines.append(f"When deciding how to treat someone, a character weighs {events} they know that person did.")
    if smarts.connects_dots:
        lines.append(
            "Repeated offences add up, and a wrong done to one member of a family counts "
            "with the whole family."
        )

    for name, lean in grudge.temperament.items():
        if lean >= 0.34:
            lines.append(f"{name} is vindictive: their grudges hit harder and soften more slowly than most.")
        elif lean <= -0.34:
            lines.append(f"{name} is forgiving: their grudges are milder and soften faster than most.")

    return f"## {SECTION}\n\n" + "\n".join(f"- {line}" for line in lines) + "\n"
