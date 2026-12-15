# Snyk findings (main at 8d50fca, rescanned Dec 15 about 3:08 PM PT)

## Summary
| Scan | e9c4913 (2:15 PM) | f019955 (2:20 PM) | **8d50fca (3:08 PM, latest main)** |
|---|---|---|---|
| Snyk Code (our source) | 0 issues | 2 Low | **6 Low** |
| Dependencies (`requirements.txt`, 174 packages) | 17 issues | 17 issues | **17 issues**: 2 critical, 5 high, 9 medium, 1 low. `requirements.txt` hasn't changed, so this wasn't rerun. |

All 6 code findings are the same rule: **Path Traversal (`python/PT`), Low.** None is High or Medium.

## New at 8d50fca: environment variables used as file paths
These came in with the Dev Console and shop wares work (`grudge/purse.py`, `grudge/tuning.py`).

| Severity | File and line | What Snyk flags |
|---|---|---|
| Low | `grudge/purse.py:16` | `GRUDGE_PURSE` env var → `pathlib.Path` |
| Low | `grudge/purse.py:37` | the same path → `replace` (file write) |
| Low | `grudge/tuning.py:24` | `GRUDGE_TUNING` env var → `pathlib.Path` |
| Low | `grudge/tuning.py:126` | the same path → `replace` (file write) |

**Real risk: very low.** Only whoever starts the server can set these paths. The API never takes a path from a request: `PUT` on tuning saves to the fixed `FILE`, the same pattern as the existing `GRUDGE_STORE`. An attacker who could set the server's environment variables would already control the machine.

**Fix options (Steven applies through Claude):**
- **Simplest:** if the override isn't needed for the demo, drop the env var and always use `REPO / ".grudge_purse.json"` and `REPO / ".grudge_tuning.json"`.
- **Or confine the paths:**
  ```python
  FILE = Path(os.environ.get("GRUDGE_PURSE") or REPO / ".grudge_purse.json").resolve()
  if not FILE.is_relative_to(REPO.parent):
      raise RuntimeError(f"GRUDGE_PURSE must be inside {REPO.parent}")
  ```
  Do the same for `GRUDGE_TUNING`.
- **Or ignore them in Snyk** with the reason: "Path comes only from the operator's environment, never from a request."

## Fixed on snyk-report (f1c3cc9), open since f019955: `scripts/serve_seed.py`
| Severity | Line | Issue |
|---|---|---|
| Low | 74 | Path Traversal: a command-line path flows into `shutil.copytree` |
| Low | 78 | Path Traversal: a command-line path flows into `shutil.rmtree` |

**Real risk: very low.** It's a local setup script, and the person who runs it types both paths. Still, `rmtree` on a mistyped target could delete the wrong folder.

**Suggested fix (Steven applies it through Claude):** in `__main__`, after the paths are resolved, refuse any path outside the folder the repo sits in:

```python
root = Path(__file__).resolve().parents[2]  # the folder holding the repo, ../.venv and ../grudge-live
for path in (source, target):
    if not path.is_relative_to(root):
        sys.exit(f"serve: {path} is outside {root}; refusing")
```

**Applied** on branch `snyk-report` (Dec 15, ~3:00 PM PT), as written above. Tested locally: a path outside the folder is refused with nothing created, and a seed inside it still works. **Rescan still to do:** Snyk Code is not enabled on the `jynx-hub` org, so run it from Sailaxman's login (`snyk code test`; expect 4, the `purse.py` and `tuning.py` findings, until those are fixed too).

Then rescan. If Snyk still flags the lines, ignore them with this reason: "Local operator-run CLI; paths limited to the project folder."

All 17 are in packages pulled in by `cognee==1.6.13` (httpx is also used by `mcp`). None is in a package we wrote.

## Fixes
**No safe version bump is available right now.** Snyk lists no fixed version for 16 of the 17. The exception:

| Severity | Package | Issue | Listed fix | Why not to apply it |
|---|---|---|---|---|
| Medium | gunicorn 23.0.0 | HTTP Request Smuggling | 27.0.0 | cognee requires `gunicorn<24`, so the install would conflict |

**Recommendation: change no code or pins before the deadline.** `server.py` is run with uvicorn (`make run` per the README), so we don't appear to serve through gunicorn.

## All findings
| Severity | Package | Issue | Snyk ID |
|---|---|---|---|
| Critical | orjson 3.13.0 | Out-of-bounds Write | SNYK-PYTHON-ORJSON-24169316 |
| Critical | orjson 3.13.0 | Heap-based Buffer Overflow | SNYK-PYTHON-ORJSON-24223713 |
| High | orjson 3.13.0 | Comparison Using Wrong Factors | SNYK-PYTHON-ORJSON-24337611 |
| High | httpx 0.29.0 | Data Amplification | SNYK-PYTHON-HTTPX-23352778 |
| High | litellm 1.113.5 | Weak Authentication | SNYK-PYTHON-LITELLM-20257373 |
| High | litellm 1.113.5 | Authorization Bypass Through User-Controlled Key | SNYK-PYTHON-LITELLM-20840174 |
| High | litellm 1.113.5 | Insufficient Session Expiration | SNYK-PYTHON-LITELLM-17391451 |
| Medium | orjson 3.13.0 | Use After Free | SNYK-PYTHON-ORJSON-24337644 |
| Medium | litellm 1.113.5 | Missing Authentication for Critical Function | SNYK-PYTHON-LITELLM-17393717 |
| Medium | litellm 1.113.5 | Insufficient Session Expiration | SNYK-PYTHON-LITELLM-17393719 |
| Medium | httpx 0.29.0 | Allocation of Resources Without Limits | SNYK-PYTHON-HTTPX-23352826 |
| Medium | gunicorn 23.0.0 | HTTP Request Smuggling | SNYK-PYTHON-GUNICORN-22743256 |
| Medium | loguru 0.7.3 | ReDoS | SNYK-PYTHON-LOGURU-22132235 |
| Medium | pillow 13.0.0 | Integer Overflow | SNYK-PYTHON-PILLOW-23049969 |
| Medium | pyyaml 6.0.5 | Inefficient Algorithmic Complexity | SNYK-PYTHON-PYYAML-23352466 |
| Medium | setuptools 84.2.1 | Improper Unicode Handling | SNYK-PYTHON-SETUPTOOLS-23787324 |
| Low | litellm 1.113.5 | Incorrect Authorization | SNYK-PYTHON-LITELLM-17391455 |

## What to say in the pitch
Once all 6 are fixed or ignored and a rescan shows 0: "Snyk Code found 0 issues in our source. The open dependency findings come from our memory library's dependency tree."

Until then: "Snyk Code finds no High or Medium issues in our source, only 6 Low path warnings where operator-set paths are used."

Don't claim zero vulnerabilities.

## Caveats
- Scanned in a fresh install on Windows with Python 3.12. The team's `../.venv` may resolve different versions.
- Whether any finding can be exploited in our app was not analyzed.
- The `app-security-score` step from `task.md` has not been run.
