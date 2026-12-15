# task.md: Sailxman's tasks for Grudge (Agentic AI Hackathon 2.0 SF)

**Read this first, agent.** You're helping Sailxman support the Grudge team. Steven owns all code in the repo and edits it only through his Claude Code session, because Entire tracks those sessions as checkpoints. **Do not edit, commit or push anything under the repo's source folders** (`grudge/`, `web/`, `scripts/`, `tests/`, `data/`). Put your output in `teammate/` files or hand it to Steven as text.

## Context
- Project: **Grudge**, Track 7 (Open Innovation). Hollowbrook is a tiny town whose characters remember what the player did and gossip about it, using a Cognee knowledge graph as memory. Insult Mara the baker, restart the app, and Bram the blacksmith (her cousin) charges double.
- Cognee as game mechanics: `remember` = a character witnesses something, `recall` = the character reacts (returns a structured Decision: price_multiplier, refuse, line, memories_used), `improve` = an apology softens a grudge, `forget` = an amnesia potion.
- Pitch: drop-in character memory for indie game devs, with zero hand-written reaction scripts.
- Repo: https://github.com/Jynx-hub/grudge (mirrored on Entire). Spec: `CLAUDE.md`. The problem statement is in `docs/`.
- Judging: Cognee depth 25%, technical execution 25%, real-world impact 20%, Entire 15%, demo 10%, Snyk security 5%.
- **Times (PT): submission deadline 4:30 PM; judging 4:45 PM; top 5 demo on stage 6 PM.**

## Tasks, in priority order

### 1. Snyk security, which is all ours (5%), due by 3:30 PM
- [ ] Sign up free at tinyurl.com/snykhackathon (with GitHub). In Snyk Settings, turn on **Snyk Code (SAST)**.
- [ ] Install the CLI (`brew install snyk-cli` or `npm i -g snyk`), then run `snyk auth`.
- [ ] Clone the repo. Once Steven says the backend has landed (around 1 PM), run `snyk test` (dependencies) and `snyk code test` (source code) in the repo root.
- [ ] Score it with https://github.com/javiergarza-snyk/app-security-score.
- [ ] Write `teammate/snyk-findings.md`: each finding with its severity, file and line, and the exact fix (version bump or code change). Send it to Steven. He applies the fixes through Claude so they're checkpointed. Rescan after the fixes and record before and after counts for the pitch.

### 2. Impact number (20%), due by 2:00 PM
Judges want a measurable, real-world impact claim.
- [ ] Find sourced numbers on how much NPC reaction or dialogue content games hand-write. Examples: total voiced or scripted lines in Skyrim, Baldur's Gate 3, Red Dead Redemption 2, or Starfield; writer or designer hours; indie team sizes; how players react to NPCs that forget them. Use only real sources with links. Never invent figures.
- [ ] Turn it into one or two pitch lines, e.g. "BG3 shipped N lines of hand-written reactions; Grudge generates reactions from memory with zero scripts."
- [ ] Write `teammate/impact.md` with the lines and their source links. Steven pastes the best one into `[IMPACT_NUMBER]` in the summary.

### 3. Demo owner (10%), rehearse from 3:30 to 4:15 PM
- [ ] Learn the 2:30 demo script (Steven will share `demo-script.md`). The key beats are: insult Mara, kill and restart the server, Bram charges double and cites Mara (the gossip path lights up), the player apologizes, then Aldous the historian explains a real Entire decision checkpoint.
- [ ] Play the "judge" who insults Mara. Time two full run-throughs.
- [ ] At about 3:45 PM, screen-record a clean backup run as `grudge-demo-backup.mov` in case live recall stalls on stage.

### 4. Pitch deck (optional), due by 4:15 PM
- [ ] Five slides: (1) the problem, NPCs forget you; (2) a demo GIF or screenshot; (3) how memory works: Cognee graph, per-character memory, the gossip path; (4) Entire, with the decision checkpoint and how the app explains its own development; (5) the indie-dev impact number and the `grudge.react()` SDK. Use a dark medieval look.

### 5. QA break-testing, around 2:30 PM
- [ ] Run the app (UI in `web/`, which also has a `?mock=1` mode) and try to break it: rapid actions, a restart before an insult finishes saving (~15s), an empty input, the amnesia potion, and an apology after a ban.
- [ ] Write `teammate/qa.md` with the steps to reproduce each bug, most severe first.

## Rules
- Never commit API keys or put them in prompts, because checkpoint transcripts are public.
- Don't mention any other company or startup names in submitted material. Keep it all about Grudge.
- Ask Steven before anything that changes the repo, GitHub settings or Entire settings.
