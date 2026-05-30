let indexData = null;
let currentReplay = null;
let currentGame = null;
let eventIndex = 0;
let playTimer = null;
let replayRoot = "tournament_output";
const ACTION_DELAY_MS = 1000;
const PHASE_DELAY_MS = 1400;

const gameSelect = document.querySelector("#gameSelect");
const turnLabel = document.querySelector("#turnLabel");
const eventBanner = document.querySelector("#eventBanner");
const playerField = [
  document.querySelector("#playerSlot0"),
  document.querySelector("#playerSlot1"),
  document.querySelector("#playerSlot2"),
];
const opponentField = [
  document.querySelector("#opponentSlot0"),
  document.querySelector("#opponentSlot1"),
  document.querySelector("#opponentSlot2"),
];
const playerHand = document.querySelector("#playerHand");
const opponentHand = document.querySelector("#opponentHand");
const player0Panel = document.querySelector("#player0Panel");
const player1Panel = document.querySelector("#player1Panel");
const eventLog = document.querySelector("#eventLog");
const playPause = document.querySelector("#playPause");

function cardLabel(name) {
  return name ? name.replaceAll("_", " ") : "";
}

function assetName(name) {
  return String(name ?? "")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

function cardArtUrl(card) {
  return `assets/cards/${assetName(card?.name)}.png`;
}

function deckArtUrl(deckName) {
  return `assets/decks/${assetName(deckName)}.svg`;
}

function formatStage(game) {
  if (game.stage === "swiss") return `Swiss Round ${game.round}`;
  return String(game.stage ?? "Replay")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function replayLabel(game) {
  const gameNumber = game.gameInMatch ?? game.gameInSet ?? "?";
  return `${formatStage(game)} | ${game.player0} vs ${game.player1} | Game ${gameNumber}`;
}

function cardElement(card) {
  if (!card) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Empty";
    return empty;
  }
  const node = document.createElement("div");
  node.className = `fieldCard ${card.type === "magic" ? "magic" : "monster"}`;
  const stats = card.type === "monster"
    ? `${card.attack}<br>${card.defense}`
    : `${String(card.magicType ?? "").toUpperCase()}<br>${card.value >= 0 ? "+" : ""}${card.value}`;
  node.innerHTML = `
    <div class="fieldName">${cardLabel(card.name)}</div>
    <div class="fieldCost">${card.cost}</div>
    <img src="${cardArtUrl(card)}" alt="">
    <div class="fieldStats">${stats}</div>
  `;
  return node;
}

function handLines(card) {
  if (!card) return ["", "", ""];
  if (card.type === "monster") {
    return [`Cost ${card.cost}`, `ATK ${card.attack}`, `DEF ${card.defense}`];
  }
  return [
    `Cost ${card.cost}`,
    String(card.magicType ?? "").toUpperCase(),
    `${card.value >= 0 ? "+" : ""}${card.value}`,
  ];
}

function handCardElement(card) {
  const node = document.createElement("div");
  node.className = "handCard";
  if (card?.type === "magic" && card.value > 0) {
    node.classList.add("magicPositive");
  } else if (card?.type === "magic" && card.value < 0) {
    node.classList.add("magicNegative");
  }
  if (card) {
    node.style.backgroundImage = `url('${cardArtUrl(card)}')`;
  }
  node.innerHTML = handLines(card).map((line) => `<div>${line}</div>`).join("");
  node.title = cardLabel(card?.name);
  return node;
}

function handMoreElement() {
  const node = document.createElement("div");
  node.className = "handMore";
  node.textContent = "...";
  return node;
}

function eventText(event) {
  if (!event) return "";
  if (event.type === "phase") return event.label;
  if (event.type === "starting_draw") return `Player ${event.player} draws starting card ${cardLabel(event.card)}`;
  if (event.type === "turn_start") return `Turn ${event.turn}`;
  if (event.type === "draw") return `Player ${event.player} draws ${cardLabel(event.card)}`;
  if (event.type === "commands") return `Commands submitted: Player 0 = ${event.player0}, Player 1 = ${event.player1}`;
  if (event.type === "command") {
    const card = event.card ? ` (${cardLabel(event.card)})` : "";
    return `Player ${event.player} uses ${event.command}${card} from hand ${event.handIndex}: ${event.accepted ? "accepted" : "ignored"}`;
  }
  if (event.type === "direct_attack") {
    return `Slot ${event.slot}: Player ${event.attacker}'s ${cardLabel(event.card)} attacks directly for ${event.damage}`;
  }
  if (event.type === "battle") {
    const destroyed = [];
    if (event.player0Destroyed) destroyed.push(`${cardLabel(event.player0Card)} destroyed`);
    if (event.player1Destroyed) destroyed.push(`${cardLabel(event.player1Card)} destroyed`);
    const suffix = destroyed.length ? ` (${destroyed.join(", ")})` : "";
    return `Slot ${event.slot}: ${cardLabel(event.player0Card)} vs ${cardLabel(event.player1Card)}, damage P0=${event.player0Damage}, P1=${event.player1Damage}${suffix}`;
  }
  if (event.type === "life") return `Life totals: Player 0 = ${event.player0}, Player 1 = ${event.player1}`;
  if (event.type === "result") return event.result;
  if (event.type === "snapshot") return `Board snapshot: ${event.label}`;
  return JSON.stringify(event);
}

function addPhaseEvents(events) {
  if (events.some((event) => event.type === "phase")) {
    return events;
  }
  const expanded = [];
  const battleShown = new Set();
  for (const event of events) {
    if (event.type === "turn_start") {
      expanded.push({ turn: event.turn, type: "phase", label: "DRAW PHASE" });
    } else if (event.type === "commands") {
      expanded.push({ turn: event.turn, type: "phase", label: "COMMAND PHASE" });
      battleShown.delete(event.turn);
    } else if ((event.type === "battle" || event.type === "direct_attack") && !battleShown.has(event.turn)) {
      expanded.push({ turn: event.turn, type: "phase", label: "BATTLE PHASE" });
      battleShown.add(event.turn);
    }
    expanded.push(event);
  }
  return expanded;
}

function firstPlayableEventIndex(events) {
  const firstTurnStart = events.findIndex(
    (event) => event.type === "phase" && event.label === "TURN STARTS" && event.turn === 1
  );
  if (firstTurnStart >= 0) return firstTurnStart;
  return events.findIndex((event) => event.type !== "starting_draw" && event.type !== "snapshot");
}

function nextActionIndex(start) {
  if (!currentReplay) return start;
  for (let i = start + 1; i < currentReplay.events.length; ++i) {
    if (currentReplay.events[i].type !== "snapshot") return i;
  }
  return currentReplay.events.length - 1;
}

function previousActionIndex(start) {
  if (!currentReplay) return start;
  for (let i = start - 1; i >= 0; --i) {
    if (currentReplay.events[i].type !== "snapshot") return i;
  }
  return 0;
}

function latestSnapshot() {
  if (!currentReplay) return null;
  for (let i = eventIndex; i >= 0; --i) {
    const event = currentReplay.events[i];
    if (event.type === "snapshot") return event;
  }
  return currentReplay.events.find((event) => event.type === "snapshot") ?? null;
}

function nextSnapshotAfter(index) {
  if (!currentReplay) return null;
  for (let i = index + 1; i < currentReplay.events.length; ++i) {
    if (currentReplay.events[i].type === "snapshot") return currentReplay.events[i];
  }
  return null;
}

function renderField(slots, cards) {
  for (let slot = 0; slot < 3; ++slot) {
    const slotNode = slots[slot];
    slotNode.innerHTML = "";
    slotNode.appendChild(cardElement(cards?.[slot] ?? null));
  }
}

function renderHand(container, cards) {
  container.innerHTML = "";
  const visible = cards?.length >= 5 ? cards.slice(0, 4) : (cards ?? []).slice(0, 5);
  for (const card of visible) {
    container.appendChild(handCardElement(card));
  }
  if ((cards?.length ?? 0) >= 5) {
    container.appendChild(handMoreElement());
  }
  while (container.children.length < 5) {
    const empty = document.createElement("div");
    empty.className = "handCard";
    container.appendChild(empty);
  }
}

function renderPlayerPanel(container, player, studentId, deckName) {
  const graveSize = player?.graveyardSize ?? player?.graveSize ?? player?.graveyardCount;
  const graveTop = player?.graveyardTop ?? player?.graveTop ?? player?.topGraveyardCard;
  const graveMarkup = graveSize !== undefined
    ? `<div class="pileBox">Grave<br>${graveSize}</div>`
    : graveTop
      ? `<div class="pileBox graveTopArt">Grave<img src="${cardArtUrl(graveTop)}" alt=""></div>`
      : "";
  container.classList.toggle("noGrave", graveMarkup === "");
  container.innerHTML = `
    <div class="playerHeader">${studentId}</div>
    <div class="pileBox deckPile">Deck<br>${player?.deckSize ?? "??"}</div>
    <div class="metrics">
      <div>LP: ${player?.life ?? "-"}</div>
      <div>Cost: ${player?.cost ?? "-"}/8</div>
    </div>
    ${graveMarkup}
    <div class="deckArt"><img src="${deckArtUrl(deckName)}" alt=""></div>
  `;
}

function renderLog() {
  eventLog.innerHTML = "";
  if (!currentReplay) return;
  const start = Math.max(0, eventIndex - 9);
  const visible = currentReplay.events.slice(start, eventIndex + 1);
  for (const event of visible) {
    const row = document.createElement("div");
    row.className = "logLine";
    row.textContent = eventText(event);
    eventLog.appendChild(row);
  }
}

function render() {
  if (!currentReplay || !currentGame) return;
  const event = currentReplay.events[eventIndex] ?? currentReplay.events[0];
  const snapshot = latestSnapshot();
  const players = snapshot?.players ?? [{}, {}];
  turnLabel.textContent = `TURN: ${event?.turn ?? "-"}`;
  eventBanner.textContent = eventText(event);
  eventBanner.classList.toggle("phaseVisible", event?.type === "phase");
  renderField(opponentField, players[1]?.field ?? []);
  renderField(playerField, players[0]?.field ?? []);
  renderHand(opponentHand, players[1]?.hand ?? []);
  renderHand(playerHand, players[0]?.hand ?? []);
  renderPlayerPanel(player0Panel, players[0], currentGame.player0, currentGame.deck0);
  renderPlayerPanel(player1Panel, players[1], currentGame.player1, currentGame.deck1);
  renderLog();
}

function slotElement(player, slot) {
  const slots = player === 0 ? playerField : opponentField;
  return slots[slot] ?? null;
}

function panelElement(player) {
  return player === 0 ? player0Panel : player1Panel;
}

function deckElement(player) {
  return panelElement(player).querySelector(".deckPile") ?? panelElement(player);
}

function handElement(player, handIndex) {
  const hand = player === 0 ? playerHand : opponentHand;
  const index = handIndex >= 4 ? 4 : Math.max(0, handIndex);
  return hand.children[index] ?? hand.children[hand.children.length - 1] ?? panelElement(player);
}

function drawTargetElement(player) {
  const snapshot = latestSnapshot();
  const handSize = snapshot?.players?.[player]?.handSize ?? 0;
  return handElement(player, handSize >= 4 ? 4 : handSize);
}

function centerOf(element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function animateFloatingCard(label, from, to, magic = false) {
  const node = document.createElement("div");
  node.className = `floatingCard ${magic ? "magic" : ""}`;
  node.style.backgroundImage = `url('${cardArtUrl({ name: label || "Card" })}')`;
  node.style.left = `${from.x - 67}px`;
  node.style.top = `${from.y - 90}px`;
  document.body.appendChild(node);
  requestAnimationFrame(() => {
    node.style.left = `${to.x - 67}px`;
    node.style.top = `${to.y - 90}px`;
    node.style.opacity = "0.92";
  });
  setTimeout(() => node.remove(), 820);
}

function pulse(element) {
  if (!element) return;
  element.classList.remove("pulse");
  void element.offsetWidth;
  element.classList.add("pulse");
}

function animateCommand(event) {
  if (!event.accepted) return;
  const sourceIndex = event.currentHandIndex ?? event.handIndex;
  const source = centerOf(handElement(event.player, sourceIndex));
  if (event.command === "summon") {
    const target = slotElement(event.player, event.targetSlot);
    if (!target) return;
    animateFloatingCard(event.card, source, centerOf(target));
    pulse(target);
    return;
  }
  if (event.command === "boost magic") {
    const target = slotElement(event.targetPlayer, event.targetSlot);
    if (!target) return;
    animateFloatingCard(event.card, source, centerOf(target), true);
    pulse(target);
    const after = nextSnapshotAfter(eventIndex);
    const card = after?.players?.[event.targetPlayer]?.field?.[event.targetSlot];
    if (card) {
      eventBanner.textContent += ` | ${event.targetStat.toUpperCase()} becomes ${event.targetStat === "attack" ? card.attack : card.defense}`;
    }
    return;
  }
  if (event.command === "field magic") {
    const target = panelElement(event.targetPlayer);
    animateFloatingCard(event.card, source, centerOf(target), true);
    pulse(target);
    const after = nextSnapshotAfter(eventIndex);
    const life = after?.players?.[event.targetPlayer]?.life;
    if (life !== undefined) {
      eventBanner.textContent += ` | Player ${event.targetPlayer} life becomes ${life}`;
    }
  }
}

function animateDraw(event) {
  const source = centerOf(deckElement(event.player));
  const target = centerOf(drawTargetElement(event.player));
  animateFloatingCard(event.card, source, target);
  pulse(deckElement(event.player));
  pulse(drawTargetElement(event.player));
}

function animateEvent(event) {
  if (!event) return;
  if (event.type === "phase") {
    return;
  }
  if (event.type === "draw") {
    animateDraw(event);
  } else if (event.type === "command") {
    animateCommand(event);
  } else if (event.type === "direct_attack") {
    pulse(panelElement(1 - event.attacker));
  } else if (event.type === "battle") {
    pulse(slotElement(0, event.slot));
    pulse(slotElement(1, event.slot));
  } else if (event.type === "life") {
    pulse(player0Panel);
    pulse(player1Panel);
  }
}

function goToEvent(index, animate = true) {
  if (!currentReplay) return;
  eventIndex = Math.max(0, Math.min(currentReplay.events.length - 1, index));
  render();
  if (animate) animateEvent(currentReplay.events[eventIndex]);
}

function stepForward() {
  if (!currentReplay) return;
  const next = nextActionIndex(eventIndex);
  if (next === eventIndex) {
    stopPlayback();
    return;
  }
  goToEvent(next, true);
}

function scheduleNextStep() {
  const event = currentReplay?.events?.[eventIndex];
  const delay = event?.type === "phase" ? PHASE_DELAY_MS : ACTION_DELAY_MS;
  playTimer = setTimeout(() => {
    playTimer = null;
    stepForward();
    if (playPause.textContent === "Pause" && currentReplay) {
      scheduleNextStep();
    }
  }, delay);
}

function stopPlayback() {
  if (playTimer) {
    clearTimeout(playTimer);
    playTimer = null;
  }
  playPause.textContent = "Play";
}

function startPlayback() {
  stopPlayback();
  playPause.textContent = "Pause";
  scheduleNextStep();
}

async function loadReplay(gameIndex) {
  stopPlayback();
  currentGame = indexData.games[gameIndex];
  const response = await fetch(`${replayRoot}/${currentGame.replay}`);
  currentReplay = await response.json();
  currentReplay.events = addPhaseEvents(currentReplay.events ?? []);
  const startIndex = firstPlayableEventIndex(currentReplay.events);
  eventIndex = startIndex >= 0 ? startIndex : 0;
  goToEvent(eventIndex, false);
}

function populateGameSelect() {
  gameSelect.innerHTML = "";
  indexData.games.forEach((game, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = replayLabel(game);
    gameSelect.appendChild(option);
  });
}

document.querySelector("#prevEvent").addEventListener("click", () => {
  stopPlayback();
  goToEvent(previousActionIndex(eventIndex), false);
});

document.querySelector("#nextEvent").addEventListener("click", () => {
  stopPlayback();
  stepForward();
});

playPause.addEventListener("click", () => {
  if (playTimer) {
    stopPlayback();
  } else {
    startPlayback();
  }
});

gameSelect.addEventListener("change", () => loadReplay(Number(gameSelect.value)));

async function main() {
  const params = new URLSearchParams(window.location.search);
  replayRoot = (params.get("output") || "tournament_output").replace(/^\/+|\/+$/g, "");
  const response = await fetch(`${replayRoot}/index.json`);
  indexData = await response.json();
  populateGameSelect();
  if (indexData.games.length) {
    const matchParam = params.get("match");
    const startIndex = matchParam ? parseInt(matchParam) : 0;
    gameSelect.value = String(startIndex);
    await loadReplay(startIndex);
  }
}

main().catch((error) => {
  eventBanner.textContent = `Could not load ${replayRoot}/index.json: ${error}`;
});
