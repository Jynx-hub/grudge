// Grudge Dev Console. What a game dev looks at: tune the NPCs, see what each one
// knows, copy the integration code, preview a world of their own.
//
// The cast and the graph come from the game's own API (api.js). The tuning, the
// per-character scope and the world preview come from /api/dev/* (or dev-mock.js
// in mock mode). The page changes nothing in the game: a tuning is saved and
// rendered as lore text, not published to Cognee.
(function () {
  "use strict";

  const Grudge = window.Grudge;
  const $ = (id) => document.getElementById(id);
  const pretty = Grudge.prettifyLabel;

  const TIMEOUT_MS = 20000;
  const SAVE_DELAY_MS = 250;
  // What the tuning model accepts as a tie label (grudge/tuning.py TieLabel).
  const TIE_LABEL = /^[A-Za-z][A-Za-z_ ]{0,39}$/;

  const S = {
    mode: "wait",
    dev: null,
    cast: [],
    graph: { nodes: [], edges: [] },
    tuning: null,
    presets: {},
    rules: "",
    currentRules: "",
    shownRules: null, // the rule lines on screen, to mark what a knob just changed
    ties: [], // [{a, b, label, path}] between cast members, read from the graph
    nodeOf: new Map(), // cast name -> graph node id
    shownNodes: new Set(), // graph node ids the projection draws: the cast and their families
    graphView: null,
    saveTimer: null,
    saving: false,
    saveAgain: false, // a knob moved while a save was in flight
    inspected: null,
    snippet: "python",
  };

  // ───────── small helpers ─────────

  // Builds an element. Children and `text` are inserted as text, never as HTML.
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value);
    }
    node.append(...children.filter((child) => child != null));
    return node;
  }

  const num = (value) => String(Number(Number(value).toFixed(2)));
  const percent = (share) => `${Math.round(share * 100)}%`;
  const plural = (count, word, many) => `${count} ${count === 1 ? word : many || word + "s"}`;

  function often(share) {
    const tenths = Math.round(share * 10);
    if (tenths >= 10) return "always";
    if (tenths <= 0) return "never";
    return `${tenths} in 10`;
  }

  function bullets(markdown) {
    return String(markdown || "")
      .split("\n")
      .filter((line) => line.startsWith("- "))
      .map((line) => line.slice(2).trim());
  }

  function showError(message) {
    const box = $("page-error");
    box.textContent = message;
    box.hidden = !message;
  }

  // ───────── the knobs ─────────

  const GROUPS = [
    {
      group: "grudge",
      title: "Grudge strength",
      hint: "What a grudge does to the player, and what buys it back.",
      knobs: [
        { key: "price_markup", label: "Price under a grudge", min: 1, max: 5, step: 0.25, show: (v) => `×${num(v)}` },
        {
          key: "refuse_after",
          label: "Refuses to sell after",
          min: 0,
          max: 5,
          step: 1,
          show: (v) => (v === 0 ? "never" : plural(v, "offence")),
        },
        { key: "apology_relief", label: "An apology takes away", min: 0, max: 1, step: 0.05, show: percent },
        { key: "favor_relief", label: "A favor takes away", min: 0, max: 1, step: 0.05, show: percent },
      ],
    },
    {
      group: "gossip",
      title: "Gossip spread",
      hint: "How far and how reliably word travels through the town.",
      knobs: [
        { key: "hops", label: "Word is passed on", min: 1, max: 3, step: 1, show: (v) => plural(v, "hop") },
        { key: "pass_on_chance", label: "A witness tells someone", min: 0, max: 1, step: 0.05, show: often },
      ],
    },
    {
      group: "reaction_rate",
      title: "Reaction rate",
      hint: "How often a witness holds on to each kind of action instead of shrugging it off.",
      knobs: [
        { key: "insult", label: "An insult", min: 0, max: 1, step: 0.05, show: often },
        { key: "apologize", label: "An apology", min: 0, max: 1, step: 0.05, show: often },
        { key: "favor", label: "A favor", min: 0, max: 1, step: 0.05, show: often },
        { key: "other", label: "Small talk and minor things", min: 0, max: 1, step: 0.05, show: often },
      ],
    },
    {
      group: "smarts",
      title: "Smarter NPCs",
      hint: "How much a character brings to bear when deciding.",
      knobs: [
        { key: "memory_depth", label: "Events weighed per decision", min: 1, max: 10, step: 1, show: (v) => String(v) },
        { key: "connects_dots", label: "Connects the dots", toggle: true, note: "Repeat offences add up; a family takes it together." },
      ],
    },
  ];

  const LEANS = [
    { value: -1, label: "Forgiving" },
    { value: 0, label: "Like most" },
    { value: 1, label: "Vindictive" },
  ];

  function renderPresets() {
    const current = S.tuning.difficulty;
    $("presets").replaceChildren(
      ...Object.keys(S.presets).map((name) =>
        el("button", {
          type: "button",
          class: "seg",
          text: name[0].toUpperCase() + name.slice(1),
          "aria-pressed": String(name === current),
          onclick: () => applyPreset(name),
        })
      )
    );
    $("difficulty-note").textContent = current === "custom" ? "Custom" : "";
  }

  function applyPreset(name) {
    S.tuning = JSON.parse(JSON.stringify(S.presets[name]));
    renderPresets();
    renderKnobs();
    tuningChanged();
  }

  function slider(group, knob) {
    const id = `knob-${group}-${knob.key}`;
    const value = S.tuning[group][knob.key];
    if (knob.toggle) {
      const box = el("input", { type: "checkbox", id, checked: Boolean(value) });
      box.addEventListener("change", () => {
        S.tuning[group][knob.key] = box.checked;
        tuningChanged();
      });
      return el("div", { class: "knob knob-toggle" }, box, el("label", { htmlFor: id, text: knob.label }), el("span", { class: "knob-note", text: knob.note }));
    }
    const output = el("output", { htmlFor: id, text: knob.show(value) });
    const range = el("input", { type: "range", id, min: knob.min, max: knob.max, step: knob.step });
    range.value = value; // after min, max and step, or the browser clamps it against the defaults
    range.addEventListener("input", () => {
      S.tuning[group][knob.key] = Number(range.value);
      output.textContent = knob.show(Number(range.value));
      tuningChanged();
    });
    return el("div", { class: "knob" }, el("label", { htmlFor: id, text: knob.label }), output, range);
  }

  function temperamentRows() {
    const leans = S.tuning.grudge.temperament;
    return S.cast.map((person) => {
      const lean = leans[person.name] || 0;
      const row = el("div", { class: "lean", role: "group", "aria-label": `${person.name}'s temperament` });
      row.append(
        el("span", { class: "lean-name", text: `${person.emoji || ""} ${person.name}`.trim() }),
        el(
          "div",
          { class: "segmented segmented-small" },
          ...LEANS.map((option) =>
            el("button", {
              type: "button",
              class: "seg",
              text: option.label,
              "aria-pressed": String(Math.sign(lean) === option.value),
              onclick: () => {
                if (option.value === 0) delete leans[person.name];
                else leans[person.name] = option.value;
                for (const button of row.querySelectorAll(".seg")) {
                  button.setAttribute("aria-pressed", String(button.textContent === option.label));
                }
                tuningChanged();
              },
            })
          )
        )
      );
      return row;
    });
  }

  function tieBoxes() {
    const inGraph = new Set(S.ties.map((tie) => tie.label).filter((label) => TIE_LABEL.test(label)));
    const chosen = S.tuning.gossip.carried_by;
    // A saved tie the graph does not hold stays listed, or there would be no way to untick it.
    const labels = [...new Set([...inGraph, ...chosen])].sort();
    if (!labels.length) {
      return [el("p", { class: "hint", text: "The graph holds no ties between characters yet, so there is nothing to pick from." })];
    }
    const boxes = labels.map((label) => {
      const id = `tie-${label.replace(/[^A-Za-z]/g, "-")}`;
      const box = el("input", { type: "checkbox", id, checked: chosen.includes(label) });
      box.addEventListener("change", () => {
        const next = new Set(S.tuning.gossip.carried_by);
        if (box.checked) next.add(label);
        else next.delete(label);
        S.tuning.gossip.carried_by = labels.filter((each) => next.has(each));
        tuningChanged();
      });
      const name = inGraph.has(label) ? pretty(label) : `${pretty(label)} · not in the graph`;
      return el("span", { class: "tie" }, box, el("label", { htmlFor: id, text: name }));
    });
    return [
      el("div", { class: "ties" }, ...boxes),
      el("p", { class: "hint", text: "These are the ties found in the graph. Pick none and the lore's own wording stays: close friends and family." }),
    ];
  }

  function renderKnobs() {
    $("knobs").replaceChildren(
      ...GROUPS.map(({ group, title, hint, knobs }) => {
        const panel = el("section", { class: "panel" }, el("h2", { text: title }), el("p", { class: "hint", text: hint }));
        panel.append(...knobs.map((knob) => slider(group, knob)));
        if (group === "grudge") panel.append(el("h3", { text: "Temperament, per character" }), ...temperamentRows());
        if (group === "gossip") panel.append(el("h3", { text: "Ties that carry gossip" }), ...tieBoxes());
        return panel;
      })
    );
  }

  // A knob moved: the projection follows at once, the rules after the save answers.
  function tuningChanged() {
    renderProjection();
    clearTimeout(S.saveTimer);
    setSaveState("saving…");
    S.saveTimer = setTimeout(saveTuning, SAVE_DELAY_MS);
  }

  // One save at a time, so the file always ends up holding the latest knobs.
  async function saveTuning() {
    if (S.saving) {
      S.saveAgain = true;
      return;
    }
    S.saving = true;
    try {
      const view = await S.dev.saveTuning(S.tuning);
      if (!S.saveAgain) {
        S.tuning.difficulty = view.tuning.difficulty;
        S.rules = view.rules;
        renderPresets();
        renderRules();
        setSaveState(
          S.mode === "mock" ? "MOCK · kept in this page only" : "Saved to .grudge_tuning.json · the game is unchanged"
        );
      }
    } catch (err) {
      if (!S.saveAgain) setSaveState(err.message, true);
    } finally {
      S.saving = false;
      if (S.saveAgain) {
        S.saveAgain = false;
        saveTuning();
      }
    }
  }

  function setSaveState(text, failed) {
    const state = $("save-state");
    state.textContent = text;
    state.classList.toggle("is-error", Boolean(failed));
  }

  function renderRules() {
    const next = bullets(S.rules);
    const before = S.shownRules;
    $("rules-current").replaceChildren(...bullets(S.currentRules).map((line) => el("li", { text: line })));
    $("rules-next").replaceChildren(
      ...next.map((line) => el("li", { text: line, class: before && !before.includes(line) ? "is-fresh" : "" }))
    );
    S.shownRules = next;
    $("rules-note").textContent = `${plural(next.length, "rule")} · not published`;
    if (!$("publish-note").hidden) describePublish();
  }

  function describePublish() {
    $("publish-note").textContent =
      `Dry run. Publishing would replace the "Gossip rules" section of the lore with these ${plural(bullets(S.rules).length, "rule")} ` +
      "in the town's Cognee dataset (node set town_lore) and rebuild the graph, a metered cognify. " +
      "This build stops before that step: your tuning is saved, and the game keeps running on the rules on the left.";
  }

  // ───────── projection ─────────

  // Who is tied to whom, read from /api/graph: a direct edge between two cast
  // members, or two cast members attached to the same family node.
  function readTies() {
    const names = new Map(S.cast.map((person) => [person.name.toLowerCase(), person.name]));
    const who = new Map();
    const families = new Set();
    for (const node of S.graph.nodes || []) {
      const id = String(node.id);
      const name = names.get(String(node.label || "").toLowerCase()) || names.get(id.toLowerCase());
      if (name) who.set(id, name);
      else if (Grudge.kindOfNode(node.type) === "family") families.add(id);
    }

    const ties = [];
    const seen = new Set();
    const add = (a, b, label, path) => {
      const key = `${[a, b].sort().join("|")}|${label}`;
      if (a === b || seen.has(key)) return;
      seen.add(key);
      ties.push({ a, b, label: String(label || ""), path });
    };
    const members = new Map();
    const join = (family, person, label) => {
      if (!members.has(family)) members.set(family, []);
      members.get(family).push({ id: person, label });
    };
    for (const edge of S.graph.edges || []) {
      const source = String(edge.source);
      const target = String(edge.target);
      if (who.has(source) && who.has(target)) add(who.get(source), who.get(target), edge.label, [source, target]);
      else if (who.has(source) && families.has(target)) join(target, source, edge.label);
      else if (who.has(target) && families.has(source)) join(source, target, edge.label);
    }
    for (const [family, list] of members) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          add(who.get(list[i].id), who.get(list[j].id), list[i].label, [list[i].id, family, list[j].id]);
        }
      }
    }
    S.ties = ties;
    S.nodeOf = new Map([...who].map(([id, name]) => [name, id]));
    S.shownNodes = new Set([...who.keys(), ...families]);
  }

  // Breadth-first along the ties the tuning lets gossip use: name -> {hop, via, tie}.
  function reachFrom(witness) {
    const { hops, pass_on_chance: chance, carried_by: carried } = S.tuning.gossip;
    const ties = carried.length ? S.ties.filter((tie) => carried.includes(tie.label)) : S.ties;
    const reach = new Map([[witness, { hop: 0, via: null, tie: null }]]);
    let frontier = [witness];
    for (let hop = 1; hop <= hops && chance > 0.05; hop++) {
      const next = [];
      for (const from of frontier) {
        for (const tie of ties) {
          const other = tie.a === from ? tie.b : tie.b === from ? tie.a : null;
          if (!other || reach.has(other)) continue;
          reach.set(other, { hop, via: from, tie });
          next.push(other);
        }
      }
      frontier = next;
    }
    return reach;
  }

  // The display band for a projected price. Same bands the game's mood labels use.
  function moodOf(outcome) {
    if (outcome.refuses) return "banned";
    if (outcome.price >= 1.5) return "hostile";
    if (outcome.price > 1.1) return "wary";
    return "calm";
  }

  function renderProjection() {
    if (!S.tuning) return;
    const witness = $("proj-target").value;
    const offences = Number($("proj-count").value);
    const { grudge, gossip, reaction_rate: rate, smarts } = S.tuning;
    const reach = witness ? reachFrom(witness) : new Map();
    const weighed = Math.min(offences, smarts.memory_depth);

    const outcomes = S.cast.map((person) => {
      const hit = reach.get(person.name);
      const chance = hit ? rate.insult * gossip.pass_on_chance ** hit.hop : 0;
      const holds = chance > 0.05;
      return {
        person,
        hit,
        chance,
        price: holds ? grudge.price_markup : 1,
        refuses: holds && grudge.refuse_after > 0 && weighed >= grudge.refuse_after,
        lean: grudge.temperament[person.name] || 0,
      };
    });
    outcomes.sort((x, y) => (x.hit ? x.hit.hop : 99) - (y.hit ? y.hit.hop : 99));

    $("proj-list").replaceChildren(
      ...outcomes.map((outcome) => {
        const { person, hit } = outcome;
        let how = "never hears of it";
        if (hit && hit.hop === 0) how = `witnesses it · holds on to it ${often(outcome.chance)}`;
        else if (hit) how = `hears it from ${hit.via} (${pretty(hit.tie.label)}) · ${often(outcome.chance)}`;
        const verdict = outcome.refuses ? "refuses" : `×${num(outcome.price)}`;
        const lean = outcome.lean > 0 ? " · hits harder" : outcome.lean < 0 ? " · milder" : "";
        return el(
          "li",
          { class: `proj-row mood-${moodOf(outcome)}${hit ? "" : " is-out"}` },
          el("span", { class: "proj-who", text: `${person.emoji || ""} ${person.name}`.trim() }),
          el("span", { class: "proj-how", text: how + (outcome.price > 1 || outcome.refuses ? lean : "") }),
          el("strong", { class: "proj-verdict", text: verdict })
        );
      })
    );

    const reached = outcomes.filter((outcome) => outcome.hit && outcome.hit.hop > 0).length;
    let note = `Word reaches ${reached} of the other ${S.cast.length - 1} characters.`;
    if (!S.ties.length) note = "The graph holds no ties between characters yet, so nobody else can hear of it.";
    else if (gossip.carried_by.length && !S.ties.some((tie) => gossip.carried_by.includes(tie.label))) {
      note = "None of the picked ties are in the graph, so nobody else can hear of it. Untick them under Gossip spread.";
    } else if (!gossip.carried_by.length) note += " No ties are picked, so the projection follows every tie in the graph.";
    if (offences > smarts.memory_depth) note += ` Only the last ${smarts.memory_depth} of the ${offences} offences are weighed.`;
    $("proj-note").textContent = note;

    // The same graph the game draws, cut down to the cast and their families, lit along the reach.
    const lit = [];
    for (const outcome of outcomes) {
      if (!outcome.hit) continue;
      const path = outcome.hit.tie ? outcome.hit.tie.path : [S.nodeOf.get(outcome.person.name)];
      for (const id of path) if (id && !lit.includes(id)) lit.push(id);
    }
    const moods = new Map(outcomes.map((outcome) => [outcome.person.name, moodOf(outcome)]));
    S.graphView.setData(
      {
        nodes: (S.graph.nodes || []).filter((node) => S.shownNodes.has(String(node.id))),
        edges: (S.graph.edges || []).filter(
          (edge) => S.shownNodes.has(String(edge.source)) && S.shownNodes.has(String(edge.target))
        ),
        highlight: lit.length > 1 ? lit : [],
      },
      S.cast.map((person) => ({ ...person, mood: moods.get(person.name) }))
    );
  }

  // ───────── inspect ─────────

  function renderInspectCast() {
    $("inspect-cast").replaceChildren(
      ...S.cast.map((person) =>
        el("button", {
          type: "button",
          class: "chip",
          text: `${person.emoji || ""} ${person.name}`.trim(),
          "aria-pressed": String(person.name === S.inspected),
          onclick: () => inspect(person.name),
        })
      )
    );
  }

  function memoryItems(entries, meta, empty) {
    if (!entries.length) return [el("li", { class: "memory-empty", text: empty })];
    return entries.map((entry) =>
      el("li", null, el("p", { text: entry.text }), el("span", { class: "memory-meta", text: meta(entry) }))
    );
  }

  const toldTo = (names) => (names && names.length ? `told ${names.join(", ")}` : "told nobody");

  async function inspect(name) {
    S.inspected = name;
    renderInspectCast();
    const status = $("inspect-status");
    status.hidden = false;
    status.classList.remove("notice-error");
    status.textContent = `Reading ${name}'s part of the graph…`;
    let scope;
    try {
      scope = await S.dev.scope(name);
    } catch (err) {
      if (S.inspected !== name) return;
      $("inspect-body").hidden = true;
      status.classList.add("notice-error");
      status.textContent = err.message;
      return;
    }
    if (S.inspected !== name) return; // another character was picked while this one loaded

    const known = scope.witnessed.length + scope.heard.length;
    const total = known + scope.missed.length;
    status.hidden = total > 0;
    status.textContent = "The town remembers nothing about the player yet. Do something in the game, then come back.";
    $("inspect-body").hidden = false;
    $("inspect-title").textContent = `${name} can recall ${known} of the ${plural(total, "thing")} the town remembers about the player`;
    $("inspect-nodes").replaceChildren(
      ...[
        ["Nodes in the shared graph", scope.nodes.graph],
        ["Common lore, open to everyone", scope.nodes.lore],
        [`Only in ${name}'s scope`, scope.nodes.own],
      ].flatMap(([label, value]) => [el("dt", { text: label }), el("dd", { text: String(value) })])
    );
    $("count-witnessed").textContent = String(scope.witnessed.length);
    $("count-heard").textContent = String(scope.heard.length);
    $("count-missed").textContent = String(scope.missed.length);
    $("list-witnessed").replaceChildren(
      ...memoryItems(scope.witnessed, (entry) => `${entry.at} · ${toldTo(entry.told)}`, `${name} has seen nothing the player did.`)
    );
    $("list-heard").replaceChildren(
      ...memoryItems(scope.heard, (entry) => `${entry.at} · from ${entry.from}`, `Nobody has told ${name} anything.`)
    );
    $("list-missed").replaceChildren(
      ...memoryItems(
        scope.missed,
        (entry) => `${entry.at} · ${entry.witness} saw it, ${toldTo(entry.told)}${entry.forgotten ? ` · ${name} forgot it` : ""}`,
        `Nothing has passed ${name} by.`
      )
    );
  }

  // ───────── connect ─────────

  const SNIPPETS = {
    python: {
      label: "Python SDK",
      note: "The SDK is the grudge package in this repo. Every call below is one the sample game makes.",
      code: ({ a, b }) => `import grudge
from grudge import memory, tuning

# Once: build the graph from your lore and past events (about 65 s).
memory.load_town()

# 1. An NPC witnesses something. Returns at once; gossip spreads in the background.
grudge.remember("${a}", "The player insulted ${a} to their face. ${a} felt humiliated.")

# 2. Any NPC decides how to treat the player, from a runtime recall of the graph.
decision = grudge.react("${b}", "The player asks to buy something.")
decision.price_multiplier   # 1.0 is the normal price
decision.refuse             # True if ${b} will not deal with the player
decision.line               # what ${b} says, in character
decision.memories_used      # the recalled facts behind the decision

# 3. Soften a grudge, or make one NPC forget.
grudge.apologize("${a}", "I am sorry for what I said.")
grudge.favor("${a}", "I swept the shop floor for nothing.")
grudge.drink_amnesia("${b}")

# Tune: the knobs on this page, as code. Rendered as lore, never as if-statements.
print(tuning.render_rules(tuning.PRESETS["ruthless"]))

grudge.flush()  # before your process exits`,
    },
    http: {
      label: "HTTP",
      note: "For an engine that is not Python: run the server next to your game and call it.",
      code: ({ b, base }) => `# Say or do something to an NPC. The reply is their decision.
curl -X POST ${base}/api/act \\
  -H 'Content-Type: application/json' \\
  -d '{"character": "${b}", "action": "I would like to buy something."}'
# {"decision": {"price_multiplier": ..., "refuse": ..., "line": "...", "memories_used": [...]},
#  "event_id": ...}

# Everyone's standing, and events on their way into the graph.
curl ${base}/api/state

# The memory graph, with the path the last decision recalled.
curl ${base}/api/graph

# This console's own routes.
curl ${base}/api/dev/tuning
curl ${base}/api/dev/scope/${b}`,
    },
    js: {
      label: "JavaScript",
      note: "The same HTTP call from a browser or Node game. This is all the sample game's page does.",
      code: ({ b, base }) => `async function talkTo(character, action) {
  const res = await fetch("${base}/api/act", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ character, action }),
  });
  if (!res.ok) throw new Error(\`Grudge answered \${res.status}\`);
  const { decision } = await res.json();
  return decision; // { price_multiplier, refuse, line, memories_used }
}

const decision = await talkTo("${b}", "I would like to buy something.");
if (decision.refuse) shop.close();
else shop.setPrices((base) => base * decision.price_multiplier);
npc.say(decision.line);`,
    },
    mcp: {
      label: "MCP",
      note: "Ships on the mcp branch (grudge/mcp_server.py): the same scoped memory for Claude Code or any MCP client.",
      code: ({ b }) => `// .mcp.json, read by Claude Code when it starts in the repo root
{
  "mcpServers": {
    "grudge": {
      "command": "../.venv/bin/python",
      "args": ["-m", "grudge.mcp_server"]
    }
  }
}

// Tools the server offers
recall_town(question, character?)   // a graph recall, scoped to one character if named
remember_event(text, witnesses)     // record an event those characters witnessed
town_graph()                        // what the graph holds right now
ask_aldous(question)                // the Town Historian, on how the town was built

// e.g. recall_town("What has the player done?", "${b}")`,
    },
  };

  function renderSnippet() {
    const withWares = S.cast.filter((person) => person.wares && person.wares.length);
    const names = (withWares.length >= 2 ? withWares : S.cast).map((person) => person.name);
    const context = {
      a: names[0] || "Mara",
      b: names[1] || names[0] || "Bram",
      base: window.location.protocol.startsWith("http") ? window.location.origin : "http://localhost:8000",
    };
    $("snippet-tabs").replaceChildren(
      ...Object.entries(SNIPPETS).map(([key, snippet]) =>
        el("button", {
          type: "button",
          class: "seg",
          text: snippet.label,
          "aria-pressed": String(key === S.snippet),
          onclick: () => {
            S.snippet = key;
            renderSnippet();
          },
        })
      )
    );
    $("snippet-note").textContent = SNIPPETS[S.snippet].note;
    $("snippet").textContent = SNIPPETS[S.snippet].code(context);
    $("btn-copy").textContent = "Copy";
  }

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText($("snippet").textContent);
      $("btn-copy").textContent = "Copied";
    } catch (err) {
      // No clipboard access (an http page that is not localhost): select it for a manual copy.
      window.getSelection().selectAllChildren($("snippet"));
      $("btn-copy").textContent = "Selected · press ⌘C";
    }
  }

  // ───────── your world ─────────

  const MAX_LORE = 40000; // the size /api/dev/world/preview accepts

  function worldStatus(text, failed) {
    const status = $("world-status");
    status.textContent = text;
    status.hidden = !text;
    status.classList.toggle("notice-error", Boolean(failed));
  }

  async function loadSample() {
    try {
      const res = await fetch("samples/saltmarsh_lore.md");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      $("world-lore").value = await res.text();
    } catch (err) {
      worldStatus(`The sample could not be loaded (${err.message}).`, true);
      return;
    }
    previewWorld();
  }

  async function readFile(file) {
    if (!file) return;
    if (file.size > MAX_LORE) {
      worldStatus(`That file is ${file.size.toLocaleString()} bytes. A lore file can be at most ${MAX_LORE.toLocaleString()}.`, true);
      return;
    }
    $("world-lore").value = await file.text();
    previewWorld();
  }

  async function previewWorld() {
    const lore = $("world-lore").value.trim();
    if (!lore) {
      worldStatus("Paste a lore file first, or load the sample.", true);
      return;
    }
    if (lore.length > MAX_LORE) {
      worldStatus(`That is ${lore.length.toLocaleString()} characters. A lore file can be at most ${MAX_LORE.toLocaleString()}.`, true);
      return;
    }
    worldStatus("Reading the lore…");
    let world;
    try {
      world = await S.dev.previewWorld(lore);
    } catch (err) {
      worldStatus(err.message, true);
      return;
    }

    $("world-title").textContent = world.title;
    $("world-checks").replaceChildren(
      ...world.checks.map((check) =>
        el(
          "li",
          { class: check.entries ? "check is-found" : check.required ? "check is-missing" : "check" },
          el("span", { class: "check-mark", text: check.entries ? "✓" : check.required ? "✗" : "–", "aria-hidden": "true" }),
          el("span", { text: check.section }),
          el("span", {
            class: "check-meta",
            text: check.entries ? plural(check.entries, "entry", "entries") : check.required ? "missing · required" : "not found · optional",
          })
        )
      )
    );
    $("world-cast").replaceChildren(
      ...world.characters.map((person) =>
        el(
          "article",
          { class: "cast-card" },
          el("span", { class: "cast-emoji", text: person.emoji || "·", "aria-hidden": "true" }),
          el("h3", { text: person.name }),
          el("p", { class: "cast-role", text: person.role }),
          el("p", {
            class: "cast-wares",
            text: person.wares.length
              ? person.wares.map((ware) => `${ware.item} ${num(ware.base_price)}`).join(" · ")
              : "sells nothing",
          })
        )
      )
    );

    const missing = world.checks.filter((check) => check.required && !check.entries).map((check) => check.section);
    const mock = S.mode === "mock" ? "MOCK · the mock cannot read your file, so this is the bundled Saltmarsh sample. " : "";
    if (world.ready) {
      worldStatus(`${mock}Ready to load: ${plural(world.characters.length, "character")}, no reaction scripts to write.`);
    } else {
      worldStatus(`${mock}Not ready to load. Missing: ${missing.join(", ")}.`, !mock);
    }
    $("world-load").hidden = !world.ready;
    $("world-load-note").textContent =
      `About ${world.load.seconds} s and one metered graph build. Not wired in this build: the game stays on Hollowbrook.`;
  }

  // ───────── page ─────────

  function selectTab(name) {
    for (const tab of document.querySelectorAll(".tab")) {
      const active = tab.dataset.tab === name;
      tab.setAttribute("aria-selected", String(active));
      $(`view-${tab.dataset.tab}`).hidden = !active;
    }
    if (name === "inspect" && !S.inspected && S.cast.length && S.dev) inspect(S.cast[0].name);
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = el("script", { src });
      script.onload = resolve;
      script.onerror = () => reject(new Error(`${src} failed to load`));
      document.head.append(script);
    });
  }

  function liveDev() {
    const request = (method, path, body) => Grudge.request(method, path, body, TIMEOUT_MS);
    return {
      tuning: () => request("GET", "/api/dev/tuning"),
      saveTuning: (tuning) => request("PUT", "/api/dev/tuning", tuning),
      scope: (name) => request("GET", `/api/dev/scope/${encodeURIComponent(name)}`),
      previewWorld: (lore) => request("POST", "/api/dev/world/preview", { lore }),
    };
  }

  async function boot() {
    const tabs = [...document.querySelectorAll(".tab")];
    for (const tab of tabs) {
      tab.addEventListener("click", () => {
        window.history.replaceState(null, "", `#${tab.dataset.tab}`);
        selectTab(tab.dataset.tab);
      });
    }
    $("game-link").href = `./${window.location.search}`; // keep ?mock= and ?api= on the way back
    $("btn-publish").addEventListener("click", () => {
      const note = $("publish-note");
      note.hidden = !note.hidden;
      $("btn-publish").setAttribute("aria-expanded", String(!note.hidden));
      if (!note.hidden) describePublish();
    });
    $("proj-target").addEventListener("change", renderProjection);
    $("proj-count").addEventListener("change", renderProjection);
    $("btn-copy").addEventListener("click", copySnippet);
    $("btn-sample").addEventListener("click", loadSample);
    $("btn-preview").addEventListener("click", previewWorld);
    $("world-file").addEventListener("change", (ev) => readFile(ev.target.files[0]));

    const conn = await Grudge.connect();
    S.mode = conn.mode;
    const badge = $("conn");
    if (conn.mode === "mock") {
      await loadScript("dev-mock.js");
      S.dev = Grudge.createDevMock();
      $("mock-banner").hidden = false;
      $("mock-reason").textContent = `${conn.reason}: fake responses, not Cognee`;
      badge.textContent = "mock data";
      badge.className = "conn conn-mock";
    } else {
      S.dev = liveDev();
      badge.textContent = conn.error ? "API error" : "live · Cognee";
      badge.className = conn.error ? "conn conn-error" : "conn conn-live";
    }

    const [state, graph, view] = await Promise.allSettled([
      conn.state ? Promise.resolve(conn.state) : conn.client.state(),
      conn.client.graph(),
      S.dev.tuning(),
    ]);
    const failed = [conn.error, state.reason, graph.reason, view.reason].filter(Boolean);
    showError(failed.length ? failed.map((err) => err.message).join(" · ") : "");
    if (state.status !== "fulfilled" || view.status !== "fulfilled") return; // nothing to tune without a cast

    S.cast = state.value.characters;
    S.graph = graph.status === "fulfilled" && graph.value ? graph.value : { nodes: [], edges: [] };
    S.tuning = view.value.tuning;
    S.presets = view.value.presets;
    S.rules = view.value.rules;
    S.currentRules = view.value.current_rules;
    readTies();

    $("proj-target").replaceChildren(...S.cast.map((person) => el("option", { value: person.name, text: person.name })));
    S.graphView = Grudge.createGraph($("proj-graph"), $("proj-tip"));
    renderPresets();
    renderKnobs();
    renderRules();
    renderProjection();
    renderInspectCast();
    renderSnippet();
    setSaveState(S.mode === "mock" ? "MOCK · kept in this page only" : "Saved tuning loaded · the game is unchanged");

    const wanted = window.location.hash.slice(1);
    if (tabs.some((tab) => tab.dataset.tab === wanted)) selectTab(wanted);
  }

  boot().catch((err) => showError(err && err.message ? err.message : String(err)));
})();
