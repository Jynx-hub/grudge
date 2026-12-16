# QA break-testing (main at 5a64660, the walkable town)

**What was tested:** the UI in `?mock=1` mode, driven in a browser. The first pass was at `e9c4913`. This pass, at `5a64660`, adds the new walkable 3D town.
- The real backend was **not run**, because this machine has no `../.env` or `../.venv`.
- Items marked *code* come from reading `server.py`, `grudge/memory.py` and `grudge/sdk.py`, and still need a live check.
- `server.py` and `grudge/` haven't changed since `e9c4913`, so bugs 1 to 4 still apply. Bug 1's button is still unchanged on `5a64660`.

## Bugs, most severe first

> **Update (main at 8d50fca):** main has moved on since this pass, adding a Dev Console, shop wares, faster reactions and the potion fix (about 4,300 lines).
> - **Bug 1 is fixed** in `b4649ce`. The button is now **Give amnesia potion**, and it goes to the selected character, who forgets. Confirmed by reading the code only.
> - **Bugs 2 and 3:** the code behind them is unchanged on `8d50fca`, so they still apply.
> - **The new features haven't been QA'd.**

### 1. ~~"Drink amnesia potion" button probably forgets nothing~~ FIXED in b4649ce (code)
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

### 5. The reaction card can show a different character than the one you're facing (walkable town, minor)
- Steps: insult Oswin, then click Mara's chip.
- Result: **Your move** says "facing Mara", but the reaction card above still shows Oswin's last line and price.
- Risk: on stage, someone could misread whose price is showing.
- **Demo rule:** act right after choosing a character, so the card updates to them.

### 6. Cosmetic (seen in mock)
- **Walkable town:** a speech bubble near the right edge is cut off behind the memory log at 1440x900. Oswin's line ran off the edge.
- **Walkable town:** at 1280x720, the large character emblems in the sky cover the top of the scene.
- A very long word with no spaces is cut off in **Memories used**.

## Passed in mock mode
- Empty or whitespace input sends nothing.
- Six fast clicks on Insult record one event.
- Switching character while one is thinking does not mix up the reply.
- HTML typed as input shows as text.
- Reset needs two presses and returns all prices to 1.0.
- No console errors.

**Walkable town (5a64660):**
- The 3D town loads. The chat box stays hidden until you pick someone.
- Typing W, A, S or D in the chat box or the Aldous box types letters, without moving the player.
- Escape closes the chat box. Escape inside the Aldous box leaves that panel open.
- Walking off while a character is thinking still shows their reply in the card, and the line appears as a speech bubble.
- **Reset town** is disabled while a reply is pending.
- No console errors.

## Not tested yet
- On the real backend: apology after a ban, amnesia potion, restart persistence, price after gossip. Mock results say nothing about these.
