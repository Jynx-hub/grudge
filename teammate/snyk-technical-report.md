# Grudge security report: Snyk scans

> **Update, 3:08 PM PT (main at `8d50fca`):** Snyk Code now reports **6 Low** findings, all Path Traversal (`python/PT`):
> - the 2 in `scripts/serve_seed.py` covered below
> - **4 new ones** in `grudge/purse.py` (lines 16, 37) and `grudge/tuning.py` (lines 24, 126), where the `GRUDGE_PURSE` and `GRUDGE_TUNING` env vars set file paths
>
> Only the operator sets those, and no request can, so the risk is very low. Fixes are in `snyk-findings.md`.
>
> `requirements.txt` hasn't changed, so the 17 dependency findings stand. Raw output: `snyk-raw/code-8d50fca.*`. The rest of this report describes the scan at `f019955`.

**Commit scanned:** `main` at `f019955` ("Merge always-on into main"). An earlier code scan of `e9c4913` is included for comparison.
**Date:** December 15, 2026, about 2:20 PM PT.
**Tool:** Snyk CLI 1.1309.1, run by Sailaxman. Snyk Code (SAST) scanned the source; Snyk Open Source (SCA) scanned the dependencies.
**Raw outputs:** `teammate/snyk-raw/`, with local machine paths replaced by `<repo>`.

---

## 1. Summary

| Scan | What it covers | Result at f019955 |
|---|---|---|
| Snyk Code | Every file in the repo | **2 issues, both Low**, in `scripts/serve_seed.py` |
| Snyk Open Source | `requirements.txt` and its 174 resolved packages | **17 issues**: 2 Critical, 5 High, 9 Medium, 1 Low |

**Bottom line**
- **Our own code:** the only findings are 2 low-severity path warnings in a local setup script, which came in with commit `99ce5bd`. Each has a one-block fix (§3). After that fix, Grudge's own code should scan clean.
- **Dependencies:** all 17 findings come through `cognee==1.6.13`, and two also come through `mcp==1.30.0`. Snyk lists **no fixed version for 16 of them**. The 17th, in gunicorn, can only be fixed by breaking cognee's version limit. None can be fixed by editing `requirements.txt` today.
- **Exposure:** §5 goes package by package. For most findings, the vulnerable code sits in a part of the package Grudge never runs, such as LiteLLM's proxy server, the gunicorn server, Pillow's image maths or setuptools' packaging. The rest need input an attacker can't supply to a server that answers only on `127.0.0.1`. This is our analysis from the code and the advisories, not a formal proof. One gap: we didn't trace whether player text can reach the orjson serializer (§5.1).

---

## 2. Scope and method

### 2.1 What was scanned
| Item | Value |
|---|---|
| Repository | `Jynx-hub/grudge` |
| Commit | `f019955` (main). Code scan also run on `e9c4913`. |
| Dependency manifest | `requirements.txt`: `cognee==1.6.13`, `fastapi==0.168.1`, `uvicorn==0.57.0`, `mcp==1.30.0` |
| Packages resolved | 174 |
| Python | 3.12.10 (64-bit, Windows 11) |
| Environment | A fresh virtualenv built from `requirements.txt`, outside the repo. The team's `../.venv` was not used. |

### 2.2 Commands
```bash
snyk code test                                   # Snyk Code, from the repo root
snyk test --file=requirements.txt --package-manager=pip \
          --command=<fresh venv>/Scripts/python.exe   # Snyk Open Source
snyk test ... --json                             # details: CVSS, CVE, paths
snyk code test --json                            # SARIF: rule, file, line
```

### 2.3 How exposure was judged (§5)
For each finding we checked three things:
1. Does Grudge's code import the package itself? (grep over `grudge/`, `server.py`, `scripts/`)
2. Does cognee, the only route to most of these packages, call the vulnerable part? (grep of the installed `cognee` package)
3. Could an attacker reach that part? Grudge's server binds `127.0.0.1`: uvicorn's default for `make run`, and set explicitly in `scripts/dev.grudge.server.plist.template`.

