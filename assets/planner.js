import { parseEntryId, buildDemoSquad, validatePlannerData, freshnessText } from "./planner-onboarding.mjs";
import { predictPlayerPoints, predictionMethodology } from "./predictions.mjs";
import { loadHistory } from "./prediction-history.mjs";
import { optimizeSquad } from "./optimizer.mjs";
import { anchoredBank, validBankAnchor } from "./draft-budget.mjs";

const API_BASE = String(window.FPLVERSE_CONFIG?.apiBaseUrl || "").replace(/\/$/, "");

const elements = {
  form: document.querySelector("#plannerEntryForm"),
  entryId: document.querySelector("#plannerEntryId"),
  loadButton: document.querySelector("#loadSquadButton"),
  status: document.querySelector("#plannerStatus"),
  workspace: document.querySelector("#plannerWorkspace"),
  avatar: document.querySelector("#plannerAvatar"),
  teamName: document.querySelector("#plannerTeamName"),
  managerName: document.querySelector("#plannerManagerName"),
  sourceGameweek: document.querySelector("#sourceGameweek"),
  bank: document.querySelector("#plannerBank"),
  transferCount: document.querySelector("#transferCount"),
  tabs: document.querySelector("#gameweekTabs"),
  pitch: document.querySelector("#pitch"),
  bench: document.querySelector("#bench"),
  pitchSubtitle: document.querySelector("#pitchSubtitle"),
  transferTitle: document.querySelector("#transferTitle"),
  transferHint: document.querySelector("#transferHint"),
  transferTools: document.querySelector("#transferTools"),
  search: document.querySelector("#playerSearch"),
  sort: document.querySelector("#playerSort"),
  positionButtons: [...document.querySelectorAll("[data-position-filter]")],
  metricHeader: document.querySelector("#replacementMetricHeader"),
  predictionNote: document.querySelector("#predictionNote"),
  replacements: document.querySelector("#replacementList"),
  reset: document.querySelector("#resetDraft"),
  draftState: document.querySelector("#draftState"),
};

const state = {
  entryId: null,
  demo: false,
  fetchedAt: null,
  refreshFailed: false,
  busy: false,
  profile: null,
  bootstrap: null,
  fixtures: [],
  picks: null,
  sourceGw: null,
  activeGw: null,
  original: [],
  squad: [],
  bankAnchor: null,
  selectedSlot: null,
  substituteFrom: null,
  expandedPlayerId: null,
  positionFilter: 1,
};

const positionLabels = { 1: "GK", 2: "DEF", 3: "MID", 4: "FWD" };
const positionNames = { 1: "goalkeeper", 2: "defender", 3: "midfielder", 4: "forward" };

const clubPalettes = {
  ARS: ["#ef233c", "#063672", "#ffffff"],
  AVL: ["#670e36", "#95bfe5", "#ffffff"],
  BOU: ["#d71920", "#151515", "#ffffff"],
  BRE: ["#e30613", "#ffffff", "#ffffff"],
  BHA: ["#0057b8", "#ffffff", "#ffffff"],
  CHE: ["#034694", "#dba111", "#ffffff"],
  COV: ["#69b3e7", "#17365d", "#10243c"],
  CRY: ["#1b458f", "#c4122e", "#ffffff"],
  EVE: ["#003399", "#ffffff", "#ffffff"],
  FUL: ["#171717", "#cc0000", "#ffffff"],
  HUL: ["#f5a12d", "#171717", "#171717"],
  IPS: ["#0044aa", "#ffffff", "#ffffff"],
  LEE: ["#ffcd00", "#1d428a", "#172b4d"],
  LIV: ["#c8102e", "#00b2a9", "#ffffff"],
  MCI: ["#6cabdd", "#1c2c5b", "#10243c"],
  MUN: ["#da291c", "#fbe122", "#ffffff"],
  NEW: ["#202020", "#ffffff", "#ffffff"],
  NFO: ["#dd0000", "#ffffff", "#ffffff"],
  TOT: ["#132257", "#ffffff", "#ffffff"],
  SUN: ["#eb172b", "#171717", "#ffffff"],
};

function clubPalette(team) {
  return clubPalettes[team?.short_name] || ["#6d5bd0", "#67d6ff", "#ffffff"];
}

function applyClubPalette(node, team) {
  const [primary, secondary, text] = clubPalette(team);
  node.style.setProperty("--club-primary", primary);
  node.style.setProperty("--club-secondary", secondary);
  node.style.setProperty("--club-text", text);
}

function fallbackShirtFor(team) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "player-shirt fallback-shirt");
  svg.setAttribute("viewBox", "0 0 64 64");
  svg.setAttribute("aria-hidden", "true");

  const body = document.createElementNS(svg.namespaceURI, "path");
  body.setAttribute("d", "M22 8c2.5 4 6 6 10 6s7.5-2 10-6l8 4 9 14-9 6-4-7v32H18V25l-4 7-9-6 9-14 8-4Z");
  body.setAttribute("class", "jersey-body");

  const stripe = document.createElementNS(svg.namespaceURI, "path");
  stripe.setAttribute("d", "M29 14h6v43h-6z");
  stripe.setAttribute("class", "jersey-stripe");

  const collar = document.createElementNS(svg.namespaceURI, "path");
  collar.setAttribute("d", "M25 9c1.7 2.5 4 3.7 7 3.7S37.3 11.5 39 9");
  collar.setAttribute("class", "jersey-collar");

  svg.append(body, stripe, collar);
  return svg;
}

