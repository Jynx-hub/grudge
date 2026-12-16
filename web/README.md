# Grudge web UI

One page for the town of Hollowbrook. The town itself is a 3D low-poly village at dusk (Three.js); the chat box, the reaction card, the memories used and the memory log are plain HTML panels floating over it. Vanilla JS and one CSS file, **no build step**. The only dependency is Three.js, loaded from a CDN through an import map.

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

Mock mode is loud on purpose: a MOCK banner in the header, a MOCK tag over the 3D town, MOCK tags on the reaction and graph panels, and every mock line, memory and event starts with `MOCK`. Mock memory lives in the page, so it resets on reload. Only the real backend persists.

**The page needs the internet once**, to fetch Three.js from jsDelivr (the browser caches it afterwards, so load the page before going on stage). If the CDN or WebGL is unavailable, the page says so and keeps working in 2D: the roster, the chat, the reaction card, the memory log and the gossip graph do not depend on the 3D scene. It must be served over `http://`, not opened as a `file://`.

## The 3D town

- **A town, not a row of stalls.** A cobbled plaza round the well, one open-fronted shop per character in `/api/state` (in that order, on an arc along the north side), houses behind and beside them, a road in from the south gate, lamps and a fence. The streets depend on how many shops there are, never on whose they are.
- **People in the buildings.** Each shopkeeper is a low-poly figure standing behind their own counter. Over the roof is the shop's sign: the character's emoji in a **mood ring** (calm green, wary amber, hostile red, banned grey with an X), a name plate, and a **price tag** with the current multiplier. Walk up to a shop and its roof fades so you can see inside. You can step in through the doorway beside the counter.
- **You.** The figure with the gold ring at its feet is the player. **WASD or the arrow keys** walk, Shift runs, and the camera rides behind. Keys steer relative to the camera. Walls, counters, the well and the fence stop you. Drag to orbit, scroll to zoom.
- **Townsfolk.** Characters listed under `## Townsfolk` in the lore (`townsfolk: true` in `/api/state`) keep no shop. They stand about the square with their sign over their head, wander it now and then, and are talked to exactly like a keeper. Their ties to the keepers come from the graph like everyone else's.
- **Buying.** Facing a keeper with wares, the chat box lists their shelf with an estimated price (base × their last multiplier). **Buy** calls `POST /api/buy`: a fresh Cognee recall decides whether they sell and at what multiplier, and the server takes whole coins from the purse (`grudge/purse.py`, a JSON file that survives a restart; reset gives a newcomer's 30 coins back). Coins are in the top bar, the satchel under the shelf, and the sale under the keeper's line.
- **Talking.** Walk up to a villager and they become the one you are facing, the same selection a roster chip makes. They turn to you, or turn their back if their mood is `banned`. The chat box is hidden while you walk around: **E** opens it, and **Esc** or a walking key closes it and hands the keyboard back to walking. A click on a shop or a roster chip walks you there. The quick buttons work from anywhere: you walk over while the villager thinks. The line they answer with shows in a bubble over their head as well as in the reaction card.
- **Villagers calling on each other.** Every so often a keeper walks round their counter and over to another's shop, and a bubble shows the tie between the two. Only pairs that `/api/graph` joins with an edge do this, and the bubble is that edge's label (`cousin of`). With an empty graph nobody visits anybody. Off under `prefers-reduced-motion`.
- **Gossip:** when a reaction comes back, the camera frames the path, glowing particles travel along an arc from the character the memory came from to the character who reacted, and the arc is labelled with the tie between them, for example `cousin of`. The one who told then walks over to the one who was told. The arc stays, with a slow stream along it, until the next action. A reaction that used only its own memories gets a spiral around that character's sign instead.
- **Whole town**, or a double-click on the ground, flies up over the town. Any walking key brings the camera back behind you.
- **Gossip graph** (top bar) opens the full 2D graph in a panel over the town.
- **📜 Ask Aldous** (top bar) opens the Town Historian's panel in the same space, so it closes the graph and the graph closes it. Ask how the town was built (the question box comes prefilled) and he answers from the build's own chronicle: the answer, with the Entire checkpoint ID lit up wherever it appears, the sources the entry names, and a link to the checkpoints on Entire.
- Built for a projector: one screen, no scrolling, at 1440x900 and at 16:9. It renders at up to 2x pixel ratio and drops the ratio by itself if the machine cannot hold 60fps.

## Files

| File | Role |
|---|---|
| `index.html` | Page skeleton, the import map for Three.js, and a strict Content-Security-Policy. |
| `styles.css` | The only stylesheet. Sized in `rem`; the root font size follows the viewport, so 1440x900 is the reference and other projector resolutions scale without scrolling. |
| `api.js` | API client, plus the live-or-mock decision. |
| `app.js` | Rendering and interaction. Holds no character, price or reaction data. Works out the gossip hops, and which townsfolk are tied to each other, from `/api/graph`. |
| `scene.js` | The 3D town (ES module, imports Three.js): the streets, the shops, the player, the camera and where the townsfolk walk. Draws the cast, the hops and the ties it is handed. Shops vary by a hash of the character's name, not by who they are. |
| `people.js` | The low-poly figures (ES module, imports Three.js) and their standing, walking and talking poses. A figure's looks come from the same name hash. |
| `graph.js` | Force-directed gossip graph on a 2D canvas. Draws whatever `/api/graph` returns. |
| `mock.js` | Fake backend. Fetched only in mock mode. All mock data stays in this file. |
| `dev.html`, `dev.js`, `dev.css` | The Dev Console, a second page at `/dev.html` (see below). It loads `api.js` and `graph.js` and shares nothing else with the game page. |
| `dev-mock.js` | Fake `/api/dev/*` answers. Fetched only by the Dev Console in mock mode. |
| `cast/<name>.svg` | Portrait mockups for the Dev Console, one per character, named after the character in lower case (`mara.svg`). A character with no file shows their initial instead. Art only: nothing about a character's behaviour is read from here. |
| `samples/saltmarsh_lore.md` | A second sample world for the Dev Console's "Your world" tab. Never loaded into Cognee. |

## Dev Console

`/dev.html` is the game developer's page: tune the NPCs, see what each one knows, copy the integration code, preview a lore file. It takes the same URL switches as the game (`?mock=1`, `?mock=0`, `?api=`), and `#tune`, `#inspect`, `#connect` or `#world` opens a tab directly. The game page does not link to it and does not change.

- The cast comes from `/api/state` and the ties from `/api/graph`, like the game. The tie checkboxes under "Gossip spread" are the edge labels found between cast members in that graph (directly, or through a shared family node); none are listed in the frontend.
- The tuning, the per-character scope and the world preview come from `/api/dev/*` (`grudge/dev_api.py`). Moving a knob saves the tuning with `PUT /api/dev/tuning` and shows the rules text that comes back. The diff compares it with `current_rules`, the rules the game runs on: the published ones, or the lore file's own before any publish.
- "Publish to Cognee" takes two presses, because it bills. It saves the knobs on screen, calls `POST /api/dev/tuning/publish`, and polls `GET /api/dev/tuning` every 3 s while `publish.status` is `pending` or `cognifying`. Disabled in mock mode.
- **The projection is arithmetic in the browser, not a Cognee recall**, and it is labelled as such. It walks the graph's ties by the knobs (hops, pass-on chance, chosen ties) to show who an insult would reach. With no ties picked it follows every tie, because the page cannot tell a friend from a rival.
- Only a publish changes the game. "Load into Cognee" on the world tab is still disabled.
- In mock mode the rules text, the remembered events and the world preview are fake copies in `dev-mock.js`, each prefixed `MOCK`. The mock cannot read a lore file, so it always previews the Saltmarsh sample and says so.

## API contract the UI expects

```
POST /api/act    {character, action}
              -> {decision: {price_multiplier, refuse, line, memories_used: [str]}, event_id}
POST /api/buy    {character, item}
              -> {decision, sale: {item, base_price, price, sold, reason: "sold"|"short"|"refused"},
                  player: {coins, satchel: [{item, count}]}}
GET  /api/state -> {characters: [{name, role, emoji, wares, townsfolk, price_multiplier, mood, line, refuse}],
                    events: [{id, text, status, improved?}], player: {coins, satchel: [{item, count}]},
                    wanted: {stars, holders: [name]}}
GET  /api/graph -> {nodes: [{id, label, type}], edges: [{source, target, label}],
                    highlight: [node ids]}
POST /api/reset
POST /api/aldous {question}
              -> {answer, checkpoint_id, sources: [str]}
```

Notes for whoever implements the backend:

- **The cast comes from `/api/state`.** The UI renders the characters it is given, in that order. Nothing about who exists or who is related is in the frontend.
- **The wanted level is counted by the server.** `wanted.stars` (0–5) is one star per character in `holders`: those whose own latest decision, a runtime Cognee recall, is `wary`, `hostile` or `banned`. There is no crime counter, so the stars climb only as far as the gossip has spread, and they come back after a restart once the cast is asked again. `line` and `refuse` are that character's latest decision (`null` before anyone asks).
- **The watch.** When the character whose lore `role` says "guard" is `hostile` or `banned`, they walk up to the player and say their `line`; if `refuse` is true the player is sent back to the south gate. Once per new line.
- **Five stars: the town throws you out.** At `wanted.stars === 5`, everyone in `holders` leaves what they are doing, closes in around the player, says the `line` from their own latest decision (one after another), then marches the player down the south road and out through the gate. The keys do nothing until it's over. Who comes and what they say come from the recalls, not a script. It fires once per climb to five; the stars have to drop (an apology, the amnesia potion) before it can happen again. The player can walk back in through the gate afterwards.
- `mood` is one of `calm`, `wary`, `hostile`, `banned`. Event `status` is one of `pending`, `cognifying`, `stored`, or `failed` when the write did not reach Cognee (a failed apology or favor never gets `improved`). Other values are shown as plain text.
- `improved` is on an apology or favor event once `cognee.improve()` has run for it, and names the character it ran for. The UI then shows "Cognee improve ran on <name>'s memory of you" on the reply and in the memory log. It does not say a grudge was softened: a favor can be the first thing the player does, when there is no grudge yet. Events without it show no note. The backend keeps it on the event's record in Cognee, so it is still there after a server restart; it goes when the named character drinks the amnesia potion, and with the event at a reset.
- `highlight` is the path the last reaction recalled, **in order**, ending at the character who reacted, for example `[<event id>, <Mara's node id>, <Bram's node id>]`. In the 2D graph every edge whose two ends are both in the list glows, and a spark walks the list in order. An event id in `highlight` also marks that entry as "recalled" in the memory log.
- **The 3D gossip arcs come from the same `highlight`.** The characters in it, in order, are the hops: `[event, Mara, Bram]` draws one arc, Mara to Bram. A `highlight` that does not end at the character who just reacted is treated as stale and ignored. Without at least two characters in it there is no arc, only the spiral for "used its own memories" (when `memories_used` is not empty).
- **The label on an arc is read from `edges`, never from the frontend.** A direct edge between the two characters gives its `label` (`cousin_of` is shown as `cousin of`). With no direct edge, the UI looks for the shortest route of up to 3 edges through nodes that are neither characters nor events, such as a shared Family node, and shows the edge labels and that node's label (`member of · Thornwood family`). If the graph holds no tie, the arc has no relationship label.
- **Who calls on whom in the 3D town comes from `edges` too.** Every edge whose two ends are both characters makes that pair one that may visit each other, and its `label` is what their bubble shows. Nothing else decides it, so a graph with no edge between two characters never shows them together.
- **A speech bubble only repeats the API.** It holds `decision.line` from `/api/act`, or an edge `label` from `/api/graph`. The frontend writes no dialogue.
- A graph node counts as a character when its `label` or `id` matches a character `name` from `/api/state` (case-insensitive), or its `type` contains `character`. Types containing `event`, `grudge` and `family` get their own styling. Underscores in edge labels are shown as spaces.
- Optional: a character may carry `wares: [{item, base_price}]`. The price box then shows `base × multiplier = total` per item. Without it the box shows `base ×2.0`.
- `/api/act` may take up to 90 s before the UI gives up. A "thinking…" beat with a running clock covers the wait, and the character's badge pulses in the town. Errors are shown as errors. The UI never substitutes a made-up reaction.
- After an action the UI polls `/api/state` every 3 s **only while** an event is `pending` or `cognifying`, then stops. `/api/graph` is fetched after each action, on Refresh, and when the event list changes. Keep both cheap (no LLM calls).
- `/api/aldous` may take up to 120 s before the UI gives up (it usually answers within a minute), with the same "thinking…" beat. An error, such as `503` when the store holds no chronicle, is shown as an error with its `detail`. In mock mode the answer is a canned one from `mock.js`, tagged MOCK, with a checkpoint ID that is plainly not real.
- All text from the API is inserted as text, never as HTML.

## Quick buttons

The quick buttons send a fixed player line through the same `POST /api/act`:

| Button | `character` | `action` |
|---|---|---|
| Insult | selected | `I insult you to your face: your work is worthless garbage.` |
| Buy | selected | `I'd like to buy something. What will it cost me?` |
| Apologize | selected | `I'm truly sorry for how I behaved. I apologize.` |
| Do a favor | selected | `I do you a favor: I spend the morning helping in your shop, free of charge.` |
| Give amnesia potion | selected | `amnesia` |

"Give amnesia potion" sends the API's own `amnesia` keyword, exactly as typing `amnesia` does: the selected townsperson drinks it and only they forget. With nobody selected it shows a hint and sends nothing.

"Reset town" needs two presses and calls `POST /api/reset`.

## Three.js without a build step

**Decision:** Three.js comes straight from jsDelivr through an `<script type="importmap">` in `index.html`, and `scene.js` is a plain ES module that does `import * as THREE from "three"`. There is no bundler, no `package.json` and no `node_modules`.

**Why:** this is a hackathon page that has to ship today and be served as static files by the FastAPI app. A bundler would add an install step, a build step and a second thing that can break on demo day, for one dependency. The import map gives the same bare `three` imports a bundler would, so moving to one later means deleting the map and nothing else.

`people.js` is a second module of our own, served from this origin, so it needs nothing from the import map or the CSP.

**What it costs, and what covers it:**

- The page depends on a CDN at load time. Covered by the 2D fallback described above, and by pinning an exact version (`three@0.187.0`), so the code cannot change under us.
- Third-party script. Covered by Subresource Integrity: the import map's `integrity` block carries a `sha384` for each of the three files that are fetched (`three.module.js`, `three.core.js`, `OrbitControls.js`), and the CSP allows scripts only from this origin and from that one versioned path on jsDelivr. The import map is inline, so the CSP also carries its `sha256`.

**To change the Three.js version**, update the URLs in the import map, then both sets of hashes:

```bash
# 1. sha384 for each URL listed under "integrity"
curl -s https://cdn.jsdelivr.net/npm/three@<version>/build/three.module.js | openssl dgst -sha384 -binary | openssl base64 -A

# 2. sha256 of the import map itself, for script-src in the CSP meta tag
#    (the exact text between <script type="importmap"> and </script>)
python3 -c "import re,hashlib,base64;h=open('index.html',encoding='utf-8').read();print(base64.b64encode(hashlib.sha256(re.search(r'<script type=\"importmap\">(.*?)</script>',h,re.S).group(1).encode()).digest()).decode())"
```

A wrong hash fails closed: the browser refuses the script, the console says which hash it expected, and the page falls back to 2D. Checked in Chrome 159.
