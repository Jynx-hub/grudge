# Grudge: Demo Video Script (Agentic AI Hackathon 2.0, Track 7)

**Runtime:** 2:00 (aim for 1:50 so it never gets cut off).

**Format:**
- A 6-second cold-open payoff.
- One unbroken screen recording that proves the core loop, with a webcam picture-in-picture of whoever is driving.
- A depth segment, a fast montage, then the end card.

**The story in one line:** insult the baker, restart the server, and her cousin the blacksmith charges you double, because the town's memory lives in a Cognee graph and not in the session.

**Rules borrowed from the TreeHacks grand-prize winners (Baymax, HawkWatch, Shepherd, ChromaChord):**
- Show the product working in the first seconds, never a slide.
- Keep the fresh start in one unbroken shot, so judges can see nothing was faked.
- Narrate the problem over the dead time while Cognee builds the graph.
- Show raw outputs (memories used, the graph, the checkpoint), not just the UI.
- Let the characters be the personality: play at least one villager line with no voiceover over it.
- End with an end card instead of running out the clock.

---

## The script

| Time | On screen | Voiceover / what you say | Criteria hit |
|---|---|---|---|
| **0:00–0:06**<br>**COLD OPEN: the payoff** | A pre-recorded take on the real backend. The wanted meter hits **★★★★★**. Villagers leave their shops, close in round the player, and each says their own (unscripted) line. Then they march the player down the south road and out of the gate. Small caption: *"Every line generated live from Cognee memory."* | *(no VO: let the villagers' lines play)* | Storytelling (a visceral wow moment) · Agent actions |
| **0:06–0:16**<br>**HOW IT STARTED** | Title card **GRUDGE**, then cut to the town after a reset: 0 stars, every ring neutral. Walk to Mara's Oven, press **E** and type *"Your bread tastes like a brick."* Mara's ring turns red, her line pops up, and the memory log shows the event as `pending`. | *"How do you get thrown out of a whole town? You insult one baker."* | Before/after (the "before") |
| **0:16–0:36**<br>**PROBLEM, over the cognify wait** | Click **Whole town**. Keep the memory log in view while the event goes `pending` → `cognifying` → **`stored`**. Burn in three captions, one after another:<br>1. *"Hades: team of under 20 · 21,000 voiced lines · 305,000 words ≈ 1 writer-year (est.)"*<br>2. *"1 in 5 game developers works solo (2025 industry survey, 3,000+ devs)"*<br>3. *"19,000+ new PC games in 2025"* | *"Players love characters that remember them. One acclaimed indie team of under twenty hand-wrote twenty-one thousand lines so its characters would react to what you did. That's about a year of one writer's full-time work. But one in five game developers works alone. Grudge gives them characters that remember, gossip and hold grudges, with zero reaction scripts."* | Real-world impact (who, bottleneck, market size, cost in time) · Cognee `remember` |
| **0:36–0:58**<br>**FRESH START: one unbroken shot** | Once it says **`stored`**, cut to the terminal: **Ctrl+C**, then `GRUDGE_WARM=0 make run`, then reload. Walk to **Bram's Forge** and press **Buy** on a horseshoe. The "thinking…" bubble shows for about 5 s. Then **2.0×, 6 coins** (or a refusal), the gossip arc **Mara → `cousin of` → Bram**, and the wanted meter ticks up. Zoom in on **Memories used**. Caption: *"9 characters · 2 source files · 0 reaction scripts."* | *"Stored. Now I kill the server… new process, empty context window. Bram was never there."* (beat) *"Double price. Bram's runtime Cognee recall walked the graph from the insult to Mara to her cousin, and these are the exact memories behind his decision. Even the wanted stars aren't a counter: each star is a villager whose own recall turned against me."* | **Mandatory 2 and 3** · Cognee depth (multi-hop graph) · **Visible memory bonus** |
| **0:58–1:14**<br>**ISOLATION + FORGET + IMPROVE** | Walk to **Wenna's Remedies**. Her ring is neutral and she charges base price. Buy the **amnesia potion** and give it to **Bram**: his price drops back to 1.0× and a star goes out. Quick cut: apologize to Mara, and the log reads *"Cognee improve ran on Mara's memory of you."* | *"Wenna never heard, so she'll still sell to me. Every villager is its own agent on one shared graph, scoped to what it saw or was told. Her potion is `cognee.forget`. An apology runs `cognee.improve`. Remember, recall, improve, forget: all four are game mechanics."* | **Multi-agent shared memory bonus** · **Memory that learns bonus** · Cognee depth (all four operations) |
| **1:14–1:38**<br>**HOW WE BUILT IT: Entire** | Terminal: `entire checkpoint explain 01M9XRD20RT84STP6ZDRRKS62H`. Box the two rejected approaches. Cut to `entire trail show`: finding `01M9Y171F22G`, then commit `0910e32`, which fixed it. Cut to **📜 Ask Aldous** → *"How was this town built?"* → the answer, with the checkpoint ID lit up. | *"Keeping Wenna in the dark was our hardest call, and Entire recorded it. A dataset per villager meant a grudge couldn't reach Mara's cousin. One shared graph leaked, because Mara is a node everyone sees. So: one graph, a node set per villager, and a seal after every cognify. Entire's review agents caught our UI overclaiming what improve did, and we fixed it. And the town historian answers from that same checkpoint."* | **Mandatory 4** (tried / learned / changed) · Use of Entire 15% · **App explains its own development bonus** · **Entire Trails bonus** |
| **1:38–1:50**<br>**DEPTH + SECURITY MONTAGE** (about 2.5 s a shot, each labelled) | 1. Claude Code calls the **Grudge MCP server**'s `recall_town`: *"what does Bram remember?"*<br>2. `hollowbrook_ontology.owl` next to the gossip graph panel<br>3. **Cognee off**: villagers go flat<br>4. `snyk code test`: **6 Low → 0** (commit `dd03b9c`)<br>5. `snyk test` on dependencies: **0 open** (17 triaged in `.snyk`), then **app-security-score** running in Docker | *"A drop-in SDK and an MCP server over the same graph, grounded in our own ontology. Switch Cognee off and the town goes flat. We ran Snyk on our code and our dependencies, plus Snyk's security scorer in Docker: path fixes took our code from six findings to zero, and every upstream dependency issue was traced and triaged. Zero open vulnerabilities."* | Technical execution · **MCP bonus** · **Ontology bonus** · **Mandatory 5** · **Security 5% + Snyk bonus** |
| **1:50–2:00**<br>**CLOSE** | The three townsfolk wander the square, captioned *"+3 villagers: 13 lines of lore, 0 lines of reaction code (commit 9e12394)"*. Then a low hero shot of the gate at dusk, the team on camera, and the end card: **GRUDGE · Characters that never forget · Track 7 · github.com/Jynx-hub/grudge · Checkpoint 01M9XRD20RT84STP6ZDRRKS62H** | *"We added three new villagers with thirteen lines of lore and no new code, and they gossip like everyone else. Grudge: insult one baker, and the whole town remembers."* | Real-world impact (measured in our own build) · a clear ending |

The VO comes to about 310 words. If a rehearsal runs long, cut the Mara apology first and the ontology shot second.

---

## Coverage check

| Item | Weight | Where it's shown |
|---|---|---|
| Depth of Cognee integration | 25% | 0:34 multi-hop recall after a restart · 0:58 all four operations · stars derived from recalls · Cognee-off shot |
| Technical execution | 25% | One unbroken working run (0:34–1:14) · MCP, ontology, tests in the montage |
| Real-world impact | 20% | 0:16: who (indie and solo devs), the bottleneck, market size and the writing cost (≈1 writer-year) · 0:36 and 1:50: measured in our own build (0 reaction scripts; +3 villagers from 13 lines of lore) |
| Use of Entire | 15% | 1:14 checkpoint (tried / learned / changed) + Trail finding acted on + Aldous |
| Demo & storytelling | 10% | Payoff-first cold open, before/after on one character, visible memory, end card |
| Security | 5% | 1:38 Snyk Code 6 → 0, dependencies 0 open, app-security-score in Docker |
| Mandatory 1: two sources | – | Say it at the judging table: `town_lore` + `witnessed_events`, shown in the graph panel |
| Mandatory 2–5 | – | 0:34, 0:34, 1:14, 1:38 |
| Bonuses | 9 / 9 | Aldous ✓ · improve ✓ · MCP ✓ (Grudge's own server, see Q&A) · ontology ✓ · multi-agent ✓ · actions ◐ (in-game only) · Trails ✓ · visible memory ✓ · Snyk ✓ |

---

## Before recording

1. **Use the real backend with `/?mock=0`** so fake data can never show up. Reset the town before each take.
2. **Record the cold open separately:** play until five stars. Never attempt it live, because it needs several villagers re-asked after gossip spreads.
3. **Stop the always-on LaunchAgent before the restart take.** The store is single-writer.
4. **Never press Ctrl+C before the event says `stored`** (about 20 s).
5. Cache the page once beforehand (Three.js comes from a CDN), turn on Do Not Disturb, use a clean browser profile, and set the screen to 1440×900.
6. Read `entire checkpoint explain 01M9XRD20RT84STP6ZDRRKS62H --full` once before recording, so no keys or private text show.
7. Pre-record the montage clips. Burn in subtitles. Drop the music entirely during the restart shot.
8. Keep a backup take (`grudge-demo-backup.mov`) for the live slot.

## Security wording (keep it accurate)

- **Say "zero open vulnerabilities" or "zero open findings."** Don't say "zero vulnerabilities" alone.
- **Why:** the 17 dependency issues are still in Cognee's upstream packages. They show as 0 open because each one is ignored in `.snyk` with a written reason and an expiry of 2027-01-15. A judge who runs the scorer or reads `SECURITY.md` will see them.
- The numbers that are fully fixed: **Snyk Code went from 6 Low to 0** after `dd03b9c` confined the env and CLI paths.
- **Note:** `SECURITY.md` on main still says the 6 code findings are open, because it was written before `dd03b9c`. Update it before judging so it doesn't contradict the video.

## Live version (judging table or stage)

- Run the same order with the same lines. Open on a screenshot of the five-star march-out instead of the video clip.
- Replace the montage with one architecture slide (game → `grudge.react()` → Cognee graph with node sets → seal) plus the Snyk before/after.
- **Split the roles:** one person drives, one narrates.

**Likely judge questions:**
- *"Isn't this just prompt stuffing?"* No. After a restart the context is empty. Bram's price comes from a graph hop, and `memories_used` shows which memories.
- *"Latency?"* A recall takes under 1 s and the decision about 4 s. Cognify runs in the background, so play never blocks.
- *"Why not the official `cognee-mcp`?"* Its generic tools can't scope memory per character, so any client could read everyone's memory.
- *"Is the wanted level just a counter?"* No. Commit `db25317` explicitly rejected a counter: it would keep working with Cognee off. The stars are derived from each villager's own recall.
- *"Measurable time saved?"*
  - **Our own build:** 9 characters react from 2 short source files, with zero reaction scripts. Adding Pip, Tamsin and Fen took 13 lines of lore and no reaction code (`9e12394`), and no character name appears in our logic.
  - **The cost we remove:** Hades' 305,433 words, at a game designer's full-time rate of about 1,200 words a day, is about 255 writer-days, roughly a year of one writer's full-time work. Call it an estimate, and say it's for all of their dialogue, not only reactions.
  - Grudge doesn't replace writers. It removes the reaction scripting: who remembers what, and how that changes prices and lines.
- *"Who else benefits?"* Players. In a small study of an LLM-driven game (28 players), players noticed and complained when characters forgot earlier statements. The sample is small, so don't quote a percentage.

## Impact sources

- **Hades, under 20 people:** [GDC talk abstract](https://www.gdcvault.com/play/1026975/)
- **Hades, 21,020 voiced lines and 305,433 words:** [Nintendo Life](https://www.nintendolife.com/news/2020/12/supergiant_shares_hades_voiceover_stats_charon_hardly_gets_a_word_in)
- **21% of developers work solo:** [2025 GDC State of the Industry survey](https://investgame.net/wp-content/uploads/2025/03/0794a269-d5c4-4994-9bcf-8c5730d0815e_2025_GDC_State_of_the_Game_Industry_report-1.pdf). Per the team rule, call it "a 2025 industry survey of 3,000+ developers" on screen.
- **19,000+ new PC games in 2025:** [KitGuru](https://www.kitguru.net/gaming/joao-silva/steam-data-shows-over-19000-games-released-in-2025/). The figure counts Steam releases; on screen it says "new PC games", per the team rule against naming companies.
- **About 1,200 words a day for a full-time game writer:** [a game designer's blog, "How Many Words per Day?"](https://www.mtblackgames.com/blog/9aubd3cx7zzfwkd2fj9w6mbs21v0wa). Game developers on forums commonly report 1,000–1,500 a day ([itch.io](https://itch.io/post/8621085)).
- **Players notice when NPCs forget:** [arXiv 2404.17027](https://arxiv.org/pdf/2404.17027)
- No published study gives a time-saved figure for AI-generated NPC reactions. The one major studio tool announced for this gave no numbers. That's why the ≈1 writer-year is derived and labelled as an estimate.