function shirtFor(player, team) {
  const settings = state.bootstrap?.game_settings || {};
  const exclusions = settings.ui_special_shirt_exclusions || [];
  const variant = settings.ui_use_special_shirts && !exclusions.includes(player.code) ? "special" : "standard";
  const teamCode = player.has_temporary_code ? 0 : team?.code;
  if (!teamCode) return fallbackShirtFor(team);
  const goalkeeperSuffix = player.element_type === 1 ? "_1" : "";
  const path = `https://fantasy.premierleague.com/dist/img/shirts/${variant}/shirt_${teamCode}${goalkeeperSuffix}`;
  const picture = document.createElement("picture");
  picture.className = "player-shirt-picture";
  const source = document.createElement("source");
  source.type = "image/webp";
  source.srcset = `${path}-66.webp 66w, ${path}-110.webp 110w, ${path}-220.webp 220w`;
  const image = document.createElement("img");
  image.className = "player-shirt";
  image.src = `${path}-110.png`;
  image.srcset = `${path}-66.png 66w, ${path}-110.png 110w, ${path}-220.png 220w`;
  image.sizes = "(max-width: 520px) 52px, 66px";
  image.alt = `${team.name} ${player.element_type === 1 ? "goalkeeper " : ""}shirt`;
  image.loading = "lazy";
  image.addEventListener("error", () => picture.replaceWith(fallbackShirtFor(team)), { once: true });
  picture.append(source, image);
  return picture;
}

function apiUrl(path) {
  if (!API_BASE) throw new Error("The live FPL service is not configured.");
  return `${API_BASE}${path}`;
}

async function apiGet(path) {
  const response = await fetch(apiUrl(path), { cache: "no-store" });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "FPL data could not be loaded.");
  return body;
}

function showStatus(message = "", type = "") {
  elements.status.textContent = message;
  elements.status.className = `status${type ? ` ${type}` : ""}`;
}

function initials(profile) {
  return [profile.player_first_name, profile.player_last_name]
    .filter(Boolean)
    .map((name) => name[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "FV";
}

function playersById() {
  return new Map((state.bootstrap?.elements || []).map((player) => [player.id, player]));
}

function teamsById() {
  return new Map((state.bootstrap?.teams || []).map((team) => [team.id, team]));
}

function playerFor(slot) {
  return playersById().get(slot.element);
}

function slotType(slot) {
  return playerFor(slot)?.element_type || Number(slot.replacement_type);
}

function formatMoney(tenths) {
  const value = Number(tenths || 0) / 10;
  return `${value < 0 ? "-" : ""}£${Math.abs(value).toFixed(1)}m`;
}

function draftKey() {
  return state.demo ? `fplverse-demo-draft-${state.sourceGw}-${state.original.map(p=>p.element).join("-")}` : `fplverse-planner-draft-${state.entryId}`;
}

function currentDraftBank() {
  const map = playersById();
  const confirmed = anchoredBank(state.bankAnchor, state.squad, map);
  if (confirmed !== null) return confirmed;
  const originalCost = state.original.reduce((sum, slot) => sum + Number(map.get(slot.element)?.now_cost || 0), 0);
  const draftCost = state.squad.reduce((sum, slot) => sum + Number(map.get(slot.element)?.now_cost || 0), 0);
  return Number(state.picks?.entry_history?.bank || 0) + originalCost - draftCost;
}

function changeCount() {
  return state.squad.reduce((count, slot, index) => count + (slot.element !== state.original[index]?.element ? 1 : 0), 0);
}

function saveDraft() {
  localStorage.setItem(draftKey(), JSON.stringify({ sourceGw: state.sourceGw, squad: state.squad, bankAnchor: state.bankAnchor }));
}

function restoreDraft() {
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey()) || "null");
    const validIds = playersById();
    if (
      saved?.sourceGw === state.sourceGw &&
      Array.isArray(saved.squad) &&
      saved.squad.length === 15 &&
      saved.squad.every((slot) => validIds.has(slot.element) || (slot.element === null && [1, 2, 3, 4].includes(Number(slot.replacement_type))))
    ) {
      state.squad = saved.squad.map((slot) => ({ ...slot }));
      state.bankAnchor = validBankAnchor(saved.bankAnchor, validIds) ? saved.bankAnchor : null;
    }
  } catch {
    localStorage.removeItem(draftKey());
  }
}