### 2.4 Limitations
- Packages were resolved on Windows with Python 3.12. The macOS setup in `../.venv` may resolve slightly different versions.
- The exposure analysis is static (code reading and grep). No exploit attempts or dynamic tests were run.
- The `app-security-score` step from `task.md` was not run.
- The advisory data is Snyk's as of the scan. Fixes may be published later.

---

## 3. Snyk Code (our source)

### 3.1 Change between scans
| Commit | Issues |
|---|---|
| `e9c4913` | 0 |
| `f019955` | 2 Low |

Both findings come from `99ce5bd` ("Run Grudge as an always-on local server via a LaunchAgent"), which added `scripts/serve_seed.py`.

### 3.2 Findings

#### SAST-1: Path traversal into `shutil.copytree`
| | |
|---|---|
| Severity | Low |
| Rule | `python/PT` (Path Traversal, CWE-23) |
| Location | `scripts/serve_seed.py:74` |
| Source | `sys.argv[1:]` (line 85) |
| Sink | `shutil.copytree(source, target, dirs_exist_ok=True)` |

#### SAST-2: Path traversal into `shutil.rmtree`
| | |
|---|---|
| Severity | Low |
| Rule | `python/PT` (Path Traversal, CWE-23) |
| Location | `scripts/serve_seed.py:78` |
| Source | `sys.argv[1:]` (line 85) |
| Sink | `shutil.rmtree(target)`, the cleanup when `repoint()` fails |

### 3.3 Analysis
`serve_seed.py` is a command-line tool the operator runs by hand (`serve_seed.py <loaded store> <new store>`). The paths come from the person running it, not from a network request, so there is no attacker in the usual sense. The script also has guards already:
- It refuses a non-empty target (line 68).
- It refuses a source that isn't a store (line 70).
- It refuses a source another process has open (line 72).

The remaining risk is an operator mistake. The `rmtree` only runs after the script's own copy into a target that was empty, so a typo can't delete existing data that way. Still, nothing limits either path to the project folder.

**Verdict:** a real pattern with negligible real-world risk. It is cheap to close.

### 3.4 Fix
In `__main__`, right after the paths are resolved (line 85), refuse any path outside the folder that holds the repo, the venv and the live checkout:

```python
    source, target = (Path(argument).resolve() for argument in sys.argv[1:])
    root = Path(__file__).resolve().parents[2]  # holds grudge/, .venv/, grudge-live/
    for path in (source, target):
        if not path.is_relative_to(root):
            sys.exit(f"serve: {path} is outside {root}; refusing")
```

Then rerun `snyk code test`. Snyk doesn't always recognize a custom check as a fix. If it still flags the lines, ignore them in Snyk with this reason: *"Operator-run local CLI; both paths are confined to the project folder."*

Under the team rules, Steven applies this through his Claude Code session, so it is checkpointed.

---

## 4. Snyk Open Source (dependencies)

### 4.1 Count by severity
| Critical | High | Medium | Low | Total | Vulnerable paths |
|---|---|---|---|---|---|
| 2 | 5 | 9 | 1 | **17** | 27 |

### 4.2 Count by package
| Package | Version | Pulled in by | Issues | Snyk fix |
|---|---|---|---|---|
| orjson | 3.13.0 | cognee → dlt | 4 (2 C, 1 H, 1 M) | none |
| litellm | 1.113.5 | cognee | 6 (3 H, 2 M, 1 L) | none |
| httpx | 0.29.0 | cognee → litellm; mcp | 2 (1 H, 1 M) | none |
| gunicorn | 23.0.0 | cognee | 1 M | 27.0.0, but cognee requires `<24` |
| pyyaml | 6.0.5 | cognee (9 paths) | 1 M | none released |
| loguru | 0.7.3 | cognee → fastembed | 1 M | none |
| pillow | 13.0.0 | cognee → fastembed | 1 M | none |
| setuptools | 84.2.1 | cognee → dlt | 1 M | none |

