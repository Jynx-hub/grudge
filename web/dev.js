// Grudge Dev Console. What a game dev looks at: tune the NPCs, see what each one
// knows, copy the integration code, preview a world of their own.
//
// The cast and the graph come from the game's own API (api.js). The tuning, the
// per-character scope and the world preview come from /api/dev/* (or dev-mock.js
// in mock mode). A knob move only saves the tuning and renders it as lore text;
// "Publish to Cognee" puts those rules into the town's lore in the graph, and
// from then on every character recalls them as customs.
(function () {
  "use strict";

  const Grudge = window.Grudge;
  const $ = (id) => document.getElementById(id);
  const pretty = Grudge.prettifyLabel;

  const TIMEOUT_MS = 20000;
  const SAVE_DELAY_MS = 250;
  const PUBLISH_POLL_MS = 3000;
  const ARM_MS = 4000;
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
    published: false, // the saved rules are the ones in the graph
    publish: { status: "idle", error: null, seconds: 0 },
    publishTimer: null,
    armTimer: null,
    ties: [], // [{a, b, label, path}] between cast members, read from the graph
    spots: new Map(), // cast name -> {x, y}: where the dev left each node in the preview graph
    graphParts: { nodes: new Map(), links: [] }, // the preview graph's elements, for moving without a redraw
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

  // A character's portrait: the art file the game ships for them (cast/<name>.svg),
  // over their initial, which is what shows when a world has no art yet.
  function avatar(person, large, art = true) {
    const box = el("span", { class: large ? "avatar avatar-large" : "avatar", text: person.name.slice(0, 1), "aria-hidden": "true" });
    const slug = person.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!art || !slug) return box;
    const img = el("img", { alt: "", loading: "lazy" });
    img.addEventListener("error", () => img.remove());
    img.src = `cast/${slug}.svg`;
    box.append(img);
    return box;
  }

  const personCell = (person) => el("span", { class: "person" }, avatar(person), el("span", { text: person.name }));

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
    $("difficulty-note").textContent =
      current === "custom"
        ? "Custom. You moved a setting; pick a preset to go back to it."
        : "One switch sets everything below. Move any setting and it becomes Custom.";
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
      const label = el("label", { htmlFor: id }, el("span", { text: knob.label }), el("span", { class: "knob-note", text: knob.note }));
      return el("div", { class: "knob knob-toggle" }, label, box);
    }
    const output = el("output", { htmlFor: id, text: knob.show(value) });
    const range = el("input", { type: "range", id, min: knob.min, max: knob.max, step: knob.step });
    range.value = value; // after min, max and step, or the browser clamps it against the defaults
    range.addEventListener("input", () => {
      S.tuning[group][knob.key] = Number(range.value);
      output.textContent = knob.show(Number(range.value));
      tuningChanged();
    });
    return el("div", { class: "knob" }, el("label", { htmlFor: id, text: knob.label }), range, output);
  }

  // Folded away until wanted: one row per character, each with its own lean.
  function temperamentFold() {
    const leans = S.tuning.grudge.temperament;
    const note = el("span", { class: "fold-note" });
    const count = () => {
      const moved = S.cast.filter((person) => leans[person.name]).length;
      note.textContent = moved ? `${moved} changed` : "All like most";
    };
    count();
    const rows = S.cast.map((person) => {
      const id = `lean-${person.name.replace(/[^A-Za-z0-9]/g, "-")}`;
      const pick = el(
        "select",
        { id, "aria-label": `${person.name}'s temperament` },
        ...LEANS.map((option) => el("option", { value: String(option.value), text: option.label }))
      );
      pick.value = String(Math.sign(leans[person.name] || 0));
      pick.addEventListener("change", () => {
        if (pick.value === "0") delete leans[person.name];
        else leans[person.name] = Number(pick.value);
        count();
        tuningChanged();
      });
      return el("div", { class: "lean" }, personCell(person), pick);
    });
    const fold = el("details", { class: "fold" }, el("summary", null, "Temperament, per character ", note), ...rows);
    fold.open = S.cast.some((person) => leans[person.name]);
    return fold;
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
        const panel = el("section", { class: "group group-knobs" }, el("h2", { text: title }), el("p", { class: "hint", text: hint }));
        panel.append(...knobs.map((knob) => slider(group, knob)));
        if (group === "grudge") panel.append(temperamentFold());
        if (group === "gossip") panel.append(el("div", { class: "ties-block" }, el("span", { text: "Ties that carry gossip" }), ...tieBoxes()));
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
        applyView(view);
        renderPresets();
        setSaveState(
          S.mode === "mock"
            ? "MOCK · kept in this page only"
            : S.published
              ? "Saved · live in the graph"
              : "Saved · publish to change the game"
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

  // A line diff (longest common subsequence) of two short lists of rules.
  function diffLines(before, after) {
    const common = Array.from({ length: before.length + 1 }, () => new Array(after.length + 1).fill(0));
    for (let i = before.length - 1; i >= 0; i--) {
      for (let j = after.length - 1; j >= 0; j--) {
        common[i][j] = before[i] === after[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
      }
    }
    const lines = [];
    let i = 0;
    let j = 0;
    while (i < before.length || j < after.length) {
      if (i < before.length && j < after.length && before[i] === after[j]) {
        lines.push({ kind: "same", text: before[i] });
        i++;
        j++;
      } else if (i < before.length && (j >= after.length || common[i + 1][j] >= common[i][j + 1])) {
        lines.push({ kind: "removed", text: before[i++] });
      } else {
        lines.push({ kind: "added", text: after[j++] });
      }
    }
    return lines;
  }

  const DIFF_SIGN = { same: "", removed: "−", added: "+" };
  const DIFF_SPOKEN = { same: "", removed: "Removed: ", added: "Added: " };

  // What the game runs on against what the tuning would publish, as a diff of the lore section.
  function renderRules() {
    const lines = diffLines(bullets(S.currentRules), bullets(S.rules));
    $("rules-diff").replaceChildren(
      ...lines.map((line) =>
        el(
          "li",
          { class: `is-${line.kind}` },
          el("span", { class: "sign", text: DIFF_SIGN[line.kind], "aria-hidden": "true" }),
          el("span", null, el("span", { class: "visually-hidden", text: DIFF_SPOKEN[line.kind] }), `- ${line.text}`)
        )
      )
    );
    const added = lines.filter((line) => line.kind === "added").length;
    const removed = lines.filter((line) => line.kind === "removed").length;
    $("rules-note").textContent = S.published
      ? "Live in the graph"
      : added || removed
        ? `+${added} −${removed} · not published`
        : "No changes";
    renderPublish();
  }

  // ───────── publish ─────────

  // What a GET/PUT/POST of the tuning says is live, and how a publish is going.
  function applyView(view) {
    S.rules = view.rules;
    S.currentRules = view.current_rules;
    S.published = Boolean(view.published);
    S.publish = view.publish || { status: "idle", error: null, seconds: 0 };
    renderRules();
  }

  const running = () => S.publish.status === "pending" || S.publish.status === "cognifying";

  function renderPublish() {
    const button = $("btn-publish");
    const note = $("publish-note");
    const armed = button.classList.contains("is-armed");
    button.disabled = S.mode === "mock" || running() || (S.published && !armed);
    if (!armed) button.textContent = running() ? "Publishing…" : S.published ? "Published" : "Publish to Cognee";
    let text = "";
    if (S.mode === "mock") text = "MOCK · publishing needs the live server: it writes to the Cognee graph.";
    else if (S.publish.status === "failed") text = S.publish.error || "The rules could not be published.";
    else if (S.publish.status === "pending") text = "Sending the rules to Cognee…";
    else if (S.publish.status === "cognifying")
      text = `Cognee is building the rules into the graph (about ${S.publish.seconds} s). Characters recall the old rules until it finishes.`;
    else if (armed)
      text =
        `Publishing adds the ${plural(bullets(S.rules).length, "rule")} above to the town's lore in Cognee (node set town_lore), ` +
        `replacing any published before, and rebuilds the graph: a metered cognify of about ${S.publish.seconds} s. ` +
        "Every character recalls them as customs from then on, and they survive a restart.";
    else if (S.published && S.publish.status === "stored")
      text = "Published. Every character now recalls these rules from the graph.";
    note.textContent = text;
    note.hidden = !text;
    note.classList.toggle("is-error", S.publish.status === "failed");
  }

  function disarmPublish() {
    clearTimeout(S.armTimer);
    $("btn-publish").classList.remove("is-armed");
    renderPublish();
  }

  // Billed, so it takes two presses, like "Reset town" in the game.
  async function publishRules() {
    const button = $("btn-publish");
    if (S.mode === "mock" || running()) return;
    if (!button.classList.contains("is-armed")) {
      button.classList.add("is-armed");
      button.textContent = "Press again to publish";
      S.armTimer = setTimeout(disarmPublish, ARM_MS);
      renderPublish();
      return;
    }
    clearTimeout(S.armTimer);
    button.classList.remove("is-armed");
    button.disabled = true;
    try {
      // The server publishes what is saved, so save the knobs on screen first.
      clearTimeout(S.saveTimer);
      await S.dev.saveTuning(S.tuning);
      applyView(await S.dev.publish());
      setSaveState("Saved · publishing");
      pollPublish();
    } catch (err) {
      S.publish = { ...S.publish, status: "failed", error: err.message };
      renderPublish();
    }
  }

  function pollPublish() {
    clearTimeout(S.publishTimer);
    if (!running()) return;
    S.publishTimer = setTimeout(async () => {
      try {
        applyView(await S.dev.tuning());
        if (!running()) setSaveState(S.published ? "Saved · live in the graph" : "Saved · publish to change the game");
      } catch (err) {
        setSaveState(err.message, true);
      }
      pollPublish();
    }, PUBLISH_POLL_MS);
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
    drawGraph(outcomes);
    outcomes.sort((x, y) => (x.hit ? x.hit.hop : 99) - (y.hit ? y.hit.hop : 99));

    $("proj-rows").replaceChildren(
      ...outcomes.map((outcome) => {
        const { person, hit } = outcome;
        let how = "Never hears of it";
        if (hit && hit.hop === 0) how = "Was there";
        else if (hit) how = `Told by ${hit.via} (${pretty(hit.tie.label)})`;
        const lean = outcome.lean > 0 ? " · hits harder" : outcome.lean < 0 ? " · milder" : "";
        return el(
          "tr",
          { class: `mood-${moodOf(outcome)}${hit ? "" : " is-out"}` },
          el("th", { scope: "row" }, personCell(person)),
          el("td", { text: how }),
          el("td", { class: "num", text: hit ? often(outcome.chance) : "never" }),
          el("td", null, el("span", { class: "verdict", text: verdictOf(outcome) + (outcome.price > 1 || outcome.refuses ? lean : "") }))
        );
      })
    );

    const listed = (group) => {
      const names = group.map((outcome) => outcome.person.name);
      return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
    };
    const refusers = outcomes.filter((outcome) => outcome.refuses);
    const raisers = outcomes.filter((outcome) => !outcome.refuses && outcome.price > 1);
    const parts = [];
    if (refusers.length) parts.push(`${listed(refusers)} ${refusers.length === 1 ? "refuses" : "refuse"} to sell`);
    if (raisers.length) parts.push(`${listed(raisers)} ${raisers.length === 1 ? "charges" : "charge"} ${num(grudge.price_markup)}×`);
    const rest = outcomes.length - refusers.length - raisers.length;
    let summary = "Nobody changes how they treat the player.";
    if (parts.length) {
      summary = `${parts.join("; ")}. `;
      summary += rest ? `The other ${rest} ${rest === 1 ? "stays" : "stay"} at the normal price.` : "Nobody is left at the normal price.";
    }
    $("proj-summary").textContent = summary;

    const reached = outcomes.filter((outcome) => outcome.hit && outcome.hit.hop > 0).length;
    let note = `Word reaches ${reached} of the other ${S.cast.length - 1} characters.`;
    if (!S.ties.length) note = "The graph holds no ties between characters yet, so nobody else can hear of it.";
    else if (gossip.carried_by.length && !S.ties.some((tie) => gossip.carried_by.includes(tie.label))) {
      note = "None of the picked ties are in the graph, so nobody else can hear of it. Untick them under Gossip spread.";
    } else if (!gossip.carried_by.length) note += " No ties are picked, so the projection follows every tie in the graph.";
    if (offences > smarts.memory_depth) note += ` Only the last ${smarts.memory_depth} of the ${offences} offences are weighed.`;
    $("proj-note").textContent = note;
  }

  const verdictOf = (outcome) =>
    outcome.refuses ? "Refuses to sell" : outcome.price > 1 ? `${num(outcome.price)}× price` : "Normal price";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const GRAPH = { height: 300, nodeWidth: 132, nodeHeight: 46, step: 12 };
  const LAYOUT_KEY = "grudge.dev.graph-layout";

  // Where each character sits, as shares of the room a node has to move in
  // (0 to 1 each way), so a layout the dev dragged into place survives a redraw,
  // a resize and a reload.
  function loadSpots() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(LAYOUT_KEY) || "{}");
      return new Map(
        Object.entries(saved).filter(([, spot]) => spot && Number.isFinite(spot.x) && Number.isFinite(spot.y))
      );
    } catch (err) {
      return new Map();
    }
  }

  function saveSpots() {
    try {
      window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(Object.fromEntries(S.spots)));
    } catch (err) {
      // No storage (a private window): the layout lasts until the page is reloaded.
    }
  }

  // The starting layout: the cast evenly around an ellipse.
  function defaultSpot(index, count) {
    const angle = (index / count) * 2 * Math.PI - Math.PI / 2;
    return { x: 0.5 + Math.cos(angle) / 2, y: 0.5 + Math.sin(angle) / 2 };
  }

  function resetSpots() {
    S.spots = new Map(S.cast.map((person, index) => [person.name, defaultSpot(index, S.cast.length)]));
    try {
      window.localStorage.removeItem(LAYOUT_KEY);
    } catch (err) {
      // Nothing was stored.
    }
    $("graph-reset").hidden = true;
    layoutGraph();
  }

  // Puts every node, line and label where S.spots says, without rebuilding them:
  // a rebuild in the middle of a drag would drop the node being dragged.
  // Positions go through the style object, which the page's CSP allows where a
  // style attribute is not.
  function layoutGraph() {
    const width = $("proj-graph").clientWidth;
    if (!width) return; // the Tune tab is hidden; it is laid out again when shown
    const centre = (name) => {
      const spot = S.spots.get(name);
      return {
        x: GRAPH.nodeWidth / 2 + spot.x * (width - GRAPH.nodeWidth),
        y: GRAPH.nodeHeight / 2 + spot.y * (GRAPH.height - GRAPH.nodeHeight),
      };
    };
    for (const [name, node] of S.graphParts.nodes) {
      const at = centre(name);
      node.style.left = `${at.x - GRAPH.nodeWidth / 2}px`;
      node.style.top = `${at.y - GRAPH.nodeHeight / 2}px`;
    }
    for (const { line, label, a, b } of S.graphParts.links) {
      const from = centre(a);
      const to = centre(b);
      line.setAttribute("x1", from.x);
      line.setAttribute("y1", from.y);
      line.setAttribute("x2", to.x);
      line.setAttribute("y2", to.y);
      label.style.left = `${(from.x + to.x) / 2}px`;
      label.style.top = `${(from.y + to.y) / 2}px`;
    }
  }

  function moveSpot(name, x, y) {
    const clamp = (value) => Math.min(1, Math.max(0, value));
    S.spots.set(name, { x: clamp(x), y: clamp(y) });
    $("graph-reset").hidden = false;
    layoutGraph();
  }

  // Drag a node with the pointer, or nudge it with the arrow keys.
  function makeDraggable(node, name) {
    const room = () => ({
      x: $("proj-graph").clientWidth - GRAPH.nodeWidth,
      y: GRAPH.height - GRAPH.nodeHeight,
    });
    let grab = null;
    node.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      const box = node.getBoundingClientRect();
      grab = { dx: ev.clientX - box.left, dy: ev.clientY - box.top };
      node.setPointerCapture(ev.pointerId);
      node.classList.add("is-dragging");
    });
    node.addEventListener("pointermove", (ev) => {
      if (!grab) return;
      const stage = $("proj-graph").getBoundingClientRect();
      moveSpot(name, (ev.clientX - stage.left - grab.dx) / room().x, (ev.clientY - stage.top - grab.dy) / room().y);
    });
    const drop = () => {
      if (!grab) return;
      grab = null;
      node.classList.remove("is-dragging");
      saveSpots();
    };
    node.addEventListener("pointerup", drop);
    node.addEventListener("pointercancel", drop);
    node.addEventListener("keydown", (ev) => {
      const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
      if (!move) return;
      ev.preventDefault();
      const spot = S.spots.get(name);
      moveSpot(name, spot.x + (move[0] * GRAPH.step) / room().x, spot.y + (move[1] * GRAPH.step) / room().y);
      saveSpots();
    });
  }

  // The cast joined by the ties read from the graph, lit along the path the
  // insult travels. Each character starts on an ellipse and can be dragged.
  function drawGraph(outcomes) {
    const carried = S.tuning.gossip.carried_by;
    S.cast.forEach((person, index) => {
      if (!S.spots.has(person.name)) S.spots.set(person.name, defaultSpot(index, S.cast.length));
    });

    // One line per pair of characters; a pair with several ties shows the one word travelled on.
    const pairs = new Map();
    for (const tie of S.ties) {
      if (!S.spots.has(tie.a) || !S.spots.has(tie.b)) continue;
      const key = [tie.a, tie.b].sort().join("|");
      const lit = outcomes.some((outcome) => outcome.hit && outcome.hit.tie === tie);
      const known = pairs.get(key);
      if (!known || (lit && !known.lit)) pairs.set(key, { tie, lit, off: carried.length > 0 && !carried.includes(tie.label) });
    }

    const lines = document.createElementNS(SVG_NS, "svg");
    lines.setAttribute("aria-hidden", "true");
    const links = [];
    for (const { tie, lit, off } of pairs.values()) {
      const line = document.createElementNS(SVG_NS, "line");
      if (lit) line.setAttribute("class", "is-lit");
      else if (off) line.setAttribute("class", "is-off");
      lines.append(line);
      links.push({ line, label: el("span", { class: "graph-label", text: pretty(tie.label) }), a: tie.a, b: tie.b });
    }

    const nodes = new Map(
      outcomes.map((outcome) => {
        const { person } = outcome;
        const affected = outcome.refuses || outcome.price > 1;
        const state = affected ? (outcome.refuses ? "Refuses" : verdictOf(outcome)) : person.role;
        const node = el(
          "div",
          {
            class: `graph-node mood-${moodOf(outcome)}`,
            tabIndex: 0,
            role: "group",
            "aria-label": `${person.name}, ${state}. Drag, or use the arrow keys, to move.`,
          },
          avatar(person),
          el("span", null, el("b", { text: person.name }), el("small", { text: state }))
        );
        makeDraggable(node, person.name);
        return [person.name, node];
      })
    );

    S.graphParts = { nodes, links };
    $("proj-graph").replaceChildren(lines, ...links.map((link) => link.label), ...nodes.values());
    layoutGraph();
  }

  // ───────── inspect ─────────

  function renderInspectCast() {
    $("inspect-cast").replaceChildren(
      ...S.cast.map((person) =>
        el(
          "button",
          {
            type: "button",
            class: "cast-pick",
            "aria-pressed": String(person.name === S.inspected),
            onclick: () => inspect(person.name),
          },
          avatar(person),
          el("span", null, el("b", { text: person.name }), el("small", { text: person.role || "" }))
        )
      )
    );
  }

  // One table of memories: when, what happened, and a third column the caller words.
  function memoryRows(entries, how) {
    return entries.map((entry) => {
      const [main, detail] = how(entry);
      return el(
        "tr",
        null,
        el("td", { class: "when", text: entry.at }),
        el("td", { text: entry.text }),
        el("td", { class: "how" }, el("b", { text: main }), detail ? el("small", { text: detail }) : null)
      );
    });
  }

  function fillMemories(prefix, rows, empty) {
    $(`${prefix}-rows`).replaceChildren(...rows);
    $(`${prefix}-wrap`).hidden = !rows.length;
    $(`${prefix}-empty`).hidden = rows.length > 0;
    $(`${prefix}-empty`).textContent = empty;
  }

  const toldTo = (names) => (names && names.length ? `told ${names.join(", ")}` : "told nobody");
  const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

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
    const person = S.cast.find((each) => each.name === name) || { name, role: "" };
    const wares = (person.wares || []).map((ware) => ware.item).join(", ");
    $("inspect-who").replaceChildren(
      avatar(person, true),
      el("div", null, el("h2", { text: name }), el("p", { text: [person.role, wares ? `sells ${wares}` : ""].filter(Boolean).join(" · ") }))
    );
    $("inspect-title").textContent = `${name} can recall ${known} of the ${plural(total, "thing")} the town remembers about the player.`;
    $("inspect-nodes").replaceChildren(
      ...[
        ["Nodes in the shared graph", scope.nodes.graph],
        ["Common lore, open to everyone", scope.nodes.lore],
        [`Only in ${name}'s scope`, scope.nodes.own],
      ].map(([label, value]) => el("div", null, el("dt", { text: label }), el("dd", { text: String(value) })))
    );
    $("known-title").textContent = `What ${name} can recall (${known})`;
    fillMemories(
      "known",
      [
        ...memoryRows(scope.witnessed, (entry) => ["Witnessed it", sentence(toldTo(entry.told))]),
        ...memoryRows(scope.heard, (entry) => [`Told by ${entry.from}`, "Was not there"]),
      ],
      `Nothing yet. ${name} has only the town's lore to go on, so they treat the player like a stranger.`
    );
    $("missed-title").textContent = `What ${name} does not know (${scope.missed.length})`;
    fillMemories(
      "missed",
      memoryRows(scope.missed, (entry) => [
        `${entry.witness} saw it and ${toldTo(entry.told)}`,
        entry.forgotten ? `${name} forgot it` : "",
      ]),
      `Nothing has passed ${name} by.`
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
      note: "grudge/mcp_server.py, registered in .mcp.json: the same scoped memory for Claude Code or any MCP client.",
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
          avatar(person, false, false), // a previewed world ships no art yet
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
    if (name === "tune") layoutGraph(); // its width is only known while it is on screen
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
      publish: () => request("POST", "/api/dev/tuning/publish"),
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
    $("btn-publish").addEventListener("click", publishRules);
    $("proj-target").addEventListener("change", renderProjection);
    $("proj-count").addEventListener("change", renderProjection);
    $("graph-reset").addEventListener("click", resetSpots);
    window.addEventListener("resize", layoutGraph);
    $("btn-copy").addEventListener("click", copySnippet);
    $("btn-sample").addEventListener("click", loadSample);
    $("btn-preview").addEventListener("click", previewWorld);
    $("world-file").addEventListener("change", (ev) => readFile(ev.target.files[0]));

    const conn = await Grudge.connect();
    S.mode = conn.mode;
    const badge = $("conn");
    // The console shows real Cognee data only. Mock data is opt-in with ?mock=1;
    // an unreachable server is reported, never swapped for fake responses.
    if (conn.mode === "mock" && new URLSearchParams(window.location.search).get("mock") !== "1") {
      badge.textContent = "Offline";
      badge.className = "conn conn-error";
      showError("Can't reach the Grudge server. Start it (make serve-install) and reload; add ?mock=1 for fake data.");
      return;
    }
    if (conn.mode === "mock") {
      await loadScript("dev-mock.js");
      S.dev = Grudge.createDevMock();
      $("mock-banner").hidden = false;
      $("mock-reason").textContent = `${conn.reason}: fake responses, not Cognee`;
      badge.textContent = "Mock data";
      badge.className = "conn conn-mock";
    } else {
      S.dev = liveDev();
      badge.textContent = conn.error ? "API error" : "Live · Cognee";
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
    applyView(view.value);
    pollPublish(); // a publish started before this page loaded keeps reporting
    readTies();
    S.spots = loadSpots();
    $("graph-reset").hidden = !S.cast.some((person) => S.spots.has(person.name));

    $("proj-target").replaceChildren(...S.cast.map((person) => el("option", { value: person.name, text: person.name })));
    $("world-count").textContent = `Sample world, ${plural(S.cast.length, "character")}`;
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
