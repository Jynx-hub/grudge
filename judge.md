# judge.md: how Grudge gets judged

Everything the hackathon asks for, in one place, with what Grudge has to show for each item.
Source of truth: [`docs/official-problem-statement.pdf`](docs/official-problem-statement.pdf). If this file and the PDF disagree, the PDF wins.

**How to use it.** Walk it top to bottom before submitting. Section 1 is pass/fail, so one miss means no judging at all. Section 2 is where the points are. A coding agent can be asked to "judge the repo against judge.md": the procedure is in section 8. Tick a box only after the proof in its row has actually been run.

## 0. Event facts

- **Event:** Agentic AI Hackathon 2.0, Tuesday Dec 15, 2026, AWS Builder Loft, 525 Market St, San Francisco.
- **Theme:** Agents With Memory, Powered by Cognee and Entire.
- **Our track:** 7, Open Innovation. Bottleneck: "any workflow where an agent fails because it forgets context." Build: "Cognee as the long-term memory for your own original agent." Entire: "the more your product uses its session data, the better."
- **Problem statement in one line:** pick one task that gets easier when the agent remembers something from last time, give it two small sources, recall with Cognee, and in the demo start fresh and show one answer or action that depends on what it learned earlier.

## 1. Mandatory requirements (all five, or no judging)

| # | Requirement (from the PDF) | What Grudge shows | Proof to run | Done |
|---|---|---|---|---|
| 1 | **Two small sources in Cognee.** At least two distinct sources, small, sample data. | `data/town_lore.md` and `data/witnessed_events.md`, loaded as separate datasets. | Load script prints both file names; the graph has nodes from each. | [ ] |
| 2 | **Runtime recall.** The agent calls Cognee (`recall`/`search`, SDK, API server or MCP) while it runs. Pre-computed, hard-coded answers do not count. | Every `grudge.react()` calls Cognee recall. `Decision.memories_used` lists what came back. | Grep the code for a price, a refusal or a family tie written in code or prompts: there must be none. Watch a recall happen in the server log during a reaction. | [ ] |
| 3 | **Memory across a fresh start.** Restart the app or start a fresh conversation and show an answer or action that depends on earlier learning. Memory in the context window does not count. | Insult Mara, kill the server, restart, Bram charges double. | The restart-persistence test (build step 4), then the same thing live. | [ ] |
| 4 | **Built with Entire, with one decision checkpoint.** Repo on Entire, `entire enable` run **before the first coding-agent change**, checkpoints pushed with the code. In the demo, open one checkpoint and show what we tried, what we learned, and how that changed the project. | One real decision with its checkpoint ID written down. | `entire status` shows a tracked session. `entire checkpoint list` shows checkpoints. `entire checkpoint explain <id>` tells the decision story. | [ ] |
| 5 | **Load-bearing integration.** Memory is central. If the app works the same with Cognee removed, it is disqualified. | With Cognee off, shopkeepers have nothing to go on: no grudges, no family ties, no price changes. | Run once with Cognee disabled and show the reactions go flat. | [ ] |

## 2. Judging criteria (the score)

Judges score five weighted criteria plus security. "Projects where memory feels bolted on will be scored down."

| Criterion | Weight | What judges look for | Grudge's evidence | Where we are weak |
|---|---|---|---|---|
| Depth of Cognee integration | 25% | Graph memory that is load-bearing, recalled at runtime, persistent across sessions. | All four operations are game mechanics: remember (witness), recall (react), improve (apology), forget (potion). The cousin link is a graph hop, not a lookup. | If recall hedges or returns the lore text without the family hop, the whole pitch fails. Write events explicitly. |
| Technical execution | 25% | A working demo, clean architecture, sensible error handling. | Small SDK (`grudge/sdk.py`), FastAPI backend, structured `Decision`, cognify in the background. | A reaction takes about 5 s and remember about 15 s. A Cognee error or timeout must give a clear message, not a crash or a made-up reaction. |
| Real-world impact | 20% | A real bottleneck solved, a clear user, **measurable time saved**. | User: indie game devs who hand-script every NPC reaction. | We have no number yet. Needs one concrete measure, for example reaction scripts not written for 6 characters across N events. |
| Use of Entire | 15% | A clear decision story from a real checkpoint: tried, learned, changed. Extra credit for giving the checkpoint to the app or using a Trail. | Aldous answers "how was this town built?" from a checkpoint loaded into Cognee. | Needs Entire enabled and a decision worth telling. Note the checkpoint ID the moment a real decision happens. |
| Demo and storytelling | 10% | A clear before-and-after, visible memory, a tight live demo. | Before: Bram sells at base price. After: insult Mara, restart, Bram doubles it. The gossip panel lights Mara → cousin → Bram. | Slow calls on stage. Pre-load the graph (about 65 s) and show a "thinking…" beat. |
| Security | 5% | Code free of vulnerabilities. Judges can score the repo with `github.com/javiergarza-snyk/app-security-score`. | Snyk scan and fixes (build step 7). | Not started. Cheap points, do not skip. |

## 3. Bonus criteria (extra points)