async function latestPublishedPicks(profile) {
  const start = Math.min(38, Math.max(1, Number(profile.current_event || profile.entered_events?.at(-1) || 1)));
  for (let gw = start; gw >= 1; gw -= 1) {
    try {
      return { gw, data: await apiGet(`/api/entry/${profile.id}/event/${gw}/picks`) };
    } catch (error) {
      if (gw === 1) throw error;
    }
  }
  throw new Error("No published squad is available for this Entry ID yet.");
}

function futureEvents() {
  const events = state.bootstrap?.events || [];
  let future = events.filter((event) => event.id > state.sourceGw).slice(0, 6);
  if (!future.length) future = events.filter((event) => event.id >= state.sourceGw).slice(-6);
  return future;
}

function fixtureFor(teamId, gameweek = state.activeGw) {
  const teamMap = teamsById();
  const matches = state.fixtures.filter((fixture) => fixture.event === gameweek && (fixture.team_h === teamId || fixture.team_a === teamId));
  if (!matches.length) return { label: "Blank", difficulty: 3, sortDifficulty: 6 };
  const labels = matches.map((fixture) => {
    const home = fixture.team_h === teamId;
    const opponent = teamMap.get(home ? fixture.team_a : fixture.team_h)?.short_name || "TBC";
    const difficulty = home ? fixture.team_h_difficulty : fixture.team_a_difficulty;
    return { label: `${opponent} (${home ? "H" : "A"})`, difficulty };
  });
  return {
    label: labels.map((item) => item.label).join(" + "),
    difficulty: Math.max(1, Math.min(5, Math.round(labels.reduce((sum, item) => sum + item.difficulty, 0) / labels.length))),
    sortDifficulty: labels.reduce((sum, item) => sum + item.difficulty, 0) / labels.length,
  };
}

function fixtureHorizon(teamId) {
  return (state.bootstrap?.events || [])
    .filter((event) => event.id >= state.activeGw)
    .slice(0, 5)
    .map((event) => ({ gameweek: event.id, ...fixtureFor(teamId, event.id) }));
}

function predictionFor(player, gameweek = state.activeGw) {
  const events = state.bootstrap?.events || [];
  const completedGameweeks = events.filter((event) => event.finished).length;
  const nextGameweek = events.find((event) => !event.finished)?.id;
  return predictPlayerPoints({
    player,
    players: state.bootstrap.elements,
    fixtures: state.fixtures,
    gameweek,
    completedGameweeks,
    isNextGameweek: gameweek === nextGameweek,
  });
}

function canSubstitute(benchIndex, starterIndex) {
  const benchSlot = state.squad[benchIndex];
  const starterSlot = state.squad[starterIndex];
  if (!benchSlot || !starterSlot || benchSlot.position <= 11 || starterSlot.position > 11) return false;
  if (!playerFor(benchSlot) || !playerFor(starterSlot)) return false;

  const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
  state.squad.forEach((slot, index) => {
    if (slot.position > 11) return;
    const type = index === starterIndex ? slotType(benchSlot) : slotType(slot);
    counts[type] += 1;
  });
  return counts[1] === 1 && counts[2] >= 3 && counts[2] <= 5 && counts[3] >= 2 && counts[3] <= 5 && counts[4] >= 1 && counts[4] <= 3;
}

function chooseSubstitute(slotIndex) {
  if (state.substituteFrom === slotIndex) {
    state.substituteFrom = null;
    elements.transferTitle.textContent = "Choose a player";
    elements.transferHint.textContent = "Remove a squad player, then add a replacement.";
  } else {
    const player = playerFor(state.squad[slotIndex]);
    if (!player || state.squad[slotIndex].position <= 11) return;
    state.substituteFrom = slotIndex;
    state.selectedSlot = null;
    elements.transferTitle.textContent = `Substitute ${player.web_name}`;
    elements.transferHint.textContent = "Choose an eligible starter to move to the bench.";
  }
  renderSquad();
}

function substitutePlayer(starterIndex) {
  const benchIndex = state.substituteFrom;
  if (benchIndex === null || !canSubstitute(benchIndex, starterIndex)) return;
  const benchSlot = state.squad[benchIndex];
  const starterSlot = state.squad[starterIndex];
  const starterName = playerFor(starterSlot)?.web_name || "Starter";
  const benchName = playerFor(benchSlot)?.web_name || "Bench player";
  const playerKeys = ["element", "is_captain", "is_vice_captain"];
  const nextBench = { ...benchSlot };
  const nextStarter = { ...starterSlot };
  playerKeys.forEach((key) => {
    nextBench[key] = starterSlot[key];
    nextStarter[key] = benchSlot[key];
  });
  state.squad[benchIndex] = nextBench;
  state.squad[starterIndex] = nextStarter;
  state.substituteFrom = null;
  saveDraft();
  renderSquad();
  renderSummary();
  elements.transferTitle.textContent = `${benchName} moved into the XI`;
  elements.transferHint.textContent = `${starterName} is now on the bench. This lineup change is saved on this device.`;
}

