// Grudge UI. Renders what the API returns: the cast, moods, prices, reactions,
// remembered events and the gossip graph all come from the backend (or from
// mock.js in mock mode). The only text authored here is what the PLAYER says
// through the quick actions. Aldous's answer, its checkpoint ID and its sources
// come from /api/aldous the same way.
//
// The town itself is drawn in 3D by scene.js (Three.js), and the player walks around it.
// This file hands it the same data the 2D panels show and nothing more: the cast, the
// gossip hops, which townsfolk the graph ties together, and the line a villager just said.
(function () {
  "use strict";

  const Grudge = window.Grudge;
  const $ = (id) => document.getElementById(id);

  const KNOWN_MOODS = ["calm", "wary", "hostile", "banned"];
  const KNOWN_STATUSES = ["pending", "cognifying", "stored"];
  const POLL_MS = 3000;
  const POLL_LIMIT = 60; // stop waiting on a stuck event after ~3 minutes
  const ENTIRE_URL = "https://entire.com/gh/Jynx-hub/grudge"; // where the build's checkpoints can be read

  // Player-side shortcuts, each said to the selected townsperson. The potion sends the API's own
  // `amnesia` keyword, the same as typing it: whoever it is given to drinks it, and only they forget.
  const QUICK = [
    { id: "insult", icon: "🗯️", label: "Insult", say: "I insult you to your face: your work is worthless garbage." },
    { id: "buy", icon: "🪙", label: "Buy", say: "I'd like to buy something. What will it cost me?" },
    { id: "apologize", icon: "🙏", label: "Apologize", say: "I'm truly sorry for how I behaved. I apologize." },
    { id: "favor", icon: "🤝", label: "Do a favor", say: "I do you a favor: I spend the morning helping in your shop, free of charge." },
    { id: "potion", icon: "🧪", label: "Give amnesia potion", say: "amnesia", needs: "pick a townsperson to give the potion to" },
  ];

  const S = {
    client: null,
    mode: "connecting", // "live" | "mock"
    bootError: null,
    characters: [],
    events: [],
    player: null, // {coins, satchel: [{item, count}]} from /api/state
    graph: { nodes: [], edges: [], highlight: [] },
    selected: null,
    nearby: [], // who the 3D town says is close to the player, closest first
    talking: false, // the chat box is open: the player asked to talk and has not walked off since
    busy: false,
    turn: null, // {character, action, status: "thinking"|"done"|"error", decision, error, startedAt}
    freshEventId: null,
    awaitingEventId: null,
    aldous: null, // {status: "thinking"|"done"|"error", reply, error, startedAt}
  };

  let graphView = null;
  let town3d = null; // the 3D town, once scene.js has loaded
  let gossipSig = "";
  let pollTimer = null;
  let pollCount = 0;
  let thinkingTimer = null;
  let aldousTimer = null;
  let resetArmTimer = null;
  let stateSig = "";
  let eventSig = "";

  // ---------- helpers ----------

  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value === true ? "" : value);
    }
    for (const kid of kids.flat()) {
      if (kid != null && kid !== false) node.append(kid);
    }
    return node;
  }

  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

  function findCharacter(name) {
    return S.characters.find((c) => same(c.name, name)) || null;
  }

  function multiplierOf(value) {
    const m = Number(value);
    return Number.isFinite(m) && m >= 0 ? m : 1;
  }

  function trimNumber(n) {
    return String(Math.round(n * 100) / 100);
  }

  function formatMultiplier(m) {
    const text = trimNumber(m);
    return `×${text.includes(".") ? text : text + ".0"}`;
  }

  function describeMultiplier(m) {
    if (m === 1) return "the fair price";
    if (m === 2) return "double";
    if (m === 3) return "triple";
    if (m > 1) return `${Math.round((m - 1) * 100)}% extra`;
    return `${Math.round((1 - m) * 100)}% off`;
  }

  function moodChip(mood) {
    const text = String(mood || "neutral").toLowerCase();
    const cls = KNOWN_MOODS.includes(text) ? text : "neutral";
    return el("span", { class: `mood mood-${cls}`, text });
  }

  function priceClass(m) {
    if (m > 1) return "is-up";
    if (m < 1) return "is-down";
    return "";
  }

  // ---------- town ----------

  // The roster strip under the 3D town. With the 3D town up it holds only who is close to the
  // player (and whoever they picked), and "Everyone" opens the whole cast. Without it the strip
  // is the whole town view, so it holds everyone.
  function renderTown() {
    renderRoster();
    syncScene();
  }

  function rosterChip(c, onpick) {
    const m = multiplierOf(c.price_multiplier);
    const mood = String(c.mood || "").toLowerCase();
    const thinking = S.turn && S.turn.status === "thinking" && same(S.turn.character, c.name);
    return el(
      "button",
      {
        type: "button",
        class: [
          "chip",
          KNOWN_MOODS.includes(mood) ? `chip-${mood}` : "",
          same(c.name, S.selected) ? "is-selected" : "",
          thinking ? "is-thinking" : "",
        ].join(" "),
        ariaPressed: String(same(c.name, S.selected)),
        title: c.role ? `${c.name}, ${c.role}` : c.name,
        onclick: () => onpick(c.name),
      },
      el(
        "span",
        { class: "chip-who" },
        el("span", { class: "chip-emoji", text: c.emoji || "❔" }),
        el("span", { class: "chip-name", text: c.name })
      ),
      el(
        "span",
        { class: "chip-foot" },
        c.townsfolk
          ? el("span", { class: "chip-price chip-folk", text: "townsfolk", title: c.role || "" })
          : el("span", { class: `chip-price ${priceClass(m)}`, text: formatMultiplier(m), title: "current price multiplier" }),
        moodChip(c.mood)
      )
    );
  }

  function renderRoster() {
    const root = $("town");
    root.replaceChildren();
    if (!S.characters.length) {
      root.append(
        el("p", {
          class: "town-empty",
          text: S.bootError ? `The town is out of reach. ${S.bootError.message}` : "Waking the town…",
        })
      );
      return;
    }
    // Closest first, as the scene reported them; the one the player picked stays on the strip.
    const shown = town3d
      ? S.characters
          .filter((c) => S.nearby.some((n) => same(n, c.name)) || same(c.name, S.selected))
          .sort((a, b) => rank(a.name) - rank(b.name))
      : S.characters;
    for (const c of shown) root.append(rosterChip(c, selectCharacter));
    if (!town3d) return;
    if (!shown.length) root.append(el("p", { class: "town-empty", text: "Nobody close by. Walk up to someone, or open Everyone." }));
    root.append(
      el("button", {
        type: "button",
        class: "chip chip-everyone",
        title: "See the whole town and pick anyone",
        onclick: openEveryone,
        text: `👥 Everyone (${S.characters.length})`,
      })
    );
    if ($("everyone").open) renderEveryone();
  }

  function rank(name) {
    const i = S.nearby.findIndex((n) => same(n, name));
    return i < 0 ? Infinity : i;
  }

  function renderEveryone() {
    $("everyone-list").replaceChildren(
      ...S.characters.map((c) =>
        rosterChip(c, (name) => {
          $("everyone").close();
          selectCharacter(name);
        })
      )
    );
  }

  function openEveryone() {
    renderEveryone();
    $("everyone").showModal();
  }

  // The 3D town gets exactly what the roster shows: the cast as /api/state returned it.
  function syncScene() {
    if (!town3d) return;
    const rebuilt = town3d.setCast(
      S.characters.map((c) => {
        const m = multiplierOf(c.price_multiplier);
        return {
          name: c.name,
          role: c.role,
          emoji: c.emoji,
          mood: c.mood,
          townsfolk: Boolean(c.townsfolk),
          priceText: c.townsfolk ? "" : formatMultiplier(m),
          priceTone: c.townsfolk ? "" : priceClass(m),
        };
      })
    );
    town3d.setSelected(S.selected);
    town3d.setThinking(S.turn && S.turn.status === "thinking" ? S.turn.character : null);
    if (rebuilt) {
      gossipSig = ""; // new shops: the arcs have to be drawn again
      updateGossip();
    }
  }

  // via: "pick" (a roster chip or a click on a shop: the player walks over and the chat box
  // opens), "talk" (the player is already there and asked to talk) or "near" (the player
  // only walked up to them, so the keyboard stays with walking).
  function selectCharacter(name, via = "pick") {
    S.selected = name;
    if (via !== "near") S.talking = true;
    renderTown();
    renderAction();
    if (via !== "near") $("action-text").focus();
    if (town3d && via === "pick") town3d.walkTo(name);
  }

  // ---------- action box ----------

  // Esc or a walking key ends the conversation, and the chat box goes away until the next one.
  // Without the 3D town there is no walking to go back to, so the box stays.
  function stopTalking() {
    if (!town3d || !S.talking) return;
    S.talking = false;
    renderAction();
  }

  function renderAction() {
    const who = S.selected ? findCharacter(S.selected) : null;
    $("action-panel").hidden = !S.talking;
    // The reaction card above already names who you face, so the chat box says it in its prompt.
    $("action-text").placeholder = who
      ? `Say or do something to ${who.name}… e.g. “your bread is stale garbage”`
      : "pick a townsperson first";
    const blocked = S.busy || !who;
    $("action-text").disabled = S.busy || !S.characters.length;
    $("btn-send").disabled = blocked;
    $("btn-reset").disabled = S.busy; // a reset mid-turn would race the reply still on its way
    $("btn-send").textContent = S.busy ? "Waiting…" : "Say it";

    // One dropdown of shortcuts: picking one says it at once, then the box goes back to its prompt.
    const quick = $("quick");
    quick.replaceChildren(el("option", { value: "", text: "Quick action…" }));
    for (const q of QUICK) {
      if (q.id === "buy" && who && who.townsfolk) continue; // they keep no shop
      quick.append(el("option", { value: q.id, disabled: !who && !q.needs, text: `${q.icon}  ${q.label}` }));
    }
    quick.value = "";
    quick.disabled = S.busy || !S.characters.length;
    quick.title = who ? `Say something to ${who.name} in one pick` : "";
    quick.onchange = () => {
      const q = QUICK.find((x) => x.id === quick.value);
      quick.value = "";
      if (!q) return;
      if (who) act(who.name, q.say);
      else $("action-text").placeholder = q.needs; // with `needs`, a pick with nobody chosen says so
    };
    renderShop(who);
    renderPurse();
  }

  // The keeper's shelf, as a dropdown and a Buy button. The price shown is the base price times
  // their last decided multiplier, an estimate: the real one is decided by a fresh recall when you buy.
  function renderShop(who) {
    const root = $("shop");
    const before = root.querySelector("select");
    const kept = before ? before.value : "";
    root.replaceChildren();
    const wares = who && Array.isArray(who.wares) ? who.wares.filter((w) => w && Number.isFinite(Number(w.base_price))) : [];
    root.hidden = !wares.length;
    if (!wares.length) return;
    const m = multiplierOf(who.price_multiplier);
    const guessOf = (item) => {
      const w = wares.find((x) => String(x.item) === item);
      return Math.floor(Number(w.base_price) * m + 0.5);
    };
    const pick = el("select", {
      class: "pick shop-pick",
      "aria-label": `${who.name}'s shelf`,
      title: "price is decided when you buy",
    });
    for (const w of wares) pick.append(el("option", { value: String(w.item), text: String(w.item) }));
    if (wares.some((w) => String(w.item) === kept)) pick.value = kept;
    const price = el("span", { class: `shop-price ${priceClass(m)}` });
    const showPrice = () => (price.textContent = `~${guessOf(pick.value)}c`);
    pick.onchange = showPrice;
    showPrice();
    root.append(
      pick,
      el(
        "button",
        {
          type: "button",
          class: "btn btn-quick shop-buy",
          disabled: S.busy,
          title: `Ask ${who.name} for the one you picked (price is decided when you buy)`,
          onclick: () => buy(who.name, pick.value),
        },
        "Buy ",
        price
      )
    );
  }

  // Coins in the top bar, and the satchel under the shelf.
  function renderPurse() {
    const pill = $("purse");
    const p = S.player;
    pill.hidden = !p;
    if (!p) return;
    const satchel = Array.isArray(p.satchel) ? p.satchel : [];
    pill.textContent = `🪙 ${p.coins}`;
    pill.title = satchel.length ? `Satchel: ${satchel.map((s) => `${s.item} ×${s.count}`).join(", ")}` : "Your satchel is empty";
    const bag = $("satchel");
    bag.replaceChildren(
      el("span", { class: "box-label", text: "Satchel" }),
      satchel.length
        ? el("span", { class: "satchel-items", text: satchel.map((s) => `${s.item} ×${s.count}`).join(" · ") })
        : el("span", { class: "satchel-empty", text: "empty" })
    );
    renderBackpack(satchel);
  }

  // The backpack button in the top bar opens the same satchel as a list.
  function renderBackpack(satchel) {
    const total = satchel.reduce((sum, s) => sum + (Number(s.count) || 0), 0);
    $("btn-backpack").hidden = false;
    $("backpack-count").textContent = total ? String(total) : "";
    $("backpack-list").replaceChildren(
      ...(satchel.length
        ? satchel.map((s) =>
            el("li", { class: "backpack-row" }, el("span", { text: String(s.item) }), el("span", { class: "backpack-qty", text: `×${s.count}` }))
          )
        : [el("li", { class: "backpack-empty", text: "Nothing yet. Buy something off a keeper's shelf." })])
    );
  }

  // The popover sits in the top layer, so it is placed under its button by hand.
  function placeBackpack(ev) {
    const open = ev.newState === "open";
    const button = $("btn-backpack");
    button.classList.toggle("is-open", open);
    if (!open) return;
    const r = button.getBoundingClientRect();
    const pop = $("backpack");
    pop.style.top = `${r.bottom + 6}px`;
    pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8))}px`;
  }

  // ---------- wanted level ----------

  // The stars in the top bar. The server counts them: one per townsperson whose own latest
  // decision (a Cognee recall) holds a grudge. Nothing here adds to them.
  let shownStars = 0;
  function renderWanted() {
    const box = $("wanted");
    const w = S.wanted;
    box.hidden = !w;
    if (!w) return;
    const stars = Math.max(0, Math.min(5, Number(w.stars) || 0));
    const holders = Array.isArray(w.holders) ? w.holders : [];
    box.replaceChildren(
      ...Array.from({ length: 5 }, (_, i) => el("span", { class: i < stars ? "star star-on" : "star", text: "★" }))
    );
    box.title = holders.length ? `${holders.join(", ")} ${holders.length === 1 ? "remembers" : "remember"} what you did` : "Nobody in Hollowbrook holds anything against you";
    box.setAttribute("aria-label", `Wanted level ${stars} of 5. ${box.title}.`);
    if (stars > shownStars) {
      // Word has reached someone new. Replay the pulse.
      box.classList.remove("is-rising");
      void box.offsetWidth;
      box.classList.add("is-rising");
    }
    shownStars = stars;
  }

  // The town watch. Whoever the lore makes its guard comes for the player only when their own
  // decision turned against them, says the line that decision returned, and if it refused the
  // player, runs them out of town. Once per decision: a line already acted on is not replayed.
  let watchHeard = null;
  function callTheWatch() {
    if (!town3d || town3d.expelling()) return;
    const guard = S.characters.find((c) => /\bguard\b/i.test(String(c.role || "")));
    if (!guard || !guard.line) return;
    const mood = String(guard.mood || "").toLowerCase();
    if (mood !== "hostile" && mood !== "banned") return;
    if (watchHeard === guard.line) return;
    if (town3d.confront(guard.name, guard.line, guard.refuse === true)) watchHeard = guard.line;
  }

  // Five stars: the town throws the player out. Who comes is the server's holders list, each
  // with the line their own decision returned, so the crowd is only as big as the gossip
  // really spread. Once per climb to five: it can happen again only after the stars drop.
  let mobDone = false;
  function callTheMob() {
    if (!town3d || !S.wanted) return;
    if ((Number(S.wanted.stars) || 0) < 5) {
      mobDone = false;
      return;
    }
    if (mobDone) return;
    const holders = Array.isArray(S.wanted.holders) ? S.wanted.holders : [];
    const mob = holders
      .map((name) => findCharacter(name))
      .filter((c) => c && c.line)
      .map((c) => ({ name: c.name, line: String(c.line) }));
    if (mob.length && town3d.expel(mob)) mobDone = true;
  }

  // ---------- response ----------

  function renderEmptyResponse() {
    return el(
      "div",
      { class: "resp-empty" },
      el("span", { class: "resp-empty-mark", text: "🕯️" }),
      el("p", { class: "resp-empty-title", text: "Nobody has reacted yet." }),
      el("p", {
        class: "resp-empty-sub",
        text: "Pick a townsperson, then say or do something. Each reaction is recalled from the town's memory graph at that moment, and the memories it used show up here.",
      })
    );
  }

  // The waiting beat: flames, who is busy, and a clock running from startedAt.
  // Returns the node and the clock's timer, which the caller clears on its next render.
  function thinkingBeat(startedAt, title, sub) {
    const seconds = () => `${Math.round((Date.now() - startedAt) / 1000)}s`;
    const elapsed = el("span", { class: "thinking-clock", text: seconds() });
    const timer = setInterval(() => {
      elapsed.textContent = seconds();
    }, 250);
    const node = el(
      "div",
      { class: "thinking" },
      el("div", { class: "thinking-flames", ariaHidden: "true" }, el("i"), el("i"), el("i")),
      el("p", { class: "thinking-title" }, title),
      el("p", { class: "thinking-sub" }, sub, " · ", elapsed)
    );
    return { node, timer };
  }

  function renderThinking(turn, who) {
    clearInterval(thinkingTimer);
    const beat = thinkingBeat(
      turn.startedAt,
      [el("strong", { text: who.name }), " is thinking…"],
      S.mode === "mock" ? "MOCK · pretending to search memory" : `recalling what ${who.name} saw or was told`
    );
    thinkingTimer = beat.timer;
    return beat.node;
  }

  function renderStanding(decision, who) {
    const refused = Boolean(decision.refuse);
    const box = el("div", { class: `price ${refused ? "is-refused" : ""}` });
    box.append(el("span", { class: "box-label", text: "Standing" }));
    if (refused) {
      box.append(el("span", { class: "stamp", text: "Turned away" }), el("p", { class: "price-note", text: `${who.name} will not talk to you.` }));
    } else {
      box.append(el("p", { class: "price-formula" }, el("strong", { text: String(who.mood || "calm") })), el("p", { class: "price-note", text: `${who.name} keeps no shop, but remembers and talks.` }));
    }
    return box;
  }

  function renderReceipt(sale, who) {
    const text =
      sale.reason === "sold"
        ? `Bought ${sale.item} for ${sale.price}c (base ${trimNumber(Number(sale.base_price))}c).`
        : sale.reason === "short"
          ? `${who.name} wants ${sale.price}c for the ${sale.item}. You can't afford it.`
          : `${who.name} refused to sell you the ${sale.item}.`;
    return el("p", { class: `receipt receipt-${sale.reason}` }, el("span", { class: "box-label", text: "Sale" }), text);
  }

  function renderPrice(decision, who) {
    if (who.townsfolk) return renderStanding(decision, who);
    const m = multiplierOf(decision.price_multiplier);
    const refused = Boolean(decision.refuse);
    const wares = Array.isArray(who.wares) ? who.wares.filter((w) => w && Number.isFinite(Number(w.base_price))) : [];

    const box = el("div", { class: `price ${refused ? "is-refused" : priceClass(m)}` });
    box.append(el("span", { class: "box-label", text: "Price" }));
    if (refused) {
      box.append(
        el("span", { class: "stamp", text: "Refused" }),
        el("p", { class: "price-note", text: `${who.name} will not serve you.` })
      );
      return box;
    }
    box.append(
      el("p", { class: "price-formula" }, el("span", { class: "price-base", text: "base" }), " ", el("strong", { text: formatMultiplier(m) })),
      el("p", { class: "price-note", text: describeMultiplier(m) })
    );
    if (wares.length) {
      const list = el("ul", { class: "price-wares" });
      for (const w of wares.slice(0, 2)) {
        const base = Number(w.base_price);
        list.append(
          el(
            "li",
            null,
            el("span", { class: "ware-name", text: String(w.item || "item") }),
            el("span", { class: "ware-math", text: `${trimNumber(base)} ${formatMultiplier(m)} = ` }),
            el("strong", { text: `${trimNumber(base * m)}c` })
          )
        );
      }
      box.append(list);
    }
    return box;
  }

  function renderMemories(turn, who) {
    const used = turn.decision.memories_used;
    const memories = Array.isArray(used) ? used.map(String) : [];
    const open = turn.memoriesOpen == null ? memories.length > 0 : turn.memoriesOpen;
    const details = el("details", { class: "memories", open });
    details.addEventListener("toggle", () => {
      turn.memoriesOpen = details.open;
    });
    details.append(
      el(
        "summary",
        null,
        el("span", { class: "box-label", text: "Memories used" }),
        el("span", { class: "memories-count", text: String(memories.length) })
      )
    );
    if (!memories.length) {
      details.append(el("p", { class: "memories-none", text: `${who.name} recalled nothing about you.` }));
      return details;
    }
    details.append(el("ul", { class: "memories-list" }, memories.map((m) => el("li", { text: m }))));
    return details;
  }

  function renderResponse() {
    const root = $("response");
    clearInterval(thinkingTimer);
    root.replaceChildren();
    const turn = S.turn;
    root.className = `panel response${turn ? ` is-${turn.status}` : ""}`;
    if (!turn) {
      root.append(renderEmptyResponse());
      return;
    }

    const who = findCharacter(turn.character) || { name: turn.character, role: "", emoji: "❔" };
    root.append(
      el(
        "div",
        { class: "resp-head" },
        el("span", { class: "resp-emoji", text: who.emoji || "❔" }),
        el("div", { class: "resp-who" }, el("strong", { text: who.name }), el("span", { text: who.role || "" })),
        turn.status === "done" ? moodChip(who.mood) : null
      ),
      el("p", { class: "resp-you" }, el("span", { class: "resp-you-label", text: "You" }), `“${turn.action}”`)
    );

    if (turn.status === "thinking") {
      root.append(renderThinking(turn, who));
      return;
    }
    if (turn.status === "error") {
      root.append(
        el(
          "div",
          { class: "resp-error" },
          el("p", { class: "resp-error-title", text: `${who.name} did not answer.` }),
          el("p", { class: "resp-error-sub", text: turn.error }),
          el("p", { class: "resp-error-sub", text: "Nothing is made up when the backend fails. Try again once it is back." })
        )
      );
      return;
    }

    const decision = turn.decision;
    root.append(
      el("blockquote", { class: "resp-line", text: String(decision.line || "…") }),
      ...(turn.sale ? [renderReceipt(turn.sale, who)] : []), // DOM append would print a null
      el("div", { class: "resp-foot" }, renderPrice(decision, who), renderMemories(turn, who))
    );
    const amends = turn.eventId != null && S.events.find((ev) => same(ev.id, turn.eventId) && ev.improved);
    if (amends) root.append(el("p", { class: "resp-improved", role: "status", text: improvedNote(amends) }));
  }

  // ---------- memory log ----------

  // The backend sets `improved` on an apology or favor once cognee.improve() has
  // run for that character. The note says only that: a favor can come before any
  // grudge exists, so it does not claim that one was softened.
  function improvedNote(ev) {
    return `Cognee improve ran on ${ev.improved}'s memory of you`;
  }

  function renderLog() {
    const list = $("log");
    list.replaceChildren();
    const recalled = new Set((S.graph.highlight || []).map(String));
    const counts = { pending: 0, cognifying: 0, stored: 0 };

    for (const ev of S.events.slice().reverse()) {
      const raw = String(ev.status || "unknown").toLowerCase();
      const status = KNOWN_STATUSES.includes(raw) ? raw : "unknown";
      if (status in counts) counts[status] += 1;
      const isRecalled = recalled.has(String(ev.id));
      list.append(
        el(
          "li",
          {
            class: ["log-item", `log-${status}`, isRecalled ? "is-recalled" : "", same(ev.id, S.freshEventId) ? "is-fresh" : ""].join(" "),
          },
          el(
            "div",
            { class: "log-meta" },
            el("span", { class: `badge badge-${status}`, text: raw }),
            isRecalled ? el("span", { class: "badge badge-recalled", text: "recalled" }) : null
          ),
          el("p", { class: "log-text", text: String(ev.text || "") }),
          ev.improved ? el("p", { class: "log-improved", text: improvedNote(ev) }) : null
        )
      );
    }
    if (!S.events.length) {
      list.append(el("li", { class: "log-empty", text: "Nothing remembered yet." }));
    }

    const waiting = counts.pending + counts.cognifying;
    $("log-count").textContent = S.events.length ? `${counts.stored} stored${waiting ? ` · ${waiting} settling` : ""}` : "";
  }

  // ---------- graph ----------

  function renderGraph() {
    graphView.setData(S.graph, S.characters);
    const lit = (S.graph.highlight || []).length;
    $("graph-note").textContent = lit ? "glowing: what the last reaction recalled" : "who knows whom, and what they saw";
    if (town3d) town3d.setTies(socialTies());
    updateGossip();
  }

  // The graph and Aldous open in the same space over the town, so one closes the other.
  function setGraphOpen(open) {
    $("graph-panel").hidden = !open;
    $("btn-graph").setAttribute("aria-pressed", String(open));
    if (open) setAldousOpen(false);
    measureStage();
  }

  // ---------- Aldous, the Town Historian ----------

  function setAldousOpen(open) {
    $("aldous-panel").hidden = !open;
    $("btn-aldous").setAttribute("aria-pressed", String(open));
    if (open) {
      setGraphOpen(false);
      $("aldous-question").focus();
    }
    measureStage();
  }

  // Text with every mention of the checkpoint ID lit up.
  function citing(text, checkpointId) {
    if (!checkpointId) return [text];
    return text
      .split(checkpointId)
      .flatMap((part, i) => (i ? [el("mark", { class: "checkpoint", text: checkpointId }), part] : [part]));
  }

  function renderAldousReply(reply) {
    const checkpointId = String(reply.checkpoint_id || "").trim();
    const sources = Array.isArray(reply.sources) ? reply.sources.map(String) : [];
    const memories = Array.isArray(reply.memories_used) ? reply.memories_used.map(String) : [];
    const cite = el("div", { class: "aldous-cite" });
    if (memories.length) {
      cite.append(
        el("span", { class: "box-label", text: "From the town's memory" }),
        el("ul", { class: "memories-list" }, memories.map((memory) => el("li", { text: memory })))
      );
    }
    // An answer about the build cites its checkpoint; one about the town has none to cite.
    if (checkpointId || sources.length || !memories.length) {
      cite.append(
        el(
          "p",
          { class: "aldous-cite-row" },
          el("span", { class: "box-label", text: "Entire checkpoint" }),
          checkpointId
            ? el("mark", { class: "checkpoint", text: checkpointId })
            : el("span", { class: "aldous-none", text: "Aldous cited none." }),
          el("a", { class: "aldous-link", href: ENTIRE_URL, target: "_blank", rel: "noopener", text: "Read the checkpoints on Entire ↗" })
        ),
        el("span", { class: "box-label", text: "Sources" }),
        sources.length
          ? el("ul", { class: "memories-list aldous-sources" }, sources.map((source) => el("li", { text: source })))
          : el("p", { class: "aldous-none", text: "Aldous named no sources." })
      );
    }
    return [el("blockquote", { class: "aldous-line" }, citing(String(reply.answer || "…"), checkpointId)), cite];
  }

  function renderAldous() {
    const root = $("aldous-answer");
    const ask = S.aldous;
    const waiting = Boolean(ask && ask.status === "thinking");
    clearInterval(aldousTimer);
    root.replaceChildren();
    $("aldous-question").disabled = waiting;
    $("btn-ask").disabled = waiting || !S.client;
    $("btn-ask").textContent = waiting ? "Waiting…" : "Ask";

    if (!ask) {
      root.append(
        el(
          "div",
          { class: "resp-empty" },
          el("p", {
            class: "resp-empty-sub",
            text: "Aldous keeps the town's record. Every villager knows only what they saw or were told, but all of it reaches him, along with the chronicle of how the town was built (an Entire checkpoint). Ask what the town thinks of you, or how it came to be.",
          })
        )
      );
    } else if (waiting) {
      const beat = thinkingBeat(
        ask.startedAt,
        [el("strong", { text: "Aldous" }), " is leafing through his records…"],
        S.mode === "mock" ? "MOCK · pretending to read the chronicle" : "recalling the town's memory and the chronicle · this can take a minute"
      );
      aldousTimer = beat.timer;
      root.append(beat.node);
    } else if (ask.status === "error") {
      root.append(
        el(
          "div",
          { class: "resp-error", role: "alert" },
          el("p", { class: "resp-error-title", text: "Aldous did not answer." }),
          el("p", { class: "resp-error-sub", text: ask.error }),
          el("p", { class: "resp-error-sub", text: "Nothing is made up when his records cannot be read. Try again once they are back." })
        )
      );
    } else {
      root.append(...renderAldousReply(ask.reply));
    }
  }

  async function askAldous() {
    const box = $("aldous-question");
    if (!S.client || (S.aldous && S.aldous.status === "thinking")) return;
    const question = box.value.trim() || box.defaultValue;
    box.value = question;

    S.aldous = { status: "thinking", startedAt: Date.now() };
    renderAldous();
    try {
      const reply = await S.client.aldous(question);
      if (!reply || typeof reply.answer !== "string") throw new Error("The reply had no answer in it.");
      S.aldous = { ...S.aldous, status: "done", reply };
    } catch (err) {
      S.aldous = { ...S.aldous, status: "error", error: err && err.message ? err.message : String(err) };
    }
    renderAldous();
  }

  // ---------- gossip in the 3D town ----------

  // /api/graph as lookups: which node is which character, and what each node links to.
  function graphIndex() {
    const castNames = new Map(S.characters.map((c) => [String(c.name).toLowerCase(), c.name]));
    const nameOf = new Map(); // node id -> character name
    const idsOf = new Map(); // character name -> node ids
    const labelOf = new Map();
    const kindOf = new Map();
    for (const n of S.graph.nodes) {
      const id = String(n.id);
      const label = String(n.label == null ? n.id : n.label);
      const name = castNames.get(label.toLowerCase()) || castNames.get(id.toLowerCase());
      labelOf.set(id, Grudge.prettifyLabel(label));
      kindOf.set(id, Grudge.kindOfNode(n.type));
      if (!name) continue;
      nameOf.set(id, name);
      idsOf.set(name, [...(idsOf.get(name) || []), id]);
    }
    const links = new Map(); // node id -> [{to, label}], both directions
    for (const e of S.graph.edges) {
      const a = String(e.source);
      const b = String(e.target);
      const label = Grudge.prettifyLabel(e.label);
      links.set(a, [...(links.get(a) || []), { to: b, label }]);
      links.set(b, [...(links.get(b) || []), { to: a, label }]);
    }
    return { nameOf, idsOf, labelOf, kindOf, links };
  }

  // Every pair of townsfolk the graph joins with an edge of its own, and what that edge says:
  // [{a, b, label}]. In the 3D town only these pairs call on each other, and the label is all
  // they are shown saying. With an empty graph the list is empty and nobody visits anybody.
  function socialTies() {
    const { nameOf } = graphIndex();
    const pairs = new Map();
    for (const e of S.graph.edges) {
      const a = nameOf.get(String(e.source));
      const b = nameOf.get(String(e.target));
      if (!a || !b || a === b) continue;
      const id = [a, b].sort().join("|");
      const pair = pairs.get(id) || { a, b, labels: [] };
      const label = Grudge.prettifyLabel(e.label);
      if (label && !pair.labels.includes(label)) pair.labels.push(label);
      pairs.set(id, pair);
    }
    return [...pairs.values()].map((pair) => ({ a: pair.a, b: pair.b, label: pair.labels.slice(0, 2).join(" · ") }));
  }

  // Works out, from /api/graph alone, the hops the last reaction's memory travelled between
  // characters: [{from, to, label}] in order. `highlight` gives the path and the edges give
  // the tie. Nothing about who is related to whom lives in this file.
  function gossipHops() {
    const { nameOf, idsOf, labelOf, kindOf, links } = graphIndex();

    // The tie between two characters, read off the graph: a direct edge if there is one,
    // otherwise the shortest route through shared nodes such as a family.
    function tie(from, to) {
      const goals = new Set(idsOf.get(to) || []);
      let trails = (idsOf.get(from) || []).map((id) => ({ id, parts: [] }));
      const seen = new Set(trails.map((t) => t.id));
      for (let depth = 0; depth < 3 && trails.length; depth++) {
        const found = [];
        const next = [];
        for (const trail of trails) {
          for (const link of links.get(trail.id) || []) {
            if (goals.has(link.to)) {
              found.push([...trail.parts, link.label]);
            } else if (!seen.has(link.to) && !nameOf.has(link.to) && kindOf.get(link.to) !== "event") {
              seen.add(link.to);
              next.push({ id: link.to, parts: [...trail.parts, link.label, labelOf.get(link.to)] });
            }
          }
        }
        if (found.length) {
          const parts = depth === 0 ? found.flat() : found[0];
          return [...new Set(parts.filter(Boolean))].slice(0, 3).join(" · ");
        }
        trails = next;
      }
      return "";
    }

    const done = S.turn && S.turn.status === "done" ? S.turn : null;
    let chain = [];
    for (const id of S.graph.highlight || []) {
      const name = nameOf.get(String(id));
      if (name && name !== chain[chain.length - 1]) chain.push(name);
    }
    // A path that does not end at whoever just spoke belongs to an older reaction.
    if (done && chain.length && !same(chain[chain.length - 1], done.character)) chain = [];
    if (chain.length > 1) {
      return chain.slice(1).map((to, i) => ({ from: chain[i], to, label: tie(chain[i], to) }));
    }

    // No hop between characters: if the reaction still cited memories, they were its own.
    const who = done ? findCharacter(done.character) : null;
    const cited = done && Array.isArray(done.decision.memories_used) ? done.decision.memories_used.length : 0;
    return who && cited ? [{ from: who.name, to: who.name, label: "" }] : [];
  }

  // Plays the arcs for the last reaction, once per reaction, and frames whoever is on the path.
  function updateGossip() {
    if (!town3d) return;
    const waiting = S.turn && S.turn.status !== "done";
    const hops = waiting ? [] : gossipHops();
    const sig = JSON.stringify(hops) + (S.turn ? S.turn.startedAt : "");
    if (sig === gossipSig) return;
    gossipSig = sig;
    town3d.setGossip(hops);
    const onPath = [...new Set(hops.flatMap((hop) => [hop.from, hop.to]))];
    if (onPath.length > 1) town3d.focus(onPath);
  }

  // Tells the 3D town which part of the window the panels leave uncovered, so it frames itself there.
  function measureStage() {
    if (!town3d) return;
    const stage = $("stage").getBoundingClientRect();
    const open = [$("graph-panel"), $("aldous-panel")].find((panel) => !panel.hidden);
    const top = $("btn-overview").getBoundingClientRect().bottom; // below the row of stage buttons
    const floor = (open || $("town")).getBoundingClientRect().top;
    town3d.setFreeRect({ x: stage.left, y: top, w: stage.width, h: floor - top });
  }

  // Three.js comes from a CDN through the import map in index.html. If it cannot load (offline,
  // blocked, no WebGL) the roster, the chat and the 2D graph still run the whole town.
  async function loadScene() {
    const note = $("scene-note");
    const slow = setTimeout(() => {
      note.textContent = "Still fetching the 3D town from the CDN… everything else already works.";
      note.hidden = false;
    }, 8000);
    try {
      const { createTownScene } = await import("./scene.js");
      town3d = createTownScene($("scene"), $("scene-labels"), {
        onSelect: (name) => selectCharacter(name, "pick"),
        onApproach: (name) => selectCharacter(name, "near"),
        onTalk: (name) => selectCharacter(name, "talk"),
        onWalk: stopTalking,
        onNearby: (names) => {
          S.nearby = names;
          renderRoster();
        },
      });
      document.body.classList.add("has-3d");
      note.hidden = true;
      measureStage();
      syncScene();
      town3d.setTies(socialTies());
      updateGossip();
    } catch (err) {
      console.error(err);
      note.textContent =
        "The 3D town could not load (Three.js comes from a CDN and needs WebGL). Everything else still works: pick a townsperson below.";
      note.hidden = false;
      setGraphOpen(true);
      S.talking = true; // no town to walk around: the chat box is always open
      renderAction();
    } finally {
      clearTimeout(slow);
    }
  }

  // ---------- data ----------

  function applyState(data) {
    S.characters = Array.isArray(data.characters) ? data.characters : [];
    S.events = Array.isArray(data.events) ? data.events : [];
    S.player = data.player && typeof data.player === "object" ? data.player : null;
    S.wanted = data.wanted && typeof data.wanted === "object" ? data.wanted : null;
    if (!S.selected || !findCharacter(S.selected)) {
      S.selected = S.characters.length ? S.characters[0].name : null;
    }
    if (S.awaitingEventId != null && S.events.some((ev) => same(ev.id, S.awaitingEventId))) {
      S.awaitingEventId = null;
    }

    const nextEventSig = JSON.stringify(S.events.map((ev) => [ev.id, ev.status, ev.improved]));
    const eventsChanged = nextEventSig !== eventSig;
    eventSig = nextEventSig;

    const nextStateSig =
      JSON.stringify(S.characters) + JSON.stringify(S.player) + JSON.stringify(S.wanted) + nextEventSig + S.selected;
    if (nextStateSig !== stateSig) {
      stateSig = nextStateSig;
      renderTown();
      renderAction();
      renderLog();
      renderWanted();
      callTheMob();
      callTheWatch();
      if (S.turn && S.turn.status === "done") renderResponse();
      if (graphView) graphView.setData(S.graph, S.characters);
    }
    return eventsChanged;
  }

  function applyGraph(data) {
    S.graph = {
      nodes: Array.isArray(data && data.nodes) ? data.nodes : [],
      edges: Array.isArray(data && data.edges) ? data.edges : [],
      highlight: Array.isArray(data && data.highlight) ? data.highlight : [],
    };
    renderGraph();
    renderLog();
  }

  function setConnection(kind, text) {
    const pill = $("conn");
    pill.className = `conn conn-${kind}`;
    pill.textContent = text;
  }

  // Pulls state, and the graph too when asked or when the remembered events changed.
  async function refresh(opts) {
    const wantGraph = Boolean(opts && opts.graph);
    try {
      const eventsChanged = applyState(await S.client.state());
      if (S.bootError) {
        S.bootError = null;
        stateSig = "";
        renderTown();
      }
      if (wantGraph || eventsChanged) applyGraph(await S.client.graph());
      setConnection(S.mode === "mock" ? "mock" : "live", S.mode === "mock" ? "mock data" : "live · Cognee memory");
    } catch (err) {
      S.bootError = S.characters.length ? null : err;
      setConnection("error", "API error");
      console.error(err);
      if (!S.characters.length) renderTown();
    }
  }

  function settling() {
    return S.awaitingEventId != null || S.events.some((ev) => String(ev.status).toLowerCase() !== "stored");
  }

  // Polls only while an event is still pending or cognifying, so an idle page makes no requests.
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!settling() || pollCount >= POLL_LIMIT) return;
    pollTimer = setTimeout(async () => {
      pollCount += 1;
      await refresh();
      schedulePoll();
    }, POLL_MS);
  }

  // typed: the words came from the chat box, which gets the keyboard back for the next line.
  // A quick action leaves the keyboard with walking.
  async function act(character, action, typed = false) {
    const text = String(action || "").trim();
    if (S.busy || !character || !text) return;

    S.busy = true;
    S.selected = character;
    S.turn = { character, action: text, status: "thinking", startedAt: Date.now() };
    renderTown();
    renderAction();
    renderResponse();
    updateGossip(); // clears the arcs of the previous reaction
    if (town3d) {
      town3d.say(null); // and whatever was last said out loud
      town3d.walkTo(character);
    }

    try {
      const result = await S.client.act(character, text);
      const decision = result && result.decision;
      if (!decision || typeof decision !== "object") throw new Error("The reply had no decision in it.");
      S.turn = { ...S.turn, status: "done", decision };
      if (town3d && decision.line) town3d.say(character, String(decision.line)); // their own words, over their head
      if (result.event_id != null) {
        S.turn.eventId = result.event_id; // lets the reply show when its amends were improved
        S.freshEventId = result.event_id;
        S.awaitingEventId = result.event_id;
      }
      $("action-text").value = "";
    } catch (err) {
      S.turn = { ...S.turn, status: "error", error: err && err.message ? err.message : String(err) };
    }

    S.busy = false;
    stateSig = "";
    renderTown();
    renderAction();
    renderResponse();
    if (typed && S.talking) $("action-text").focus(); // not if they have walked off meanwhile
    await refresh({ graph: true });
    pollCount = 0;
    schedulePoll();
  }

  // One purchase off a keeper's shelf. The keeper decides at that moment, from a fresh recall,
  // whether to sell and at what price; the server takes the coins.
  async function buy(character, item) {
    if (S.busy || !character || !item || !S.client.buy) return;
    S.busy = true;
    S.selected = character;
    S.turn = { character, action: `I'd like to buy one ${item}.`, status: "thinking", startedAt: Date.now() };
    renderTown();
    renderAction();
    renderResponse();
    updateGossip();
    if (town3d) {
      town3d.say(null);
      town3d.walkTo(character);
    }
    try {
      const result = await S.client.buy(character, item);
      const decision = result && result.decision;
      if (!decision || typeof decision !== "object") throw new Error("The reply had no decision in it.");
      S.turn = { ...S.turn, status: "done", decision, sale: result.sale || null };
      if (result.player) S.player = result.player;
      if (town3d && decision.line) town3d.say(character, String(decision.line));
    } catch (err) {
      S.turn = { ...S.turn, status: "error", error: err && err.message ? err.message : String(err) };
    }
    S.busy = false;
    stateSig = "";
    renderTown();
    renderAction();
    renderResponse();
    await refresh({ graph: true });
  }

  async function resetTown() {
    const button = $("btn-reset");
    if (S.busy || !S.client) return;
    if (!button.classList.contains("is-armed")) {
      button.classList.add("is-armed");
      button.textContent = "Press again to wipe";
      resetArmTimer = setTimeout(disarmReset, 3500);
      return;
    }
    clearTimeout(resetArmTimer);
    button.disabled = true;
    button.textContent = "Resetting…";
    S.busy = true;
    renderAction();
    try {
      await S.client.reset();
      S.turn = null;
      S.freshEventId = null;
      S.awaitingEventId = null;
      renderResponse();
      if (town3d) {
        town3d.say(null);
        town3d.focus([]);
      }
    } catch (err) {
      S.turn = { character: S.selected || "The town", action: "Reset town", status: "error", error: err.message };
      renderResponse();
    }
    S.busy = false;
    disarmReset();
    stateSig = "";
    await refresh({ graph: true });
    renderAction();
    pollCount = 0;
    schedulePoll();
  }

  function disarmReset() {
    const button = $("btn-reset");
    button.classList.remove("is-armed");
    button.textContent = "Reset town";
  }

  // ---------- boot ----------

  function wire() {
    $("action-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      act(S.selected, $("action-text").value, true);
    });
    $("action-text").addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        act(S.selected, $("action-text").value, true);
      } else if (ev.key === "Escape") {
        ev.target.blur(); // hands the keyboard back to walking
      }
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && !$("aldous-panel").contains(ev.target)) stopTalking();
    });
    $("btn-refresh").addEventListener("click", () => {
      if (!S.client) return;
      pollCount = 0;
      refresh({ graph: true }).then(schedulePoll);
    });
    $("btn-reset").addEventListener("click", resetTown);
    $("backpack").addEventListener("toggle", placeBackpack);
    $("btn-graph").addEventListener("click", () => setGraphOpen($("graph-panel").hidden));
    $("btn-aldous").addEventListener("click", () => setAldousOpen($("aldous-panel").hidden));
    $("aldous-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      askAldous();
    });
    $("aldous-question").addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        askAldous();
      }
    });
    $("btn-overview").addEventListener("click", () => town3d && town3d.focus([]));
    const watcher = new ResizeObserver(measureStage);
    watcher.observe($("stage"));
    watcher.observe($("town"));
  }

  async function boot() {
    wire();
    graphView = Grudge.createGraph($("graph"), $("graph-tip"));
    loadScene(); // not awaited: the panels work while Three.js is still on its way
    renderTown();
    renderAction();
    renderResponse();
    renderLog();
    renderAldous();

    let conn;
    try {
      conn = await Grudge.connect();
    } catch (err) {
      S.bootError = err;
      setConnection("error", "failed to start");
      renderTown();
      return;
    }

    S.client = conn.client;
    S.mode = conn.mode;
    renderAldous(); // the Ask button waits for a client
    if (conn.mode === "mock") {
      document.body.classList.add("is-mock");
      $("mock-banner").hidden = false;
      $("scene-mock").hidden = false;
      $("mock-reason").textContent = `${conn.reason} · fake responses from mock.js, not Cognee`;
    }
    if (conn.error) {
      S.bootError = conn.error;
      setConnection("error", "API error");
      renderTown();
      return;
    }
    if (conn.state) applyState(conn.state);
    await refresh({ graph: true });
    schedulePoll();
  }

  boot();
})();