| Bonus | What it asks | Grudge | Done |
|---|---|---|---|
| App explains its own development | Checkpoint excerpt plus its ID loaded into Cognee, so the app answers a question about how it was built. | Aldous the Town Historian. Planned. | [ ] |
| Memory that learns | `improve` or a feedback loop makes the graph better during the demo. | An apology or favor softens a grudge. Planned. | [ ] |
| Cognee MCP server | The agent reads and writes memory through the Cognee MCP server, not only the Python SDK. | `grudge/mcp_server.py`: Grudge's own MCP server (stdio) over the same Cognee graph, with `recall_town`, `remember_event`, `ask_aldous` and `town_graph`. Registered in `.mcp.json`. It is not the official `cognee-mcp` package: that one has no per-character scoping. Proof: `tests/test_mcp.py`. | [ ] |
| Ontology grounding | A domain ontology so the graph uses our entities and relations. | `data/hollowbrook_ontology.owl` (Character, Family, Event, Grudge, Town, Custom and their ties) grounds every cognify and is rendered into the extraction prompt. Proof: `tests/test_ontology.py`. On the `ontology` branch, not merged yet. | [x] |
| Multi-agent shared memory | Two or more agents on one graph, isolated where it matters. | Each character is an agent on one shared graph, scoped to what it witnessed or was told. Planned. | [ ] |
| Agent actions, not just answers | The agent takes real actions based on what it recalls. | Changing a price, refusing a sale and banning the player are in-game actions. The PDF's examples are external ones (a ticket, a PR, a message), so this may not count. | [ ] |
| Entire Trails and review agents | Open a Trail with review agents configured and act on at least one finding. | Not planned. | [ ] |
| Visible memory | The UI shows the graph or the memory behind an answer. | Gossip graph panel plus `memories_used` under each reaction. Planned. | [ ] |
| Secure the app | Scan with Snyk and fix what it finds. | Build step 7. Planned. | [ ] |

## 4. What to submit by 4:30 PM PST

- [ ] **Working prototype:** a live URL or a local demo ready to present.
- [ ] **Source code:** public GitHub repo, mirrored on Entire, checkpoints pushed, sample data only.
- [ ] **Project summary:** the problem solved, the track, the data sources and Cognee datasets, how the agent uses memory at runtime, how we used Entire, and which bonus criteria we implemented.
- [ ] **Checkpoint highlight:** the ID of the decision checkpoint from the demo, so judges can run `entire checkpoint explain` on it.
- [ ] **Pitch deck or demo video:** optional, recommended if we reach the Top 5.

## 5. The demo, checked against what judges want to see

1. **Before.** Buy from Bram at base price. Nothing remembered yet.
2. **The event.** Insult Mara's bread. Mara remembers it and tells Bram and Oswin.
3. **Fresh start.** Kill the server on screen and restart it. This is the moment the PDF says judges look for.
4. **After.** Bram charges double. The panel shows the path Mara → cousin → Bram and the memories used.
5. **Learning.** Apologize and the grudge softens (improve). Or buy Wenna's potion and it is gone (forget).
6. **Entire.** Open the decision checkpoint: what we tried, what we learned, what changed.
7. **Stretch.** Ask Aldous how the town was built. He answers from that same checkpoint.

## 6. Schedule (PST)

| Time | What happens |
|---|---|
| 10:30 AM | Hacking begins |
| 1:00 PM | Lunch and mentor office hours |
| **4:30 PM** | **Submission deadline** |
| 4:45 PM | Judging rounds at team tables |
| 6:00 PM | Top 5 finalist demos on stage |
| 6:45 PM | Winners announced |
| 7:00 PM | Event ends |

## 7. Rules that are easy to forget

- **Entire setup order (PDF, "Connect your repo to Entire"):** install the Entire GitHub App on the repo, `entire login`, `entire repo mirror add`, `entire repo clone gh/<owner>/<repo>`, then `entire enable` inside that clone, then `entire status` to confirm the session is tracked.
- **Checkpoint into Cognee:** save the excerpt as `data/checkpoint_<id>.md` with the checkpoint ID on the first line, then rerun the load step.
- **One dataset per memory domain** (for example `lore`, `events`, `checkpoints`), so an answer can show which source it came from.
- **Commit small and often.** Each commit of tracked agent work gets its own checkpoint.
- **The repo is public and checkpoints include prompts and transcripts.** Run `entire checkpoint explain <id> --full` and read what it captured before pushing. Sample data only. Never commit `.env`.

## 8. Procedure for an agent asked to judge this repo

1. Read this file and the PDF. Do not score from memory.
2. For each row in section 1, run the proof and record pass or fail with the command output. Any fail means the verdict is "not eligible", whatever the score.
3. For each row in section 2, give a score from 0 to 10 with one sentence of evidence from the code or a run, then multiply by the weight for a total out of 100.
4. List each bonus in section 3 as shown, partly shown or absent.
5. Check off section 4.
6. Finish with the three changes that would add the most points in the time left before 4:30 PM.

Score only what was observed running. Planned work counts as zero.
