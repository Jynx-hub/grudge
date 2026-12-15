"""The town's memory answers over MCP.

Starts grudge/mcp_server.py on stdio, the way an MCP client such as Claude Code
does, and talks to it with the MCP client SDK. It lists the tools, reads the
town's graph, asks one of the characters the graph names what they know, then
asks Aldous how the town was built and checks the checkpoint he cites.
The character's name comes out of town_graph, not out of this file.

Run:  ../.venv/bin/python tests/test_mcp.py [--reuse]
--reuse means the store already holds the town, so the ~65 s load is skipped.
GRUDGE_STORE picks another loaded store (default .cognee_test).

Metered: one scoped recall and one chronicle recall with --reuse, plus a town
load without it. Under pytest it is skipped unless GRUDGE_LIVE_TESTS=1.
"""

import asyncio
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import REPO, STORE, reuse_flag, run

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

TOOLS = {"recall_town", "remember_event", "ask_aldous", "town_graph"}
STORE = Path(os.environ.get("GRUDGE_STORE") or STORE).resolve()
CHECKPOINT_ID = "01M9XRD20RT84STP6ZDRRKS62H"  # the entry in data/checkpoint_*.md
SUPERSEDED_ID = "01M9XM27TYCTW1GG7N7MKY78JA"  # the entry it replaced; no longer in data/
ALDOUS_QUESTION = "How was this town built? Why does each villager only know what they saw?"

LOAD = """
import os
import grudge
from grudge import memory
memory.reset()
events = memory.load_town()
grudge.flush()
print("RESULT " + __import__("json").dumps({"pid": os.getpid(), "events": events}))
"""


def _text(result) -> str:
    return "\n".join(text for block in result.content if (text := getattr(block, "text", None)))


async def _call(session: ClientSession, tool: str, arguments: dict) -> dict:
    started = time.perf_counter()
    result = await session.call_tool(tool, arguments)
    print(f"\n{tool}({json.dumps(arguments)}) took {time.perf_counter() - started:.1f}s")
    print(_text(result)[:1500])
    assert not result.isError, f"{tool} failed: {_text(result)}"
    return json.loads(_text(result))


async def _check() -> None:
    server = StdioServerParameters(
        command=sys.executable,
        args=["-m", "grudge.mcp_server"],
        cwd=REPO,
        env={**os.environ, "GRUDGE_STORE": str(STORE), "PYTHONPATH": str(REPO)},
    )
    started = time.perf_counter()
    async with stdio_client(server) as (read, write), ClientSession(read, write) as session:
        await session.initialize()
        tools = {tool.name for tool in (await session.list_tools()).tools}
        print(f"server up in {time.perf_counter() - started:.1f}s on {STORE.name}; tools: {sorted(tools)}")
        assert TOOLS <= tools, f"missing tools: {TOOLS - tools}"

        # Free: the graph itself, straight from Cognee's graph engine.
        graph = await _call(session, "town_graph", {})
        assert graph["characters"], "the graph must hold characters"
        assert graph["relationships"], "the graph must hold relationships between entities"

        # Free: a name the graph does not hold is turned away before any LLM call.
        stranger = await session.call_tool(
            "recall_town", {"question": "Who are you?", "character": "Nobody-by-that-name"}
        )
        print(f"\nunknown character -> {_text(stranger)}")
        assert stranger.isError, "a character the graph does not hold must be refused"

        # Metered: one recall, scoped to a character the graph itself named.
        who = graph["characters"][0]
        reply = await _call(
            session,
            "recall_town",
            {"question": f"Who is {who}, and who in town is {who} tied to?", "character": who},
        )
        assert reply["answer"].strip(), "the recall must answer"
        assert reply["asked"] == who, f"the recall must be scoped to {who}: {reply['asked']}"
        assert len(reply["node_sets"]) == 2, f"lore plus {who}'s own node set: {reply['node_sets']}"

        # Metered: Aldous answers from the chronicle and cites the checkpoint he read it in.
        told = await _call(session, "ask_aldous", {"question": ALDOUS_QUESTION})
        assert told["checkpoint_id"] == CHECKPOINT_ID, f"wrong checkpoint: {told['checkpoint_id']!r}"
        assert CHECKPOINT_ID in told["answer"], "Aldous must cite the checkpoint ID in his answer"
        assert SUPERSEDED_ID not in json.dumps(told), "Aldous must not cite the superseded checkpoint"
        assert told["sources"], "Aldous must name his sources"


def test_mcp(reuse: bool = False) -> None:
    if "PYTEST_CURRENT_TEST" in os.environ and os.environ.get("GRUDGE_LIVE_TESTS") != "1":
        import pytest

        pytest.skip("billed test: set GRUDGE_LIVE_TESTS=1 to run it")
    if not reuse:
        loaded = run(LOAD, store=STORE)
        print(f"setup (pid {loaded['pid']}): town loaded with {loaded['events']} past events")
    asyncio.run(_check())


if __name__ == "__main__":
    test_mcp(reuse=reuse_flag())
    print(
        "\nPASS: an MCP client listed the tools, read the graph, recalled a character's memory "
        "and heard Aldous cite the current checkpoint."
    )
