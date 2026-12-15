"""Grudge demo CLI: load | chronicle | insult <character> | react <character> | aldous "<question>" | reset.

Run from the repo root with the shared venv:
    ../.venv/bin/python scripts/demo_cli.py load
"""

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("load", help="load town lore and past events into the graph")
    commands.add_parser(
        "chronicle", help="reload only the build chronicle, replacing superseded checkpoint entries"
    )
    insult = commands.add_parser("insult", help="the player insults a character")
    insult.add_argument("character")
    react = commands.add_parser("react", help="ask how a character treats the player")
    react.add_argument("character")
    react.add_argument("action", nargs="*", help="what the player does (optional)")
    aldous = commands.add_parser("aldous", help="ask the Town Historian how the town was built")
    aldous.add_argument("question", nargs="+")
    commands.add_parser("reset", help="wipe this store")
    args = parser.parse_args()

    import grudge  # slow import (Cognee), so only after the arguments parse
    from grudge import memory

    started = time.perf_counter()
    try:
        if args.command == "load":
            events = memory.load_town()
            print(f"Loaded town lore and {events} past events into '{memory.DATASET}'.")
            print(f"Loaded the build chronicle into '{memory.CHRONICLE}'.")
        elif args.command == "chronicle":
            entries = memory.load_chronicle()
            print(f"The chronicle '{memory.CHRONICLE}' now holds what data/ holds: {entries} checkpoint entries.")
        elif args.command == "insult":
            who = args.character
            future = grudge.remember(
                who,
                f"The player insulted {who} and mocked {who}'s goods to their face, in front "
                f"of other customers. {who} felt humiliated and angry at the player.",
            )
            print(f"{who} witnessed the insult. Gossip is spreading in the background...")
            told = future.result()
            print(f"{who} told: {', '.join(told) or 'no one'}")
        elif args.command == "react":
            action = " ".join(args.action)
            decision = grudge.react(args.character, action) if action else grudge.react(args.character)
            print(decision.model_dump_json(indent=2))
        elif args.command == "aldous":
            print(grudge.ask_aldous(" ".join(args.question)).model_dump_json(indent=2))
        elif args.command == "reset":
            memory.reset()
            print(f"Wiped {memory.STORE}")
        grudge.flush()  # nothing may still be writing when the process exits
    except Exception as error:  # show the failure, not a Cognee stack trace
        print(f"{args.command} failed: {type(error).__name__}: {error}", file=sys.stderr)
        return 1
    print(f"({time.perf_counter() - started:.1f}s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
