"""Aldous's recalls through the official Cognee MCP server (cognee-mcp).

Aldous is the one character whose recall is not scoped to what he witnessed: he
reads the whole town dataset and the chronicle. That is what the stock server's
`recall` tool can do (datasets, search type, context only), so his memory goes
through it. Villagers stay on the SDK: their recalls filter by node set, which
the stock tool has no parameter for.

cognee-mcp runs as a stdio subprocess from its own venv (it pins the same cognee
as Grudge) and opens the same store, so both read one graph.
"""
from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from cognee import SearchType
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

from grudge import memory, safe_paths

SERVER = Path(
    os.environ.get("GRUDGE_COGNEE_MCP") or memory.REPO.parent / ".venv-cogneemcp" / "bin" / "cognee-mcp"
)


class RecallFailed(RuntimeError):
    """cognee-mcp's recall tool errored (e.g. the graph is locked by another process).
    Not MemoryNotReady: that means "nothing loaded", and Aldous would answer from nothing
    instead of falling back to the SDK."""


def server_command() -> str:
    """The cognee-mcp binary to run: SERVER resolved, and refused (ValueError) unless it
    is an existing file inside the workspace (this checkout or a venv next to it).
    GRUDGE_COGNEE_MCP comes from outside the code, and this path gets executed."""
    resolved = os.path.realpath(SERVER)
    root = os.path.realpath(safe_paths.WORKSPACE)
    if os.path.commonpath([root, resolved]) != root or resolved == root:
        raise ValueError(f"GRUDGE_COGNEE_MCP is {resolved}, which is outside {root}")
    if not os.path.isfile(resolved):
        raise ValueError(f"GRUDGE_COGNEE_MCP is {resolved}, which is not a file")
    return resolved


def available() -> bool:
    try:
        server_command()
    except ValueError:
        return False
    return True


@asynccontextmanager
async def session():
    """One cognee-mcp process on Grudge's store, for the length of one answer."""
    env = {
        **os.environ,
        "SYSTEM_ROOT_DIRECTORY": str(memory.STORE / "system"),
        "DATA_ROOT_DIRECTORY": str(memory.STORE / "data"),
        # Each recall in its own session, as memory._recall does: no answer
        # carried from one question into the next.
        "COGNEE_MCP_RECALL_FRESH_SESSION": "true",
    }
    params = StdioServerParameters(command=server_command(), args=["--transport", "stdio"], env=env)
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as client:
            await client.initialize()
            yield client


async def recall_context(
    client: ClientSession,
    question: str,
    dataset: str = memory.DATASET,
    query_type: SearchType = SearchType.GRAPH_COMPLETION,
) -> str:
    """The context the stock `recall` tool retrieves for a question, with no answer written."""
    result = await client.call_tool(
        "recall",
        {"query": question, "datasets": dataset, "search_type": query_type.name, "only_context": True},
    )
    text = "\n".join(part.text for part in result.content if getattr(part, "type", None) == "text")
    meta = (getattr(result.content[0], "meta", None) or {}).get("cognee/memory", {}) if result.content else {}
    if result.isError or text.startswith("Error:"):
        raise RecallFailed(text or "cognee-mcp recall failed")
    if meta.get("count") == 0:
        return ""
    return text
