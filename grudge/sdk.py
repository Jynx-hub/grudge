"""Public Grudge SDK: remember what a character witnessed, ask how they react."""

from __future__ import annotations

from concurrent.futures import Future

from pydantic import BaseModel, Field

from grudge import memory
from cognee.infrastructure.llm.LLMGateway import LLMGateway

flush = memory.flush


class Decision(BaseModel):
    """How a character treats the player right now."""

    price_multiplier: float = Field(description="1.0 is the normal price; above 1 charges more")
    refuse: bool = Field(description="True if the character will not deal with the player")
    line: str = Field(description="What the character says to the player, in character")
    memories_used: list[str] = Field(description="The recalled facts that drove the decision")


# Holds no town facts on purpose: every name, tie and custom arrives in MEMORY.
_SYSTEM = """You are {character}, a character in the town of Hollowbrook, deciding how to treat the player right now.
MEMORY below was recalled from your own memory of the town. It is everything you know.

- Decide from MEMORY alone. Do not invent events, relationships or customs that are not in it.
- If MEMORY says nothing about the player's past behaviour, the player is a stranger to you: normal price, no refusal, and memories_used stays empty.
- price_multiplier: 1.0 is your normal price.
- line: one or two sentences you say to the player, in your own voice.
- memories_used: each fact from MEMORY that drove the decision, closely paraphrased, naming the people involved."""


def remember(witness: str, event: str) -> Future:
    """A character witnesses an event. Returns at once; gossip spreads in the background."""
    return memory.remember(witness, event)


def react(character: str, player_action: str = "The player walks up and asks to buy something.") -> Decision:
    """Decide how a character treats the player, from a runtime Cognee recall and nothing else."""
    recalled = memory.recall(
        character,
        f"The player approaches {character}: {player_action} "
        f"What does {character} know about the player's past behaviour, first-hand or "
        f"through gossip? Name everyone involved, how each is related to {character}, how "
        f"{character} feels about it, and what the town's customs say a person holding a "
        f"grudge does.",
    )
    return memory.run(
        LLMGateway.acreate_structured_output(
            text_input=f"MEMORY:\n{recalled or '(nothing recalled)'}\n\nPLAYER ACTION:\n{player_action}",
            system_prompt=_SYSTEM.format(character=character),
            response_model=Decision,
        )
    )