function cardFor(slot, slotIndex) {
  const player = playerFor(slot);
  const type = slotType(slot);
  const card = document.createElement("article");
  card.className = `player-card${state.selectedSlot === slotIndex ? " is-selected" : ""}`;

  const position = document.createElement("span");
  position.className = "player-position";
  position.textContent = positionLabels[type];
  card.append(position);

  if (!player) {
    card.classList.add("player-vacancy");
    const originalPlayer = playersById().get(state.original[slotIndex]?.element);
    const plus = document.createElement("span");
    plus.className = "vacancy-plus";
    plus.textContent = "+";
    const name = document.createElement("strong");
    name.className = "player-name";
    name.textContent = `Open ${positionLabels[type]} slot`;
    const add = document.createElement("button");
    add.className = "player-add";
    add.type = "button";
    add.textContent = "Add player";
    add.addEventListener("click", () => selectVacancy(slotIndex));
    card.append(plus, name, add);
    if (originalPlayer) {
      const restore = document.createElement("button");
      restore.className = "player-restore";
      restore.type = "button";
      restore.textContent = "Restore player";
      restore.title = `Restore ${originalPlayer.web_name}`;
      restore.addEventListener("click", () => restorePlayer(slotIndex));
      card.append(restore);
    }
    return card;
  }

  const team = teamsById().get(player.team);
  const fixture = fixtureFor(player.team);
  applyClubPalette(card, team);

  const remove = document.createElement("button");
  remove.className = "squad-remove";
  remove.type = "button";
  remove.textContent = "×";
  remove.title = `Remove ${player.web_name}`;
  remove.setAttribute("aria-label", `Remove ${player.web_name} from squad`);
  remove.addEventListener("click", () => removePlayer(slotIndex));
  card.append(remove);

  if (slot.is_captain || slot.is_vice_captain) {
    const badge = document.createElement("span");
    badge.className = "captain-badge";
    badge.textContent = slot.is_captain ? "C" : "V";
    badge.title = slot.is_captain ? "Captain" : "Vice-captain";
    card.append(badge);
  }


  card.append(shirtFor(player, team));

  const name = document.createElement("strong");
  name.className = "player-name";
  name.textContent = player.web_name;
  name.title = `${player.first_name} ${player.second_name}`;
  card.append(name);

  const meta = document.createElement("span");
  meta.className = "player-meta";
  const club = document.createElement("b");
  club.className = "club-chip";
  club.textContent = team?.short_name || "—";
  const price = document.createElement("span");
  price.className = "player-price";
  price.textContent = formatMoney(player.now_cost);
  meta.append(club, price);
  card.append(meta);

  const outlook = document.createElement("div");
  outlook.className = "player-outlook";
  fixtureHorizon(player.team).slice(0, 3).forEach((item) => {
    const tile = document.createElement("div");
    tile.className = `player-outlook-tile fdr-${item.difficulty}`;
    tile.title = `GW ${item.gameweek}: ${item.label}. Predicted points (estimate).`;
    const week = document.createElement("small");
    week.textContent = `GW ${item.gameweek}`;
    const points = document.createElement("strong");
    points.textContent = predictionFor(player, item.gameweek).toFixed(1);
    const opponent = document.createElement("span");
    opponent.textContent = item.label;
    tile.append(week, points, opponent);
    outlook.append(tile);
  });
  card.append(outlook);

  if (slot.position > 11) {
    const substitute = document.createElement("button");
    substitute.className = "substitute-button";
    substitute.type = "button";
    substitute.textContent = state.substituteFrom === slotIndex ? "Cancel" : "Substitute";
    substitute.setAttribute("aria-pressed", String(state.substituteFrom === slotIndex));
    substitute.addEventListener("click", () => chooseSubstitute(slotIndex));
    card.classList.toggle("is-substitute-source", state.substituteFrom === slotIndex);
    card.append(substitute);
  } else if (state.substituteFrom !== null && canSubstitute(state.substituteFrom, slotIndex)) {
    const swap = document.createElement("button");
    swap.className = "swap-button";
    swap.type = "button";
    swap.textContent = "Swap";
    swap.title = `Move ${player.web_name} to the bench`;
    swap.addEventListener("click", () => substitutePlayer(slotIndex));
    card.classList.add("is-swap-target");
    card.append(swap);
  }

  return card;
}

function renderSquad() {
  const selectedWeek = (state.bootstrap?.events || []).find((event) => event.id === state.activeGw);
  const xi = state.squad.filter((slot) => slot.position <= 11 && playerFor(slot));
  const total = xi.reduce((sum, slot) => sum + predictionFor(playerFor(slot), state.activeGw), 0);
  document.querySelector("#squadForecast").textContent = selectedWeek
    ? `${total.toFixed(1)} predicted pts · GW ${selectedWeek.id} · Starting XI (${xi.length}/11), excludes bench and captain doubling`
    : "No remaining gameweeks to predict.";
  elements.pitch.replaceChildren();
  elements.bench.replaceChildren();
  const starters = state.squad.map((slot, index) => ({ slot, index })).filter(({ slot }) => slot.position <= 11);
  const bench = state.squad.map((slot, index) => ({ slot, index })).filter(({ slot }) => slot.position > 11);

  [1, 2, 3, 4].forEach((type) => {
    const row = document.createElement("div");
    row.className = "position-row";
    starters.filter(({ slot }) => slotType(slot) === type).forEach(({ slot, index }) => row.append(cardFor(slot, index)));
    if (row.children.length) elements.pitch.append(row);
  });
  bench.forEach(({ slot, index }) => elements.bench.append(cardFor(slot, index)));
}

