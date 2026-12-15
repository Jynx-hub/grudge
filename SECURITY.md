# Security

Grudge is a local demo: a FastAPI app served by uvicorn on `127.0.0.1`, an MCP server on stdio, and
LLM calls made as a client. It is scanned with Snyk Open Source (dependencies) and Snyk Code (our source).

## Dependency scan (2026-12-15)

```bash
snyk test --file=requirements.txt --package-manager=pip --command=<venv>/bin/python
```

| | Dependencies | Issues | Open | Ignored in `.snyk` |
|---|---|---|---|---|
| Before | 171 | 17 (2 critical, 5 high, 9 medium, 1 low) | 17 | 0 |
| After | 171 | 17 (same) | **0** | 17 |

**The 17 issues are still in the installed packages.** None could be fixed, so each one is ignored in
`.snyk` with a written reason, and every ignore expires on **2027-01-15** so it is reviewed again. All 17
come in through `cognee==1.6.13` (httpx also through `mcp`). None is in code we wrote.

### Upgrades

None. `requirements.txt` is unchanged.

| Package | Fix Snyk lists | Result |
|---|---|---|
| gunicorn 23.0.0 | 27.0.0 | Not applied: cognee 1.6.13 requires `gunicorn<24`, and `pip install --dry-run -r requirements.txt gunicorn==27.0.0` fails with `ResolutionImpossible`. |
| orjson, litellm, httpx, pyyaml, pillow, setuptools | none | Already on the latest release; Snyk marks every version as affected. |
| loguru 0.7.3 | none | 0.8.0 exists but is affected too, and fastembed requires `loguru<0.8`. |

### Ignores

"Probed run" is one instrumented server run on a copy of a test store: insult Mara over HTTP, the event is
stored and cognified, and Bram's price goes to 2.0x. The run counted calls into orjson and recorded which
of the flagged modules were ever imported. It covers that flow only, not the town load, an apology or the
potion.

| Package | Snyk IDs | Severity | Why it is ignored |
|---|---|---|---|
| orjson 3.13.0 | `SNYK-PYTHON-ORJSON-24169316`, `-24223713`, `-24337611`, `-24337644` | 2 critical, 1 high, 1 medium | No fixed version. orjson is imported (by dlt and rdflib) but the probed run made **0** `orjson.dumps`/`loads` calls. The bugs need NumPy arrays, mixed lists or attacker JSON handed to orjson; Grudge stores plain text only. |
| litellm 1.113.5 | `SNYK-PYTHON-LITELLM-20257373`, `-20840174`, `-17391451`, `-17393717`, `-17393719`, `-17391455` | 3 high, 2 medium, 1 low | No fixed version. All six are in the LiteLLM **Proxy server** (JWT and SSO login, `/sso/debug`, model management). Grudge uses litellm as a client library and never starts the proxy; `litellm.proxy.proxy_server` was not imported in the probed run. |
| httpx 0.29.0 | `SNYK-PYTHON-HTTPX-23352778`, `-23352826` | 1 high, 1 medium | No fixed version. **This one is reachable**, as a client: a hostile or impersonated LLM provider endpoint could exhaust the local process's memory or CPU with a compressed response. No data is exposed. |
| gunicorn 23.0.0 | `SNYK-PYTHON-GUNICORN-22743256` | medium | The fix (27.0.0) conflicts with cognee's `gunicorn<24`. Not reachable: Grudge is served by uvicorn, and gunicorn was never imported in the probed run. |
| pyyaml 6.0.5 | `SNYK-PYTHON-PYYAML-23352466` | medium | No fixed version. Needs attacker YAML passed to a loader. Grudge parses no YAML; cognee's two `safe_load` callers (skill parser, Obsidian connector) are features Grudge does not use. |
| loguru 0.7.3 | `SNYK-PYTHON-LOGURU-22132235` | medium | No fixed version. Comes in through fastembed, which Grudge does not use (embeddings come from the LLM provider's API); loguru was never imported in the probed run. |
| pillow 13.0.0 | `SNYK-PYTHON-PILLOW-23049969` | medium | No fixed version. Needs a crafted TIFF run through `ImageMath`. Grudge handles no images; `PIL.ImageMath` was never imported in the probed run. |
| setuptools 84.2.1 | `SNYK-PYTHON-SETUPTOOLS-23787324` | medium | No fixed version. Build-time only (package exclude patterns). Grudge builds no packages; setuptools was never imported in the probed run. |

These reasons hold only while the server answers on `127.0.0.1`. Do not start it with `--host 0.0.0.0`.

The package-by-package analysis behind this table is Sailaxman's report,
`teammate/snyk-technical-report.md`. The probed run closed the question that report left open (whether player text
reaches orjson): in the insult-to-gossip flow it does not.

## Source scan (Snyk Code, 2026-12-15)

`snyk code test` reports **6 low** findings and no medium or high. All six are "path traversal" on a path
the operator supplies, not a network caller. They are open, not ignored:

| File | Lines | Source of the path |
|---|---|---|
| `grudge/purse.py` | 16, 37 | the `GRUDGE_PURSE` environment variable |
| `grudge/tuning.py` | 24, 126 | the `GRUDGE_TUNING` environment variable |
| `scripts/serve_seed.py` | 77, 81 | the script's two command-line arguments (it refuses any path outside the project folder; Snyk still flags the lines) |

## When an ignore expires

Rerun the dependency scan. For each issue, check whether Snyk now lists a fixed version that pip resolves
next to cognee. If it does, pin it in `requirements.txt` and delete the ignore. If it does not, renew the
ignore with a new expiry and a reason that is still true.