### 4.3 Full list
| # | Severity | CVSS | Package | Issue | CVE | CWE | Snyk ID | Public exploit |
|---|---|---|---|---|---|---|---|---|
| D1 | Critical | 9.3 | orjson | Out-of-bounds write | CVE-2026-120506 | CWE-787 | SNYK-PYTHON-ORJSON-24169316 | Proof of concept |
| D2 | Critical | 9.2 | orjson | Heap-based buffer overflow | CVE-2026-111186 | CWE-122 | SNYK-PYTHON-ORJSON-24223713 | Not defined |
| D3 | High | 8.6 | litellm | Weak authentication (JWT email fallback) | CVE-2026-93355 | CWE-1390 | SNYK-PYTHON-LITELLM-20257373 | Not defined |
| D4 | High | 8.5 | litellm | Authorization bypass through user-controlled key | CVE-2026-108575 | CWE-639 | SNYK-PYTHON-LITELLM-20840174 | Proof of concept |
| D5 | High | 8.3 | orjson | Comparison using wrong factors (key cache) | CVE-2026-111182 | CWE-1025 | SNYK-PYTHON-ORJSON-24337611 | Proof of concept |
| D6 | High | 8.2 | httpx | Data amplification (decompression) | CVE-2026-142228 | CWE-409 | SNYK-PYTHON-HTTPX-23352778 | Proof of concept |
| D7 | High | 7.1 | litellm | Insufficient session expiration (`authenticate_user`) | CVE-2026-12772 | CWE-613 | SNYK-PYTHON-LITELLM-17391451 | Proof of concept |
| D8 | Medium | 6.9 | litellm | Missing authentication (`/sso/debug/*`) | CVE-2026-12795 | CWE-306 | SNYK-PYTHON-LITELLM-17393717 | Proof of concept |
| D9 | Medium | 6.9 | pyyaml | Inefficient algorithmic complexity (base-60 ints) | CVE-2026-142207 | CWE-407 | SNYK-PYTHON-PYYAML-23352466 | Not defined |
| D10 | Medium | 6.3 | gunicorn | HTTP request smuggling | CVE-2026-134820 | CWE-444 | SNYK-PYTHON-GUNICORN-22743256 | Proof of concept |
| D11 | Medium | 6.3 | httpx | Unbounded decoder allocation | CVE-2026-142229 | CWE-770 | SNYK-PYTHON-HTTPX-23352826 | Not defined |
| D12 | Medium | 5.9 | orjson | Use after free (released memoryview) | CVE-2026-111189 | CWE-416 | SNYK-PYTHON-ORJSON-24337644 | Proof of concept |
| D13 | Medium | 5.7 | pillow | Integer overflow (ImageMath divide) | CVE-2026-137940 | CWE-190 | SNYK-PYTHON-PILLOW-23049969 | Not defined |
| D14 | Medium | 5.7 | setuptools | Unicode normalization in exclude patterns | CVE-2026-145817 | CWE-176 | SNYK-PYTHON-SETUPTOOLS-23787324 | Not defined |
| D15 | Medium | 5.3 | litellm | Insufficient session expiration (OpenID redirect) | CVE-2026-12796 | CWE-613 | SNYK-PYTHON-LITELLM-17393719 | Proof of concept |
| D16 | Medium | 5.3 | loguru | ReDoS in the ANSI markup parser | CVE-2026-120217 | CWE-1333 | SNYK-PYTHON-LOGURU-22132235 | Proof of concept |
| D17 | Low | 2.3 | litellm | Incorrect authorization (M2M JWT) | CVE-2026-12771 | CWE-863 | SNYK-PYTHON-LITELLM-17391455 | Proof of concept |

