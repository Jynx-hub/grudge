# Handoff: Sailaxman's teammate tasks for Grudge

**Written:** Dec 15, 2026, 2:47 PM PT. **Branch:** `snyk-report`. **Task list:** `task.md` on the `teammate` branch.

**Deadlines (PT):** Snyk by 3:30 PM · demo rehearsal 3:30–4:15 PM · pitch deck by 4:15 PM · **submission 4:30 PM** · judging 4:45 PM.

## Ground rules from `task.md`
- **Don't edit, commit or push anything in `grudge/`, `web/`, `scripts/`, `tests/` or `data/`.** Steven makes all code changes through his own Claude Code session, which Entire checkpoints. Put your work in `teammate/`, or send it to Steven as text.
- **Never put API keys or tokens in chat, prompts or commits.** Checkpoint transcripts are public.
- Don't name other companies or startups in submitted material.
- Ask Steven before changing the repo, GitHub settings or Entire settings.

## Status of each task
| # | Task | Status |
|---|---|---|
| 1 | Snyk security (5%) | Scans done and written up. **Not done:** the `app-security-score` run, and a rescan after Steven's fix. |
| 2 | Impact number (20%) | Done: `teammate/impact.md` on the `impact-qa` branch. Check with Sailaxman that Steven received it. |
| 3 | Demo owner (10%) | Not started: rehearse twice, and record `grudge-demo-backup.mov` around 3:45. |
| 4 | Pitch deck (optional) | Not started. |
| 5 | QA break-testing | Done in mock mode only: `teammate/qa.md` on the `impact-qa` branch. The potion bug is fixed on main (`b4649ce`). The real backend is untested. |

## What's in `teammate/`
| File | What it is |
|---|---|
| `impact.md`, `qa.md` | Moved to the `impact-qa` branch. |
| `snyk-findings.md` | A one-page Snyk summary for Steven. |
| `snyk-technical-report.md` | The full report: method, every finding, and whether Grudge actually runs the vulnerable code. |
| `snyk-raw/` | Raw Snyk outputs, with local paths replaced by `<repo>`. |

## Snyk: where things stand
| Commit | Snyk Code (our source) | Dependencies (`requirements.txt`) |
|---|---|---|
| `e9c4913` | 0 | 17 (2 Critical, 5 High, 9 Medium, 1 Low) |
| `f019955` | 2 Low | 17 (same) |
| `5a64660` (main at 2:40 PM) | 2 Low (same two) | not rerun; `requirements.txt` unchanged, so still 17 |
| `8d50fca` (main at 3:08 PM) | **6 Low** (2 above + 4 new in `grudge/purse.py`, `grudge/tuning.py`) | not rerun; `requirements.txt` unchanged, so still 17 |

- **The 2 Low findings:** path traversal in `scripts/serve_seed.py`, lines 74 (`copytree`) and 78 (`rmtree`), from commit `99ce5bd`. The fix is in §3.4 of the report, and **Steven applies it**.
- **The 17 dependency findings:** all come through `cognee` (and `mcp`). None has a fix that can be applied, so **don't change any pins.** The report's §5 has the analysis; most are in parts of those packages Grudge never runs.
- **Pitch wording:** until the fix lands and a rescan shows 0, say "2 low-severity findings in a local setup script". Never say "no vulnerabilities".

### Snyk steps left
1. **Rescan after Steven applies the `serve_seed.py` fix** (applied on `snyk-report`, Dec 15 ~3:00 PM PT; rescan from Sailaxman's Snyk login, since Snyk Code is off on the `jynx-hub` org):
   ```bash
   git checkout main && git pull
   snyk code test                       # expect 0; if still flagged, ignore those 2 lines in Snyk with the reason in the report
   ```
   Add the before and after counts to `teammate/snyk-findings.md` for the pitch.
   A dependency rescan is only needed if `requirements.txt` changes. It needs a venv with those packages installed (about 20 minutes): `snyk test --file=requirements.txt --package-manager=pip --command=<venv python>`.
2. **Run `app-security-score`** (https://github.com/javiergarza-snyk/app-security-score). It couldn't run on Sailaxman's PC, which has no Docker or WSL. It needs:
   - Docker Desktop, running (`docker info` works)
   - Node 20 or later
   - a Snyk **Personal Access Token** from https://app.snyk.io/account (Personal Access Tokens tab). This is not the `snyk auth` login.

   The repo is **private**, so give the tool a local clone path, not the URL:
   ```bash
   git clone https://github.com/javiergarza-snyk/app-security-score && cd app-security-score
   # Put the token in a file outside any repo, never in chat:
   #   ~/.secrets/snyk.env  containing  SNYK_TOKEN=<token>
   set -a; source ~/.secrets/snyk.env; set +a
   node cli.mjs /path/to/your/grudge/clone
   ```
   The tool copies the repo into throwaway Docker containers. The token is only available to the scan stage. Record the 0–10 score in `teammate/snyk-findings.md`.

## Running the app
- **The real backend** needs `../.venv` and `../.env` (the LLM key), which only Steven has. The demo machine is Steven's: an always-on server at `http://127.0.0.1:8000` via a LaunchAgent. **Use `http://localhost:8000/?mock=0` for the judged demo**, so the page never falls back to fake data.
- **Mock mode,** for practice on any machine:
  ```bash
  cd web && python3 -m http.server 8137
  # open http://127.0.0.1:8137/?mock=1
  ```
  In mock mode, replies are scripted, a reload wipes everything, and the amnesia potion works (it probably doesn't on the real backend).

## Demo rules (from QA)
1. Open the page with `?mock=0`.
2. After insulting Mara, **wait for `stored`** in the memory log before killing the server.
3. After restarting, **wait about 10 seconds** before the first action.
4. If the amnesia button isn't fixed, type to the character who should forget: "I pour Wenna's amnesia potion into your cup and you drink it."

## Pitch deck brief (if there's time)
Five slides in a dark medieval look:
1. NPCs forget you.
2. A demo GIF or screenshot.
3. How memory works: the Cognee graph, per-character memory, and gossip from Mara to her cousin Bram.
4. Entire: the decision checkpoint, and Aldous explaining how the town was built.
5. The impact number (`impact.md` on `impact-qa`) and the `grudge.react()` SDK.