function renderTabs() {
  elements.tabs.replaceChildren();
  const events = futureEvents();
  if (!state.activeGw || !events.some((event) => event.id === state.activeGw)) state.activeGw = events[0]?.id || state.sourceGw;
  events.forEach((event) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `gameweek-tab${event.id === state.activeGw ? " active" : ""}`;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(event.id === state.activeGw));
    const date = event.deadline_time ? new Date(event.deadline_time).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "TBC";
    button.innerHTML = `GW ${event.id}<span>${date}</span>`;
    button.addEventListener("click", () => {
      state.activeGw = event.id;
      renderTabs();
      renderSquad();
      renderReplacements();
    });
    elements.tabs.append(button);
  });
  renderFreshness();
}

function renderSummary() {
  const changes = changeCount();
  elements.bank.textContent = formatMoney(currentDraftBank());
  elements.transferCount.textContent = String(changes);
  elements.draftState.textContent = changes ? `${changes} draft change${changes === 1 ? "" : "s"} saved` : state.demo ? "Demo squad loaded" : "Published squad loaded";
  elements.reset.disabled = changes === 0 && !state.squad.some((slot, index) =>
    Boolean(slot.is_captain) !== Boolean(state.original[index]?.is_captain) ||
    Boolean(slot.is_vice_captain) !== Boolean(state.original[index]?.is_vice_captain));
}

function selectVacancy(slotIndex) {
  const slot = state.squad[slotIndex];
  if (slot.element !== null) return;
  state.selectedSlot = slotIndex;
  state.substituteFrom = null;
  state.positionFilter = slotType(slot);
  elements.transferTitle.textContent = `Add a ${positionNames[state.positionFilter]}`;
  elements.transferHint.textContent = `${formatMoney(currentDraftBank())} available at current prices.`;
  elements.search.value = "";
  renderPositionFilters();
  renderSquad();
  renderReplacements();
  if (window.innerWidth < 1120) elements.transferTitle.scrollIntoView({ behavior: "smooth", block: "start" });
}

function removePlayer(slotIndex) {
  const slot = state.squad[slotIndex];
  const player = playerFor(slot);
  if (!player) return selectVacancy(slotIndex);
  state.substituteFrom = null;
  state.squad[slotIndex] = { ...slot, element: null, replacement_type: player.element_type };
  saveDraft();
  selectVacancy(slotIndex);
  renderSummary();
}

function restorePlayer(slotIndex) {
  const originalPlayer = playersById().get(state.original[slotIndex]?.element);
  if (!originalPlayer) return;
  state.selectedSlot = slotIndex;
  const reason = candidateStatus(originalPlayer);
  if (reason) {
    elements.transferTitle.textContent = `${originalPlayer.web_name} cannot be restored`;
    elements.transferHint.textContent = reason === "Club limit"
      ? "Restoring this player would exceed the three-player-per-club limit."
      : "This original player cannot be restored into the selected slot.";
    renderSquad();
    renderReplacements();
    return;
  }
  if (addPlayer(originalPlayer.id)) {
    elements.transferTitle.textContent = `${originalPlayer.web_name} restored`;
    elements.transferHint.textContent = "The original player is back in this squad slot.";
  }
}

function clubCount(teamId) {
  return state.squad.reduce((count, slot) => count + (playerFor(slot)?.team === teamId ? 1 : 0), 0);
}

function candidateStatus(candidate) {
  if (state.selectedSlot === null || state.squad[state.selectedSlot]?.element !== null) return "Remove first";
  if (candidate.element_type !== slotType(state.squad[state.selectedSlot])) return "Position mismatch";
  if (clubCount(candidate.team) >= 3) return "Club limit";
  return "";
}

function sortMetric(player, fixture, sort) {
  if (sort === "predicted") return { label: "Predicted points", value: predictionFor(player).toFixed(1) };
  if (sort === "points") return { label: "Total points", value: String(Number(player.total_points || 0)) };
  if (sort === "selected") return { label: "Selected by", value: `${Number(player.selected_by_percent || 0).toFixed(1)}%` };
  if (sort === "price") return { label: "Current price", value: formatMoney(player.now_cost) };
  if (sort === "fixture") return { label: "Fixture difficulty", value: fixture.label === "Blank" ? "Blank" : `${fixture.difficulty} / 5` };
  return { label: "Form", value: Number(player.form || 0).toFixed(1) };
}

function activeMetricLabel(sort) {
  return ({ predicted: "Predicted points", points: "Total points", selected: "% selected by", price: "Price", fixture: "Fixture difficulty", form: "Form" })[sort] || "Form";
}