The CVSS vectors and advisory links are in `snyk-raw/deps-f019955.txt` and on each Snyk ID's page at `https://security.snyk.io/vuln/<ID>`.

---

## 5. Exposure analysis, by package

How Grudge runs:
- A FastAPI app under **uvicorn**, bound to **127.0.0.1**.
- Calls LLMs as a **client**, through cognee's `LLMGateway`, which uses LiteLLM as a library.
- Stores memory with cognee: `cognee.add` of plain text strings, then `cognify` and `recall`.
- Runs an MCP server over **stdio**, with no network port.

### 5.1 orjson (D1, D2, D5, D12): two Critical, one High, one Medium
- **What's affected:**
  - D1: `dumps()` on NumPy float64 arrays.
  - D2: `dumps()` on mixed lists of strings followed by numbers.
  - D5: the `loads()` key cache, where hash collisions can substitute keys.
  - D12: `loads()` on a memoryview that has already been released.
- **How it gets in:** only through `dlt` (cognee → dlt → orjson). Neither Grudge nor cognee imports orjson directly.
- **Does Grudge reach it?** In cognee, `dlt` is used by the CSV loader and the external data connectors (Asana, Apollo and so on), plus a migration. Grudge only calls `cognee.add()` with text strings. On a reading of the code, Grudge doesn't use those loaders.
- **Open question:** we didn't trace whether `dlt` runs anywhere else in `add` or `cognify`. Player text (up to 500 characters) does flow into `cognee.add()`.
- **Verdict:** probably not reached. This is the one package where the dependency path deserves a closer look after the hackathon.
- **Mitigation available now:** none. orjson has no fixed release.

### 5.2 litellm (D3, D4, D7, D8, D15, D17): three High, two Medium, one Low
- **What's affected:** all six are in the **LiteLLM Proxy server** (`litellm/proxy/...`): JWT and SSO login, `/sso/debug/*`, `authenticate_user`, the M2M JWT handler, and model management endpoints.
- **Does Grudge reach it?** Grudge never starts the LiteLLM proxy. The only mention of `litellm.proxy` in cognee is a logger name in `cognee/shared/logging_utils.py`.
- **Verdict:** not reached. The vulnerable code is installed but never runs.

### 5.3 httpx (D6, D11): one High, one Medium
- **What's affected:** client-side decompression. A **malicious server** can send a response that decompresses to a huge size, or lists many encodings, and exhaust memory or CPU.
- **Does Grudge reach it?** Yes, as a client: LiteLLM uses httpx to call the LLM provider's API. An attacker would have to control or impersonate that API endpoint over TLS.
- **Verdict:** reached, but the risk is low. The only servers Grudge talks to are the configured LLM provider's. The worst outcome is the Grudge process running out of memory (denial of service), with no data exposed.

### 5.4 gunicorn (D10): Medium
- **What's affected:** gunicorn's HTTP parser, which mishandles `Transfer-Encoding` whitespace and enables request smuggling behind a proxy.
- **Does Grudge reach it?** No. Grudge is served by uvicorn. cognee lists gunicorn as a dependency, but the only mention of it in cognee's code is a comment (`cognee/api/client.py`).
- **Verdict:** not reached.
- **Note:** Snyk suggests upgrading to `27.0.0`, but cognee requires `gunicorn<24,>=20.1.0`. Forcing it would make an install pip reports as conflicting, for no security gain.

### 5.5 pyyaml (D9): Medium
- **What's affected:** a CPU blowup when parsing a YAML scalar in base-60 form with many groups.
- **Does Grudge reach it?** Grudge doesn't parse YAML. cognee calls `yaml.safe_load` in its skill parser and its Obsidian connector, and Grudge uses neither.
- **Verdict:** not reached.

