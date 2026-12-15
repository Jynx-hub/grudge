# QA break-testing (main at e9c4913)

**What was tested:** the UI in `?mock=1` mode, driven in a browser. The real backend was **not run** (no `../.env` or `../.venv` on this machine). Items marked *code* come from reading `server.py`, `grudge/memory.py` and `grudge/sdk.py`, and still need a live check.

## Bugs, most severe first

### 1. "Drink amnesia potion" button probably forgets nothing (code)
- Steps: insult Mara, wait for `stored`, press **Drink amnesia potion**, then talk to Mara or Bram.
- Why: the button sends "I buy the amnesia potion from Wenna and drink it." to Wenna. The player is the drinker, so `Intent.drinker` should come back empty (`server.py`, `Intent` and the `amnesia` branch of `_perform`), and then no character forgets.
- Expected result: grudges and prices stay as they were.
- Suggested fix: make the button send the potion to the selected character, for example "I pour Wenna's amnesia potion into your cup and you drink it." (`web/app.js`, `QUICK`). Until then, type that in the demo.
- Mock mode hides this: there the button does clear a grudge.

### 2. Killing the server right after an insult loses it (code)
- Steps: insult Mara, hard-kill the server while the log still says `pending`, restart.
- Why: the gossip recall runs before `cognee.add` (`grudge/memory.py`, `_record`), so nothing is on disk yet.
- A normal Ctrl+C waits for the write (`memory.flush()` on shutdown).
- **Demo rule: wait until the memory log shows `stored` before the restart.**

### 3. A slow background refresh can overwrite a newer price (code)
- Steps: restart, then insult a character before all price tags have refreshed.
- Why: `_ask_in_background` (`server.py`) saves its decision even if a newer one arrived while it was running.
- Result: the price could drop back to the old value.
- **Demo rule: after the restart, wait about 10 s before the first action.**

### 4. The page can fall back to mock data (code and docs)
- Why: without `?mock=0`, a backend that is down or slower than 4 s at page load switches the UI to mock. A MOCK banner shows.
- **Demo rule: open `http://localhost:8000/?mock=0`.**

### 5. Cosmetic (seen in mock)
- Name plates in the 3D town overlap at 1440x900 and 1280x720; Oswin's and Hilda's are partly hidden.
- A very long word with no spaces is cut off in **Memories used**.

## Passed in mock mode
- Empty or whitespace input sends nothing.
- Six fast clicks on Insult record one event.
- Switching character while one is thinking does not mix up the reply.
- HTML typed as input shows as text.
- Reset needs two presses and returns all prices to 1.0.
- No console errors.

## Not tested yet
- On the real backend: apology after a ban, amnesia potion, restart persistence, price after gossip. Mock results say nothing about these.