function renderReplacements() {
  if (!state.bootstrap) return;
  const selectedIds = new Set(state.squad.map((slot) => slot.element).filter(Boolean));
  const teamMap = teamsById();
  const query = elements.search.value.trim().toLowerCase();
  const sort = elements.sort.value;
  elements.metricHeader.textContent = activeMetricLabel(sort);
  elements.predictionNote.hidden = sort !== "predicted";
  elements.predictionNote.textContent = predictionMethodology;

  let candidates = (state.bootstrap?.elements || []).filter((player) => {
    if (player.element_type !== state.positionFilter) return false;
    const team = teamMap.get(player.team);
    return !query || `${player.web_name} ${player.first_name} ${player.second_name} ${team?.name || ""}`.toLowerCase().includes(query);
  });

  candidates.sort((a, b) => {
    if (sort === "predicted") return predictionFor(b) - predictionFor(a);
    if (sort === "price") return b.now_cost - a.now_cost;
    if (sort === "points") return b.total_points - a.total_points;
    if (sort === "selected") return Number(b.selected_by_percent || 0) - Number(a.selected_by_percent || 0);
    if (sort === "fixture") return fixtureFor(a.team).sortDifficulty - fixtureFor(b.team).sortDifficulty;
    return Number(b.form || 0) - Number(a.form || 0);
  });

  elements.replacements.replaceChildren();
  candidates.slice(0, 80).forEach((candidate) => {
    const fixture = fixtureFor(candidate.team);
    const isInSquad = selectedIds.has(candidate.id);
    const reason = isInSquad ? "In squad" : candidateStatus(candidate);
    const row = document.createElement("div");
    const isExpanded = state.expandedPlayerId === candidate.id;
    row.className = `replacement${isInSquad ? " is-in-squad" : ""}${isExpanded ? " is-expanded" : ""}`;
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.setAttribute("aria-expanded", String(isExpanded));
    row.setAttribute("aria-label", `${candidate.web_name}. ${isExpanded ? "Hide" : "Show"} next five fixtures.`);
    applyClubPalette(row, teamMap.get(candidate.team));
    const copy = document.createElement("div");
    copy.className = "replacement-copy";
    const jersey = shirtFor(candidate, teamMap.get(candidate.team));
    jersey.classList.add("replacement-shirt");
    const name = document.createElement("strong");
    const swatch = document.createElement("i");
    swatch.className = "club-swatch";
    const nameText = document.createElement("span");
    nameText.textContent = candidate.web_name;
    const chevron = document.createElement("i");
    chevron.className = "replacement-chevron";
    chevron.setAttribute("aria-hidden", "true");
    chevron.textContent = "⌄";
    name.append(swatch, nameText, chevron);
    const detail = document.createElement("span");
    detail.textContent = `${teamMap.get(candidate.team)?.short_name || "—"} · ${fixture.label}`;
    const metric = sortMetric(candidate, fixture, sort);
    const metricNode = document.createElement("span");
    metricNode.className = "replacement-sort-metric";
    metricNode.textContent = metric.value;
    metricNode.title = `${metric.label}: ${metric.value}`;
    copy.append(name, detail);
    const price = document.createElement("span");
    price.className = "replacement-price";
    price.textContent = formatMoney(candidate.now_cost);
    const choose = document.createElement("button");
    choose.type = "button";
    choose.className = "replacement-add";
    choose.textContent = reason || "+ Add";
    choose.title = isInSquad
      ? `${candidate.web_name} is already in your squad`
      : reason || `Add ${candidate.web_name} for ${formatMoney(candidate.now_cost)}`;
    choose.disabled = Boolean(reason);
    choose.addEventListener("click", () => {
      addPlayer(candidate.id);
    });
    const action = document.createElement("div");
    action.className = "replacement-action";
    action.append(choose);
    if (!reason && state.selectedSlot !== null) {
      const bankAfter = currentDraftBank() - Number(candidate.now_cost || 0);
      if (bankAfter < 0) {
        const warning = document.createElement("small");
        warning.className = "negative-bank";
        warning.textContent = `Bank ${formatMoney(bankAfter)}`;
        action.append(warning);
      }
    }
    row.append(jersey, copy, price, metricNode, action);
    if (isExpanded) {
      const fixtures = document.createElement("div");
      fixtures.className = "replacement-fixtures";
      fixtureHorizon(candidate.team).forEach((item) => {
        const tile = document.createElement("span");
        tile.className = `replacement-fixture fdr-${item.difficulty}`;
        tile.title = `Gameweek ${item.gameweek}: ${item.label}`;
        const gameweek = document.createElement("small");
        gameweek.textContent = `GW ${item.gameweek}`;
        const opponent = document.createElement("b");
        opponent.textContent = item.label;
        tile.append(gameweek, opponent);
        fixtures.append(tile);
      });
      row.append(fixtures);
    }
    const toggleFixtures = () => {
      state.expandedPlayerId = state.expandedPlayerId === candidate.id ? null : candidate.id;
      renderReplacements();
    };
    row.addEventListener("click", (event) => {
      if (!event.target.closest("button")) toggleFixtures();
    });
    row.addEventListener("keydown", (event) => {
      if ((event.key === "Enter" || event.key === " ") && !event.target.closest("button")) {
        event.preventDefault();
        toggleFixtures();
      }
    });
    elements.replacements.append(row);
  });

  if (!elements.replacements.children.length) {
    const empty = document.createElement("div");
    empty.className = "transfer-empty";
    empty.textContent = "No matching replacements.";
    elements.replacements.append(empty);
  }
}

