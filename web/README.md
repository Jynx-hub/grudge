# Grudge web UI

One page for the town of Hollowbrook: plain HTML, vanilla JS and one CSS file. No build step, no dependencies, no CDN.

## Open it

**Standalone, with mock data** (no backend needed):

```bash
cd web
python3 -m http.server 8000
# then open http://localhost:8000/?mock=1
```

**Against the real backend:** have the FastAPI app serve this folder at `/` next to its `/api/*` routes, then open the page with no query string. If the backend runs on another local port instead, open `http://localhost:8000/?api=http://localhost:<port>` (the backend then needs CORS for this origin).

| URL | What happens |
|---|---|
| `/` | Uses the live API. If it is unreachable at page load, falls back to mock mode and says so. |
| `/?mock=1` | Always mock mode. |
| `/?mock=0` | Never mock. Shows the API error instead. **Use this for the judged demo**, so fake data can never appear by accident. |
| `/?api=http://localhost:9000` | Calls a backend on another local port. Only `http://localhost` and `http://127.0.0.1` are accepted. |

Mock mode is loud on purpose: a MOCK banner in the header, MOCK tags on the reaction and graph panels, and every mock line, memory and event starts with `MOCK`. Mock memory lives in the page, so it resets on reload. Only the real backend persists.

## Files

| File | Role |
|---|---|
| `index.html` | Page skeleton and a strict Content-Security-Policy. |
| `styles.css` | The only stylesheet. Sized in `rem`; the root font size follows the viewport, so 1440x900 is the reference and other projector resolutions scale without scrolling. |
| `api.js` | API client, plus the live-or-mock decision. |
| `app.js` | Rendering and interaction. Holds no character, price or reaction data. |
| `graph.js` | Force-directed gossip graph on a canvas. Draws whatever `/api/graph` returns. |
| `mock.js` | Fake backend. Fetched only in mock mode. All mock data stays in this file. |

## API contract the UI expects

```
POST /api/act    {character, action}
              -> {decision: {price_multiplier, refuse, line, memories_used: [str]}, event_id}
GET  /api/state -> {characters: [{name, role, emoji, price_multiplier, mood}],
                    events: [{id, text, status}]}
GET  /api/graph -> {nodes: [{id, label, type}], edges: [{source, target, label}],
                    highlight: [node ids]}
POST /api/reset
```

Notes for whoever implements the backend:

- **The cast comes from `/api/state`.** The UI renders the characters it is given, in that order. Nothing about who exists or who is related is in the frontend.
- `mood` is one of `calm`, `wary`, `hostile`, `banned`. Event `status` is one of `pending`, `cognifying`, `stored`. Other values are shown as plain text.
- `highlight` is the path the last reaction recalled, **in order**, for example `[<event id>, <Mara's node id>, <Bram's node id>]`. Every edge whose two ends are both in the list glows, and a spark walks the list in order. An event id in `highlight` also marks that entry as "recalled" in the memory log.
- A graph node counts as a character when its `label` or `id` matches a character `name` from `/api/state` (case-insensitive), or its `type` contains `character`. Types containing `event`, `grudge` and `family` get their own styling. Underscores in edge labels are shown as spaces.
- Optional: a character may carry `wares: [{item, base_price}]`. The price box then shows `base × multiplier = total` per item. Without it the box shows `base ×2.0`.
- `/api/act` may take up to 90 s before the UI gives up. A "thinking…" beat with a running clock covers the wait. Errors are shown as errors. The UI never substitutes a made-up reaction.
- After an action the UI polls `/api/state` every 3 s **only while** an event is `pending` or `cognifying`, then stops. `/api/graph` is fetched after each action, on Refresh, and when the event list changes. Keep both cheap (no LLM calls).
- All text from the API is inserted as text, never as HTML.

## Quick buttons

The quick buttons send a fixed player line through the same `POST /api/act`:

| Button | `character` | `action` |
|---|---|---|
| Insult | selected | `I insult you to your face: your work is worthless garbage.` |
| Buy | selected | `I'd like to buy something. What will it cost me?` |
| Apologize | selected | `I'm truly sorry for how I behaved. I apologize.` |
| Do a favor | selected | `I do you a favor: I spend the morning helping in your shop, free of charge.` |
| Drink amnesia potion | `Wenna` | `I buy the amnesia potion from Wenna and drink it.` |

"Reset town" needs two presses and calls `POST /api/reset`.