### 5.6 loguru (D16): Medium
- **What's affected:** ReDoS in loguru's colour-markup parser, when attacker text is passed as a *format string* with markup enabled.
- **Does Grudge reach it?** loguru comes in through `fastembed`. Grudge logs nothing through loguru. Player text could only end up there if fastembed passed it as a markup format string, and we found no sign that it does.
- **Verdict:** almost certainly not reached.

### 5.7 pillow (D13): Medium
- **What's affected:** a crash in `ImageMath` division on a crafted TIFF image.
- **Does Grudge reach it?** Grudge handles no images. cognee's `image_loader` imports Pillow, but Grudge only adds text.
- **Verdict:** not reached.

### 5.8 setuptools (D14): Medium
- **What's affected:** packaging time. Files meant to be excluded can end up in a built wheel when their names are Unicode-normalized differently.
- **Does Grudge reach it?** Grudge doesn't build or publish packages.
- **Verdict:** not reached at runtime.

### 5.9 Exposure summary
| Finding | Package | Reached at runtime? | Practical risk to Grudge |
|---|---|---|---|
| D1, D2, D5, D12 | orjson | Probably not (needs dlt; to be confirmed) | Low |
| D3, D4, D7, D8, D15, D17 | litellm | No (proxy server only) | None |
| D6, D11 | httpx | Yes, as a client of the LLM API | Low (DoS only, needs a hostile API) |
| D10 | gunicorn | No (uvicorn is used) | None |
| D9 | pyyaml | No | None |
| D16 | loguru | Almost certainly not | None |
| D13 | pillow | No | None |
| D14 | setuptools | No (build time only) | None |

---

## 6. Recommendations

### Before the 4:30 PM deadline
1. **Apply the `serve_seed.py` fix** (§3.4) through Steven's Claude Code session, then rerun `snyk code test` and record the result.
2. **Don't change any dependency pin.** No pin fixes the 16 issues that have no fix. Pinning `gunicorn` breaks cognee's version limit and protects nothing we run.
3. **Keep the server on `127.0.0.1`.** Don't start `make run` with `--host 0.0.0.0` on the venue network.

### After the hackathon
4. Trace cognee's `add` and `cognify` path to confirm or rule out `dlt`, and so orjson, for text input (§5.1).
5. Watch for fixed releases of orjson, litellm and httpx, and for a cognee release that allows `gunicorn>=27`. Run `snyk monitor` so Snyk alerts on new fixes.
6. Add `snyk test` and `snyk code test` to CI, failing on new High or Critical issues **in our own code**.
7. Install only cognee's core dependencies if it offers that, to drop unused packages such as gunicorn and the connector dependencies.

---

## 7. For the submission and the pitch

**Accurate claims, once the `serve_seed.py` fix lands and a rescan shows 0:**
> "Snyk Code finds 0 issues in Grudge's source. Snyk Open Source reports 17 issues in our memory library's dependency tree. None has a fix we can apply, and by our analysis most sit in parts of those packages Grudge never runs, such as LiteLLM's proxy server and gunicorn."

**Before the fix:** say "2 low-severity findings in a local setup script" instead of "0 issues".

**Don't claim:**
- "No vulnerabilities"
- "All dependencies are secure"
- "We fixed the dependency findings"

---

## 8. Reproducing the scans
```bash
git checkout f019955
python -m venv /tmp/snykvenv && /tmp/snykvenv/bin/pip install -r requirements.txt
snyk code test
snyk test --file=requirements.txt --package-manager=pip --command=/tmp/snykvenv/bin/python
```
Installing the dependencies takes about 15 to 25 minutes, because cognee pulls in many packages.

## Appendix: files in `teammate/snyk-raw/`
| File | What it is |
|---|---|
| `code-e9c4913.txt` | Snyk Code output at `e9c4913` (0 issues) |
| `code-f019955.txt` | Snyk Code output at `f019955` (2 Low) |
| `code-f019955.sarif.json` | The same scan in SARIF, with rule IDs and line numbers |
| `deps-f019955.txt` | Snyk Open Source output (17 issues) |
