# Impact: why indie devs need Grudge

## Paste into [IMPACT_NUMBER] (recommended)

> One of the most acclaimed indie games, Hades, was made by a team of fewer than 20 people. They wrote 21,000 voiced lines by hand so characters would react to what the player did. Today 1 in 5 game developers works completely alone. Grudge gives them characters that remember, gossip and hold grudges, with zero hand-written reaction scripts.

## Shorter versions
- **One line:** "A team of fewer than 20 hand-wrote 21,000 lines so their characters would remember you. 1 in 5 developers works alone. Grudge makes characters remember with zero scripts."
- **Market size:** "About 19,000 games came out on Steam in 2025, most of them from small teams that can't afford a writers' room. Grudge turns memory into a drop-in SDK: `grudge.react()`."

## The numbers, with sources

| Claim | Number | Source |
|---|---|---|
| Hades' studio size | **fewer than 20 employees** | GDC talk abstract: https://www.gdcvault.com/play/1026975/ |
| Hades' voiced dialogue | **21,020 voiced lines, 305,433 words**, across 30 characters | The studio's own infographic, reported at https://www.nintendolife.com/news/2020/12/supergiant_shares_hades_voiceover_stats_charon_hardly_gets_a_word_in |
| Hades II's script | **over 30,000 voice lines, 400,000+ words**, about 50% more than the original | https://www.gamesradar.com/games/hades/hades-2-has-an-epic-script-of-over-400-000-words-and-30-000-voice-lines-around-50-percent-more-than-the-original-roguelike |
| Developers who work solo | **21%** in 2025, up from 18% in 2024. More developers now work alone than in studios of 500+. | GDC 2025 State of the Game Industry (3,000+ respondents): https://investgame.net/wp-content/uploads/2025/03/0794a269-d5c4-4994-9bcf-8c5730d0815e_2025_GDC_State_of_the_Game_Industry_report-1.pdf |
| Indie studio size | **More than half** of indie developers work at studios of 20 or fewer | same GDC 2025 report |
| Games released | **19,000+** on Steam in 2025 | https://www.kitguru.net/gaming/joao-silva/steam-data-shows-over-19000-games-released-in-2025/ |
| A text-heavy indie RPG | Disco Elysium: **about 1 million words**, hard to see without three playthroughs | https://www.dualshockers.com/disco-elysium-script-length-one-million-words/ |
| The big-budget ceiling | Baldur's Gate 3: **2 million+ words** | https://gamingbolt.com/baldurs-gate-3-script-is-roughly-2-million-words-long-new-origin-character-revealed/amp |

## Coverage of the task's checklist (`task.md`, task 2)

### Hand-written dialogue in the big games it names
| Game | Dialogue | Source |
|---|---|---|
| Skyrim | about **60,000 lines** | https://www.pcgamer.com/starfield-has-twice-as-much-dialog-as-skyrim |
| Starfield | **250,000+ lines** (Todd Howard, Oct 2022) | https://purexbox.com/news/2022/10/todd-howard-starfield-has-over-250000-lines-of-dialogue |
| Red Dead Redemption 2 | about **500,000 lines**, 1,200 actors, a story script of about 2,000 pages (Dan Houser, 2018) | https://www.gamesradar.com/red-dead-redemption-2-has-a-60-hour-story-500000-lines-of-dialogue |
| Baldur's Gate 3 | **2 million+ words** and about **17,000 possible outcomes** | https://gamingbolt.com/baldurs-gate-3-script-is-roughly-2-million-words-long-new-origin-character-revealed/amp · https://www.gamesradar.com/games/baldur-s-gate/after-baldurs-gate-3-player-painstakingly-calculates-how-much-spoken-dialogue-larian-included-in-its-d-and-d-rpg-director-admits-they-didnt-actually-know-themselves-which-i-think-was-for-the-better |

### The labor behind it (writer and designer effort)
There's **no sourced figure for writer-hours**, so we don't claim one. These are documented signs of the effort involved:
- **Baldur's Gate 3:** a lead writer had to play through **18 times** to test every branch of a single story. https://80.lv/articles/baldur-s-gate-3-lead-writer-needed-to-play-it-18-times-to-test-every-branch-of-a-single-story
- **Baldur's Gate 3:** the team was about **10 times** the size of the one behind its predecessor, spread across 7 studios, and spent **years** on story and characters. https://pcgamer.com/larians-baldurs-gate-3-team-is-10-times-bigger-than-when-it-made-divinity-original-sin · https://www.gamesradar.com/games/rpg/divinity-original-sins-story-was-done-in-three-days-or-something-but-the-baldurs-gate-3-team-now-spend-years-discussing-story-and-trying-to-develop-characters
- **Disco Elysium:** the team wrote so much (about 1 million words) that it **broke their branching-dialogue software**. https://www.pcgamer.com/games/rpg/disco-elysium-had-so-much-text-it-broke-the-branching-narrative-software-we-were-writing-too-much

### Indie team sizes
Covered above: Hades' team of fewer than 20, 21% of developers solo, and more than half of indies at studios of 20 or fewer (GDC 2025).

### How players react to NPCs that forget them (weak evidence; don't put a number on stage)
- A small academic study of an LLM-driven game (28 players) found **players noticed and complained when NPCs forgot earlier statements**. Its sample is too small for a pitch statistic. https://arxiv.org/pdf/2404.17027
- No credible large player survey turned up. Make this point qualitatively ("players notice when characters forget them") rather than with a percentage.

## How the argument works
1. **Reactivity is what players love.** The best-known indie example, Hades, wrote thousands of lines whose only job is to react to what the player just did.
2. **It costs a lot of writing.** Even a team of fewer than 20 needed 21,000 lines, and the sequel needed 30,000.
3. **Most developers don't have that team.** 21% work alone, and more than half of indies are at studios of 20 or fewer.
4. **Grudge removes the scripting.** Characters recall what they saw or were told from a knowledge graph and decide how to react at runtime. A grudge spreads through family and friends without a single hand-written reaction.

## Be careful saying
- The 21,000 lines are **all** of Hades' voiced lines, not only reactions to the player. Say "so characters would react to what you did", not "21,000 reaction lines".
- Don't claim Grudge **replaces writers**. It removes the *reaction scripting*: who remembers what, and how that changes prices and lines.
- **Don't name companies** in submitted material, per the team rule. Game titles are fine. The GDC report can be called "a 2025 industry survey of 3,000+ developers".
- **Not used, sources too weak:**
  - A widely repeated "76% of players want smarter NPCs" figure, which cites no original study.
  - Freelance writing rates per word: forum posts only, ranging from $0.03 to $1.50 a word.