function renderPositionFilters() {
  elements.positionButtons.forEach((button) => {
    const active = Number(button.dataset.positionFilter) === state.positionFilter;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function choosePosition(type) {
  state.positionFilter = type;
  state.expandedPlayerId = null;
  if (state.selectedSlot !== null && slotType(state.squad[state.selectedSlot]) !== type) state.selectedSlot = null;
  elements.transferTitle.textContent = `Browse ${type === 1 ? "goalkeepers" : type === 2 ? "defenders" : type === 3 ? "midfielders" : "forwards"}`;
  elements.transferHint.textContent = state.selectedSlot === null
    ? `Remove a ${positionNames[type]} from your squad to enable Add.`
    : `${formatMoney(currentDraftBank())} available for this open slot.`;
  elements.search.value = "";
  renderPositionFilters();
  renderSquad();
  renderReplacements();
}

function addPlayer(elementId) {
  if (state.selectedSlot === null) return false;
  const player = playersById().get(elementId);
  const reason = candidateStatus(player);
  if (reason) return false;
  const slot = { ...state.squad[state.selectedSlot], element: elementId };
  delete slot.replacement_type;
  state.squad[state.selectedSlot] = slot;
  state.selectedSlot = null;
  saveDraft();
  renderSquad();
  renderSummary();
  elements.transferTitle.textContent = `${player.web_name} added`;
  elements.transferHint.textContent = `${formatMoney(currentDraftBank())} estimated bank after this change.`;
  elements.replacements.innerHTML = '<div class="transfer-empty"><strong>Draft updated</strong><span>Your change is saved on this device.</span></div>';
  return true;
}

function resetDraft() {
  state.bankAnchor = null;
  state.squad = state.original.map((slot) => ({ ...slot }));
  state.selectedSlot = null;
  state.substituteFrom = null;
  state.expandedPlayerId = null;
  localStorage.removeItem(draftKey());
  elements.transferTitle.textContent = "Choose a player";
  elements.transferHint.textContent = "Remove a squad player, then add a replacement.";
  renderPositionFilters();
  renderReplacements();
  renderSquad();
  renderSummary();
}

async function loadPlanner(entryId, demo = false) {
  if (state.busy) return;
  setPlannerBusy(true);
  showStatus("Loading the latest published squad and fixture calendar…");
  elements.loadButton.disabled = true;

  try {
    const [profile, bootstrap, fixtures] = await Promise.all([
      demo ? Promise.resolve({id:"demo",name:"Demo squad",player_first_name:"Sample",player_last_name:"team"}) : apiGet(`/api/entry/${entryId}`),
      apiGet("/api/bootstrap"),
      apiGet("/api/fixtures"),
    ]);
    validatePlannerData(bootstrap, fixtures);
    await loadHistory(bootstrap);
    const published = demo ? {gw:bootstrap.events.filter(e=>Date.parse(e.deadline_time)<=Date.now()).at(-1)?.id || 0,data:buildDemoSquad(bootstrap.elements)} : await latestPublishedPicks(profile);
    if (!Array.isArray(published.data.picks) || published.data.picks.length !== 15) throw new Error("The published squad is incomplete.");

    state.demo = demo;
    state.entryId = demo ? "demo" : Number(profile.id);
    state.fetchedAt = Date.now();
    state.refreshFailed = false;
    state.activeGw = Number(new URLSearchParams(location.search).get("gw")) || null;
    state.bankAnchor = null;
    state.profile = profile;
    state.bootstrap = bootstrap;
    state.fixtures = fixtures;
    state.picks = published.data;
    state.sourceGw = published.gw;
    state.original = published.data.picks.map((slot) => ({ ...slot }));
    state.squad = state.original.map((slot) => ({ ...slot }));
    state.selectedSlot = null;
    state.substituteFrom = null;
    state.expandedPlayerId = null;
    state.positionFilter = 1;
    restoreDraft();

    if (!demo) {
      localStorage.setItem("fplverse-entry-id", String(state.entryId));
      elements.entryId.value = String(state.entryId);
    }
    history.replaceState(null, "", demo ? "planner.html?demo=1" : `planner.html?entry=${state.entryId}`);
    document.querySelector("#useMyTeam").hidden = !demo;
    elements.avatar.textContent = initials(profile);
    elements.teamName.textContent = profile.name || `Entry ${state.entryId}`;
    elements.managerName.textContent = `${profile.player_first_name || ""} ${profile.player_last_name || ""}`.trim();
    elements.sourceGameweek.textContent = demo ? "Sample" : `GW ${state.sourceGw}`;
    elements.pitchSubtitle.textContent = demo ? "Sample team. Explore transfers and Optimize, or load your own team above." : `Source squad locked at the GW ${state.sourceGw} deadline.`;
    elements.workspace.hidden = false;
    renderTabs();
    renderPositionFilters();
    renderSquad();
    renderSummary();
    renderReplacements();
    showStatus(demo ? "Demo ready. Experiment freely; your personal draft is separate." : "Squad loaded. Future changes here are private planning only.", "success");
  } catch (error) {
    showStatus(error.message || "The planner could not load this squad.", "error");
  } finally {
    setPlannerBusy(false);
  }
}

function setPlannerBusy(busy) {
  state.busy=busy;
  for (const id of ["loadSquadButton","tryDemo","refreshPlanner"]) document.getElementById(id).disabled=busy;
}
function renderFreshness() {
  if(!state.fetchedAt) return;
  const element=document.querySelector("#plannerFreshness");
  element.textContent=freshnessText({...state,failed:state.refreshFailed});
  element.title=`Retrieved ${new Date(state.fetchedAt).toLocaleString()}. Upstream data may be cached. Refresh preserves your draft and squad source.`;
}
async function refreshPlanner() {
  if(state.busy || !state.bootstrap) return;
  setPlannerBusy(true);
  try {
    const [bootstrap,fixtures]=await Promise.all([apiGet("/api/bootstrap"),apiGet("/api/fixtures")]);
    validatePlannerData(bootstrap,fixtures);
    await loadHistory(bootstrap);
    const ids=new Set(bootstrap.elements.map(p=>p.id));
    if([...state.squad,...state.original].some(p=>p.element!==null && !ids.has(p.element))) throw new Error("Some squad players are missing from the latest data.");
    state.bootstrap=bootstrap;state.fixtures=fixtures;state.fetchedAt=Date.now();state.refreshFailed=false;
    renderTabs();renderSquad();renderSummary();renderReplacements();
    showStatus("Player data and fixtures refreshed. Your draft is preserved.","success");
  } catch(error) {
    state.refreshFailed=true;
    showStatus("Couldn’t refresh. Your draft and previously loaded data are preserved.","error");
  } finally {setPlannerBusy(false);renderFreshness();}
}
document.querySelector("#tryDemo").addEventListener("click",()=>loadPlanner(null,true));
document.querySelector("#refreshPlanner").addEventListener("click",refreshPlanner);
document.querySelector("#useMyTeam").addEventListener("click",()=>{elements.form.scrollIntoView({behavior:"smooth",block:"center"});elements.entryId.focus({preventScroll:true});});
setInterval(renderFreshness,60000);

elements.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const entryId = parseEntryId(elements.entryId.value);
  if (!entryId) return showStatus("Enter a valid FPL Entry ID.", "error");
  loadPlanner(entryId);
});

elements.search.addEventListener("input", renderReplacements);
elements.sort.addEventListener("change", renderReplacements);
elements.positionButtons.forEach((button) => button.addEventListener("click", () => choosePosition(Number(button.dataset.positionFilter))));
elements.reset.addEventListener("click", resetDraft);
document.querySelector("#optimizeSquad").addEventListener("click", () => {
  try {
    if (!state.activeGw) throw new Error("Select a gameweek first.");
    const optimized = optimizeSquad(state.squad, playersById(), player => predictionFor(player));
    // Preserve slot positions and their original-player restore association.
    state.squad = [...state.squad].sort((a, b) => a.position - b.position).map((slot, index) => ({
      ...slot, element: optimized[index].element,
      is_captain: optimized[index].is_captain,
      is_vice_captain: optimized[index].is_vice_captain,
    }));
    state.selectedSlot = null;
    state.substituteFrom = null;
    state.expandedPlayerId = null;
    saveDraft();
    renderSquad();
    renderSummary();
    renderReplacements();
    elements.reset.disabled = false;
    elements.transferTitle.textContent = "Choose a player";
    elements.transferHint.textContent = "Remove a squad player, then add a replacement.";
    const captain = playerFor(state.squad.find(slot => slot.is_captain));
    const vice = playerFor(state.squad.find(slot => slot.is_vice_captain));
    showStatus(`Optimized for GW ${state.activeGw}. Captain: ${captain.web_name}; vice-captain: ${vice.web_name}. Saved to your browser draft.`, "success");
  } catch (error) {
    showStatus(error.message, "error");
  }
});

const params = new URLSearchParams(location.search);
const savedEntry = params.get("entry") || localStorage.getItem("fplverse-entry-id") || "";
if (/^\d{1,8}$/.test(savedEntry)) elements.entryId.value = savedEntry;

if(params.get("demo")==="1") loadPlanner(null,true);
else if(params.get("from")==="recommendations" && parseEntryId(savedEntry)) loadPlanner(Number(savedEntry));
