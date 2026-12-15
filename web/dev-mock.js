// MOCK backend for the Dev Console. Loaded only in mock mode (see dev.js). It
// stands in for /api/dev/* so the page can be clicked through with no server:
// the presets, the rules text, the remembered events and the world preview
// below are fake copies kept ONLY for mock mode. The real answers come from
// grudge/tuning.py and grudge/dev_api.py, and nothing here is saved anywhere.
(function () {
  "use strict";

  const Grudge = (window.Grudge = window.Grudge || {});
  const READ_DELAY_MS = 120;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const clone = (value) => JSON.parse(JSON.stringify(value));

  const NORMAL = {
    difficulty: "normal",
    grudge: { price_markup: 2, refuse_after: 3, apology_relief: 0.5, favor_relief: 0.35, temperament: {} },
    gossip: { hops: 1, pass_on_chance: 1, carried_by: [] },
    reaction_rate: { insult: 1, apologize: 1, favor: 1, other: 0.3 },
    smarts: { memory_depth: 3, connects_dots: false },
  };
  const PRESETS = {
    forgiving: {
      difficulty: "forgiving",
      grudge: { price_markup: 1.25, refuse_after: 0, apology_relief: 1, favor_relief: 0.75, temperament: {} },
      gossip: { hops: 1, pass_on_chance: 0.5, carried_by: [] },
      reaction_rate: { insult: 0.6, apologize: 1, favor: 1, other: 0.1 },
      smarts: { memory_depth: 2, connects_dots: false },
    },
    normal: NORMAL,
    ruthless: {
      difficulty: "ruthless",
      grudge: { price_markup: 3, refuse_after: 1, apology_relief: 0.2, favor_relief: 0.15, temperament: {} },
      gossip: { hops: 2, pass_on_chance: 1, carried_by: [] },
      reaction_rate: { insult: 1, apologize: 0.5, favor: 0.7, other: 0.8 },
      smarts: { memory_depth: 8, connects_dots: true },
    },
  };

  const CURRENT_RULES = [
    "## Gossip rules",
    "",
    "- MOCK · When a character witnesses an event, they remember it.",
    "- MOCK · Characters tell close friends and family what they witnessed, so a grudge can reach someone who was never there.",
    "- MOCK · A character who holds a grudge may refuse to sell, raise prices (often doubling them), or ban the offender.",
    "- MOCK · An apology or a favor can soften a grudge.",
    "",
  ].join("\n");

  // The same shape memory.live_records() returns: who saw it, who they told.
  const RECORDS = [
    { id: "mock-1", at: "day 1, morning", witness: "Mara", told: ["Bram", "Oswin"], text: "MOCK · The player insulted Mara to her face, calling her bread stale garbage. Mara felt humiliated." },
    { id: "mock-2", at: "day 1, noon", witness: "Bram", told: [], text: "MOCK · The player asked Bram the price of a steel sword and walked off without buying." },
    { id: "mock-3", at: "day 1, evening", witness: "Wenna", told: ["Aldous"], text: "MOCK · The player did Wenna a favor: carried her herb baskets up from the river." },
  ];

  const SALTMARSH = {
    title: "MOCK · Saltmarsh Port Lore (sample world for the Grudge Dev Console)",
    characters: [
      { name: "Captain Rook", role: "harbourmaster", emoji: "⚓", wares: [{ item: "docking permit", base_price: 10 }] },
      { name: "Nell", role: "shipwright", emoji: "🔨", wares: [{ item: "hull repair", base_price: 30 }, { item: "oars", base_price: 4 }, { item: "tar bucket", base_price: 2 }] },
      { name: "Tobias", role: "fishmonger", emoji: "🐟", wares: [{ item: "herring", base_price: 1 }, { item: "crab", base_price: 3 }, { item: "smoked eel", base_price: 5 }] },
      { name: "Sable", role: "smuggler", emoji: "🗝️", wares: [{ item: "spiced rum", base_price: 6 }, { item: "silk bolt", base_price: 18 }, { item: "forged pass", base_price: 40 }] },
      { name: "Old Finch", role: "lighthouse keeper", emoji: "🔦", wares: [] },
    ],
    checks: [
      { section: "Characters", required: true, entries: 5 },
      { section: "Family tree and relationships", required: true, entries: 5 },
      { section: "Gossip rules", required: true, entries: 4 },
      { section: "Shops and base prices", required: false, entries: 5 },
      { section: "Town map symbols", required: false, entries: 5 },
    ],
    ready: true,
    load: { seconds: 65, billed: true, wired: false },
  };

  function same(a, b) {
    if (a === b) return true;
    if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => same(a[key], b[key]));
  }

  function normalize(tuning) {
    const knobs = (t) => ({ ...t, difficulty: null });
    const match = Object.keys(PRESETS).find((name) => same(knobs(PRESETS[name]), knobs(tuning)));
    return { ...clone(tuning), difficulty: match || "custom" };
  }

  // A port of grudge/tuning.py render_rules, for mock mode only.
  function renderRules(tuning) {
    const { grudge, gossip, reaction_rate: rate, smarts } = tuning;
    const number = (value) => String(Number(value.toFixed(2)));
    const often = (share) => {
      const tenths = Math.round(share * 10);
      return tenths >= 10 ? "always" : tenths <= 0 ? "never" : `about ${tenths} times in 10`;
    };
    const relief = (what, share) => {
      const percent = Math.round(share * 100);
      if (percent >= 100) return `${what} clears a grudge completely`;
      if (percent <= 0) return `${what} does not soften a grudge`;
      return `${what} takes away about ${percent}% of a grudge`;
    };
    const held = (action, share) => {
      if (share >= 0.95) return `A character always holds on to ${action}.`;
      if (share <= 0.05) return `A character never holds on to ${action}.`;
      return `A character holds on to ${action} ${often(share)}; the rest of the time they shrug it off.`;
    };
    const ties = gossip.carried_by.map((label) => label.replace(/_/g, " ").trim());
    const listeners = ties.length ? `anyone they are tied to as ${ties.join(", ")}` : "close friends and family";

    const lines = [
      "When a character witnesses an event, they remember it.",
      held("an insult", rate.insult),
      held("an apology", rate.apologize),
      held("a favor", rate.favor),
      held("small talk and other minor things the player does", rate.other),
    ];
    const told = `Characters tell ${listeners} what they witnessed`;
    if (gossip.pass_on_chance >= 0.95) lines.push(`${told}, so a grudge can reach someone who was never there.`);
    else if (gossip.pass_on_chance <= 0.05) lines.push("Characters keep what they witnessed to themselves: nobody is told.");
    else lines.push(`${told} ${often(gossip.pass_on_chance)}, so a grudge can reach someone who was never there.`);
    if (gossip.pass_on_chance > 0.05) {
      if (gossip.hops === 1) lines.push("Word stops there: someone who was only told does not pass it on.");
      else lines.push(`Whoever is told passes it on ${gossip.hops === 2 ? "once more" : "twice more"}, each to their own ${listeners}.`);
    }
    const price = grudge.price_markup > 1 ? `charges the offender ${number(grudge.price_markup)} times the normal price` : "does not change their prices";
    const refusal =
      grudge.refuse_after === 0
        ? "They never refuse to sell."
        : grudge.refuse_after === 1
          ? "After a single offence they refuse to sell and ban the offender."
          : `After ${grudge.refuse_after} offences they refuse to sell and ban the offender.`;
    lines.push(`A character who holds a grudge ${price}. ${refusal}`);
    lines.push(`${relief("An apology", grudge.apology_relief)}; ${relief("a favor", grudge.favor_relief)}.`);
    const events = smarts.memory_depth === 1 ? "the last thing" : `the last ${smarts.memory_depth} things`;
    lines.push(`When deciding how to treat someone, a character weighs ${events} they know that person did.`);
    if (smarts.connects_dots) lines.push("Repeated offences add up, and a wrong done to one member of a family counts with the whole family.");
    for (const [name, lean] of Object.entries(grudge.temperament)) {
      if (lean >= 0.34) lines.push(`${name} is vindictive: their grudges hit harder and soften more slowly than most.`);
      else if (lean <= -0.34) lines.push(`${name} is forgiving: their grudges are milder and soften faster than most.`);
    }
    return `## Gossip rules\n\n${lines.map((line) => `- MOCK · ${line}`).join("\n")}\n`;
  }

  Grudge.createDevMock = function createDevMock() {
    let current = clone(NORMAL);

    const view = () => ({
      tuning: clone(current),
      presets: clone(PRESETS),
      rules: renderRules(current),
      current_rules: CURRENT_RULES,
      published: false,
      publish: { status: "idle", error: null, seconds: 20, billed: true },
    });

    return {
      async tuning() {
        await wait(READ_DELAY_MS);
        return view();
      },

      async saveTuning(tuning) {
        await wait(READ_DELAY_MS);
        current = normalize(tuning);
        return view();
      },

      async scope(name) {
        await wait(READ_DELAY_MS);
        const witnessed = [];
        const heard = [];
        const missed = [];
        for (const record of RECORDS) {
          const entry = { id: record.id, at: record.at, text: record.text };
          if (record.witness === name) witnessed.push({ ...entry, told: record.told });
          else if (record.told.includes(name)) heard.push({ ...entry, from: record.witness });
          else missed.push({ ...entry, witness: record.witness, told: record.told });
        }
        const own = (witnessed.length + heard.length) * 4;
        return { character: name, witnessed, heard, missed, nodes: { lore: 38, own, graph: 38 + RECORDS.length * 4 } };
      },

      // The mock cannot read a lore file: it only knows the bundled sample.
      async previewWorld() {
        await wait(READ_DELAY_MS);
        return clone(SALTMARSH);
      },
    };
  };
})();
