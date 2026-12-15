"""Aldous the Town Historian: the town explains how it was built.

His only source is the "chronicle" dataset, the Entire checkpoints loaded by
memory.load_chronicle(). One Cognee recall scoped to that dataset returns what
he says, the checkpoint he read it in, and the sources that entry names.
"""

from __future__ import annotations

from pydantic import BaseModel, Field

from grudge import memory
import cognee
from cognee import SearchType
from cognee.exceptions import CogneeValidationError
from cognee.modules.data.exceptions import DatasetNotFoundError

_EMPTY = "The chronicle is empty. Load it first: scripts/demo_cli.py load"


class ChronicleAnswer(BaseModel):
    """What Aldous answers, and where in the chronicle it comes from."""

    answer: str = Field(description="What Aldous says, in his own voice, citing the checkpoint ID")
    checkpoint_id: str = Field(
        description="The checkpoint ID of the chronicle entry the answer comes from, copied "
        "exactly and nothing else. Empty if the chronicle gives none."
    )
    sources: list[str] = Field(
        description="Each source the chronicle entry names for itself, copied exactly: "
        "its file, its commit and its repository"
    )


# Holds no build facts on purpose: every decision, reason, ID and source
# arrives in the context Cognee recalls from the chronicle.
_SYSTEM = """You are Aldous, the old Town Historian of Hollowbrook, answering a visitor from your chronicle.
The context you are given was recalled from that chronicle. It is everything you know about how the town was built.

- Answer from the chronicle alone. Do not invent decisions, reasons, alternatives or sources that are not in it. If the chronicle does not answer the question, say so plainly.
- answer: three to five sentences in the first person, an old historian reading to a visitor from his own chronicle.
- Name the decision the way the chronicle names it, word for word, before you explain it. Then say what the builders decided, what they turned down and why, in the chronicle's own terms, so a builder would recognise them.
- Cite your source inside the answer: name the checkpoint ID of the entry you are reading from, copied character for character.
- checkpoint_id: that same checkpoint ID and nothing else. Leave it empty if the chronicle gives none.
- sources: each source the entry names for itself, copied exactly."""


async def _recall(question: str) -> list:
    # Hybrid, not graph-only: the entry's own passages reach the answer, so an
    # ID is quoted from the text instead of rebuilt from entity names.
    return await cognee.recall(
        question,
        query_type=SearchType.HYBRID_COMPLETION,
        datasets=[memory.CHRONICLE],
        node_name=[memory.CHRONICLE],
        system_prompt=_SYSTEM,
        response_model=ChronicleAnswer,
    )


def ask_aldous(question: str) -> ChronicleAnswer:
    """Ask Aldous how the town was built. Answers only from the chronicle recall."""
    try:
        results = memory.run(_recall(question))
    except DatasetNotFoundError as error:
        raise LookupError(_EMPTY) from error
    except CogneeValidationError as error:  # a store with no database yet
        if getattr(error, "name", None) != "RecallPreconditionError":
            raise
        raise LookupError(_EMPTY) from error
    for result in results:
        if structured := getattr(result, "structured", None):
            reply = ChronicleAnswer.model_validate(structured)
            if reply.checkpoint_id and reply.checkpoint_id not in reply.answer:
                reply.answer += f" (Chronicle entry: checkpoint {reply.checkpoint_id}.)"
            return reply
    # No answer: Cognee returned nothing, or only its own marker (graph still building).
    detail = " ".join(text for r in results if (text := getattr(r, "text", None)))
    raise LookupError(detail or _EMPTY)
