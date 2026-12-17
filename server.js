const path = require("path");
const http = require("http");
const express = require("express");
const { Server } = require("socket.io");
const rosterFiles = {
  prime: require("./public/players-prime.json"),
  btstEpic: require("./public/players-bt-st-epic.json"),
  standard: require("./public/players-standard.json")
};

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const rooms = new Map();
const TIMER_SECONDS = 10;
const ALL_IN_WALLET_FRACTION = 0.5;
const FORMATIONS = {
  "3-5-2": { def: 3, mid: 5, att: 2 },
  "3-4-2-1": { def: 3, mid: 6, att: 1 },
  "3-4-3": { def: 3, mid: 4, att: 3 },
  "4-3-3": { def: 4, mid: 3, att: 3 },
  "4-3-2-1": { def: 4, mid: 5, att: 1 },
  "4-2-3-1": { def: 4, mid: 5, att: 1 },
  "4-1-2-1-2": { def: 4, mid: 4, att: 2 },
  "4-4-2": { def: 4, mid: 4, att: 2 },
  "4-5-1": { def: 4, mid: 5, att: 1 },
  "5-4-1": { def: 5, mid: 4, att: 1 },
  "5-3-2": { def: 5, mid: 3, att: 2 }
};
const TACTICS = ["Tiki Taka", "Counter Attack", "Long Ball", "Out Wide"];
const JERSEYS = [
  { id: "blue", name: "Blue", color: "#2878ff" }, { id: "red", name: "Red", color: "#ed4545" },
  { id: "green", name: "Green", color: "#21a66b" }, { id: "yellow", name: "Yellow", color: "#e5b82e" },
  { id: "purple", name: "Purple", color: "#9255d7" }, { id: "orange", name: "Orange", color: "#e77a2d" },
  { id: "pink", name: "Pink", color: "#df5798" }, { id: "cyan", name: "Cyan", color: "#27a9c2" }
];
const FORMATION_LAYOUTS = {
  "3-5-2": [["CF", "CF"], ["AMF", "CMF", "CMF", "CMF", "AMF"], ["CB", "CB", "CB"], ["GK"]],
  "3-4-2-1": [["CF"], ["AMF", "AMF"], ["CMF", "CMF", "CMF", "DMF"], ["CB", "CB", "CB"], ["GK"]],
  "3-4-3": [["LW", "CF", "RW"], ["CMF", "CMF", "CMF", "DMF"], ["CB", "CB", "CB"], ["GK"]],
  "4-3-3": [["LW", "CF", "RW"], ["CMF", "CMF", "DMF"], ["LB", "CB", "CB", "RB"], ["GK"]],
  "4-3-2-1": [["CF"], ["AMF", "AMF"], ["CMF", "CMF", "DMF"], ["LB", "CB", "CB", "RB"], ["GK"]],
  "4-2-3-1": [["CF"], ["AMF", "AMF", "AMF"], ["DMF", "DMF"], ["LB", "CB", "CB", "RB"], ["GK"]],
  "4-1-2-1-2": [["CF", "CF"], ["AMF"], ["CMF", "CMF"], ["DMF"], ["LB", "CB", "CB", "RB"], ["GK"]],
  "4-4-2": [["CF", "CF"], ["CMF", "AMF", "AMF", "CMF"], ["LB", "CB", "CB", "RB"], ["GK"]],
  "4-5-1": [["CF"], ["AMF", "AMF"], ["CMF", "CMF", "DMF"], ["LB", "CB", "CB", "RB"], ["GK"]],
  "5-4-1": [["CF"], ["AMF", "CMF", "CMF", "DMF"], ["LB", "CB", "CB", "CB", "RB"], ["GK"]],
  "5-3-2": [["CF", "CF"], ["CMF", "CMF", "DMF"], ["LB", "CB", "CB", "CB", "RB"], ["GK"]]
};

function flattenRoster(data) {
  const groups = [
    [data.goalkeepers, "GK"],
    [data.defenders?.centreBacks, "DEF"], [data.defenders?.wingbacks, "DEF"],
    [data.midfielders?.cmf, "MID"], [data.midfielders?.amf, "MID"], [data.midfielders?.dmf, "MID"],
    [data.attackers?.strikers, "ATT"], [data.attackers?.wingers, "ATT"], [data.attackers?.wideMidfielders, "ATT"]
  ];
  let n = 0;
  return groups.flatMap(([items, phase]) => (items || []).map(p => ({
    ...p, id: `p${n++}`, phase, startingBid: Number(p.rating) > 100 ? 2 : 1
  })));
}
const rosters = Object.fromEntries(Object.entries(rosterFiles).map(([mode, data]) => [mode, flattenRoster(data)]));
function shufflePlayers(players) {
  const shuffled = [...players];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}
function buildAuctionQueue(players) {
  const phases = ["GK", "DEF", "MID", "ATT"];
  return phases.flatMap(phase => shufflePlayers(players.filter(player => player.phase === phase)));
}
function code() {
  let value;
  do { value = Math.random().toString(36).slice(2, 8).toUpperCase(); } while (rooms.has(value));
  return value;
}
function blankSlots(formation) {
  const f = FORMATIONS[formation];
  return { gk: 1, def: f.def, mid: f.mid, att: f.att };
}
function groupKey(phase) { return ({ GK: "gk", DEF: "def", MID: "mid", ATT: "att" })[phase]; }
function openSlots(m) { return m.slots; }
function phaseForPosition(position) {
  if (!position) return null;
  if (position === "GK") return "GK";
  if (["CB", "LB", "RB"].includes(position)) return "DEF";
  if (["CMF", "AMF", "DMF"].includes(position)) return "MID";
  return "ATT";
}
function canTake(m, player) {
  const groups = [player.phase, phaseForPosition(player.alternatePosition)].filter(Boolean).map(groupKey);
  return m.squad.length < 11 && [...new Set(groups)].some(key => m.slots[key] > 0);
}
function publicRoom(room) {
  return {
    tacticsSecondsLeft: room.status === "tactics" ? Math.max(0, Math.ceil((room.tacticsDeadline - Date.now()) / 1000)) : null,
    code: room.code, status: room.status, hostId: room.hostId, mode: room.mode, wallet: room.wallet,
    managers: room.managers.map(m => ({
      id: m.id, name: m.name, jersey: m.jersey, isHost: m.id === room.hostId, connected: m.connected, passedThisPlayer: room.status === "auction" && room.passed.has(m.id),
      budget: m.budget, wallet: m.wallet, formation: m.formation, formationReady: !!m.formation,
      slots: m.slots, squad: m.squad, formationLayout: m.formation ? FORMATION_LAYOUTS[m.formation] : null, tactic: m.tactic, lineup: m.lineup || null, ready: m.ready
    })),
    topSales: room.topSales || [],
    auction: room.status === "auction" ? {
      current: room.current, bid: room.bid, bidderId: room.bidderId,
      secondsLeft: Math.max(0, Math.ceil((room.deadline - Date.now()) / 1000)),
      number: room.queueIndex, total: room.queue.length, phaseRemaining: room.current ? room.queue.slice(room.queueIndex).filter(p => p.phase === room.current.phase).length : 0
    } : null,
    simulation: room.status === "simulation" && room.simulation ? { stage: room.simulation.current?.stage || "League", completed: room.simulation.completed, total: room.simulation.matches.length, current: room.simulation.current, standings: room.simulation.standings, recent: room.simulation.recent, speed: room.simulation.speed } : null,
    results: room.status === "finished" ? room.results : null
  };
}
function emitRoom(room) { io.to(room.code).emit("state", publicRoom(room)); }
function fail(socket, message) { socket.emit("notice", message); }
function eligible(room, player) { return room.managers.filter(m => canTake(m, player) && m.budget >= player.startingBid); }
function clearTimer(room) { if (room.timer) clearTimeout(room.timer); room.timer = null; }
function clearReviewTimer(room) { if (room.reviewTimer) clearTimeout(room.reviewTimer); room.reviewTimer = null; }
function schedulePlayer(room) {
  clearTimer(room);
  if (room.status !== "auction") return;
  while (room.queueIndex < room.queue.length) {
    const nextPlayer = room.queue[room.queueIndex];
    if (!room.managers.some(manager => canTake(manager, nextPlayer))) {
      room.queueIndex++;
      continue;
    }
    if (eligible(room, nextPlayer).length === 0) {
      room.skippedPlayers.push(nextPlayer);
      room.queueIndex++;
      continue;
    }
    break;
  }
  if (room.managers.every(m => m.squad.length >= 11) || room.queueIndex >= room.queue.length) {
    finishAuction(room);
    return;
  }
  room.passed = new Set();
  room.current = room.queue[room.queueIndex];
  room.bid = room.current.startingBid - 1;
  room.bidderId = null;
  room.deadline = Date.now() + TIMER_SECONDS * 1000;
  emitRoom(room);
  const remaining = room.queue.slice(room.queueIndex).filter(p => p.phase === room.current.phase).length;
  if (remaining <= 15 && remaining > 0 && !room.warnedPhases.has(room.current.phase)) {
    room.warnedPhases.add(room.current.phase);
    const label = ({ GK: "goalkeeper", DEF: "defender", MID: "midfielder", ATT: "attacker" })[room.current.phase];
    io.to(room.code).emit("notice", `Only ${remaining} ${label} players remain in this round.`);
  }
  room.timer = setTimeout(() => resolvePlayer(room), TIMER_SECONDS * 1000);
}
function debit(m, amount) { m.budget = Math.max(0, m.budget - amount); }
function givePlayer(m, player, price, auto = false) {
  if (!canTake(m, player)) return false;
  if (!auto && m.budget < price) return false;
  const phaseOptions = [player.phase, phaseForPosition(player.alternatePosition)].filter(Boolean);
  const availableGroup = phaseOptions.map(groupKey).find(key => m.slots[key] > 0);
  if (!availableGroup) return false;
  debit(m, price);
  m.squad.push({ ...player, price, autoFilled: auto });
  m.slots[availableGroup]--;
  return true;
}
function resolvePlayer(room) {
  if (room.status !== "auction" || !room.current) return;
  const player = room.current;
  if (room.bidderId) {
    const winner = room.managers.find(m => m.id === room.bidderId);
    if (winner && givePlayer(winner, player, room.bid)) recordSale(room, winner, player, room.bid);
  } else {
    room.skippedPlayers.push(player);
  }
  room.queueIndex++;
  schedulePlayer(room);
}
function recordSale(room, manager, player, price) {
  room.topSales ||= [];
  room.topSales.push({ player: player.name, manager: manager.name, managerId: manager.id, jersey: manager.jersey, price });
  room.topSales.sort((a, b) => b.price - a.price || a.player.localeCompare(b.player));
  room.topSales = room.topSales.slice(0, 5);
}
function finishAuction(room) {
  clearTimer(room);
  const alreadyOwned = new Set(room.managers.flatMap(m => m.squad.map(p => p.id)));
  const available = [...room.skippedPlayers, ...room.queue.slice(room.queueIndex)].filter(p => !alreadyOwned.has(p.id)).sort((a, b) => a.rating - b.rating);
  for (const m of room.managers) {
    while (m.squad.length < 11) {
      const player = available.find(p => canTake(m, p));
      if (!player) break;
      available.splice(available.indexOf(player), 1);
      givePlayer(m, player, 0, true);
    }
  }
  room.status = "tactics";
  room.tacticsDeadline = Date.now() + 60000;
  room.current = null;
  emitRoom(room);
  clearReviewTimer(room);
  room.reviewTimer = setTimeout(() => {
    room.reviewTimer = null;
    if (room.status === "tactics") runTournament(room);
  }, 60000);
  io.to(room.code).emit("notice", "Auction complete. You have 60 seconds to review your team.");
}
function simulateMatch(a, b) {
  const strength = m => (m.squad.reduce((s, p) => s + p.rating, 0) / Math.max(1, m.squad.length)) + (m.tactic === "Tiki Taka" ? 1 : 0);
  const ga = Math.max(0, Math.round(Math.random() * 3 + (strength(a) - strength(b)) / 18));
  const gb = Math.max(0, Math.round(Math.random() * 3 + (strength(b) - strength(a)) / 18));
  const events = [];
  const addEvents = (m, count, type) => {
    for (let i = 0; i < count; i++) {
      const p = m.squad[Math.floor(Math.random() * m.squad.length)];
      if (p) events.push({ type, manager: m.name, side: m === a ? "home" : "away", player: p.name, minute: 1 + Math.floor(Math.random() * 90) });
    }
  };
  addEvents(a, ga, "goal"); addEvents(b, gb, "goal");
  addEvents(a, Math.floor(Math.random() * 3), "assist"); addEvents(b, Math.floor(Math.random() * 3), "assist");
  if (Math.random() < .65) addEvents(Math.random() < .5 ? a : b, 1 + Math.floor(Math.random() * 2), "yellow");
  if (Math.random() < .08) addEvents(Math.random() < .5 ? a : b, 1, "red");
  return { home: a.name, away: b.name, homeId: a.id, awayId: b.id, homeGoals: ga, awayGoals: gb, events: events.sort((x, y) => x.minute - y.minute) };
}
function updateStandingsRow(home, away, match) {
  home.played++; away.played++;
  home.gf += match.homeGoals; home.ga += match.awayGoals;
  away.gf += match.awayGoals; away.ga += match.homeGoals;
  if (match.homeGoals > match.awayGoals) { home.won++; home.points += 3; away.lost++; }
  else if (match.homeGoals < match.awayGoals) { away.won++; away.points += 3; home.lost++; }
  else { home.drawn++; away.drawn++; home.points++; away.points++; }
}
function sortStandings(rows) {
  return [...rows].sort((a, b) => b.points - a.points || (b.gf-b.ga) - (a.gf-a.ga) || b.gf-a.gf);
}
function matchEventDelay(room) {
  const eventCount = room.simulation.currentMatch.events.length;
  return Math.max(80, Math.round(20000 / (room.simulation.speed * (eventCount + 2))));
}
function publishSimulationMatch(room) {
  if (room.status !== "simulation") return;
  const sim = room.simulation;
  if (sim.completed >= sim.matches.length) {
    clearTimeout(room.simTimer); room.simTimer = null;
    room.status = "finished"; room.simulation = null; emitRoom(room); return;
  }
  const match = sim.matches[sim.completed];
  sim.currentMatch = match;
  sim.current = { home: match.home, away: match.away, homeId: match.homeId, awayId: match.awayId, homeGoals: 0, awayGoals: 0, stage: match.stage, events: [] };
  emitRoom(room);
  let eventIndex = 0;
  const revealNext = () => {
    if (room.status !== "simulation") return;
    if (eventIndex >= match.events.length) {
      room.simTimer = setTimeout(() => {
        if (room.status !== "simulation") return;
        sim.current.homeGoals = match.homeGoals;
        sim.current.awayGoals = match.awayGoals;
        sim.recent.unshift({ ...sim.current, events: [...sim.current.events] });
        sim.recent = sim.recent.slice(0, 5);
        if (match.stage === "League") {
          const home = sim.standings.find(row => row.name === match.home);
          const away = sim.standings.find(row => row.name === match.away);
          if (home && away) updateStandingsRow(home, away, match);
          sim.standings = sortStandings(sim.standings);
        }
        sim.completed++;
        sim.current = null;
        sim.currentMatch = null;
        emitRoom(room);
        room.simTimer = setTimeout(() => publishSimulationMatch(room), Math.max(80, Math.round(700 / sim.speed)));
      }, matchEventDelay(room));
      return;
    }
    const event = match.events[eventIndex++];
    sim.current.events.push(event);
    if (event.type === "goal") {
      if (event.manager === match.home) sim.current.homeGoals++;
      else if (event.manager === match.away) sim.current.awayGoals++;
    }
    emitRoom(room);
    room.simTimer = setTimeout(revealNext, matchEventDelay(room));
  };
  room.simTimer = setTimeout(revealNext, matchEventDelay(room));
}
function runTournament(room) {
  const teams = room.managers;
  const table = new Map(teams.map(m => [m.id, { id: m.id, name: m.name, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 }]));
  const league = [];
  for (let i = 0; i < teams.length; i++) for (let j = i + 1; j < teams.length; j++) {
    for (const [home, away] of [[teams[i], teams[j]], [teams[j], teams[i]]]) {
      const match = simulateMatch(home, away); league.push(match);
      updateStandingsRow(table.get(home.id), table.get(away.id), match);
    }
  }
  const standings = sortStandings([...table.values()]);
  const qualifiers = standings.slice(0, Math.min(4, standings.length)).map(row => teams.find(m => m.id === row.id));
  const knockouts = [];
  let champion = null, runnerUp = null;
  if (qualifiers.length >= 4) {
    const semi1 = simulateMatch(qualifiers[0], qualifiers[3]), semi2 = simulateMatch(qualifiers[1], qualifiers[2]);
    knockouts.push({ ...semi1, stage: "Semifinal" }, { ...semi2, stage: "Semifinal" });
    const winner = (match, x, y) => match.homeGoals === match.awayGoals ? (Math.random() < .5 ? x : y) : match.homeGoals > match.awayGoals ? x : y;
    const w1 = winner(semi1, qualifiers[0], qualifiers[3]), w2 = winner(semi2, qualifiers[1], qualifiers[2]);
    const l1 = w1 === qualifiers[0] ? qualifiers[3] : qualifiers[0], l2 = w2 === qualifiers[1] ? qualifiers[2] : qualifiers[1];
    const final = simulateMatch(w1, w2), third = simulateMatch(l1, l2);
    knockouts.push({ ...final, stage: "Final" }, { ...third, stage: "Third place" });
    champion = winner(final, w1, w2).name; runnerUp = champion === w1.name ? w2.name : w1.name;
  } else if (qualifiers.length === 3) {
    const final = simulateMatch(qualifiers[0], qualifiers[1]);
    knockouts.push({ ...final, stage: "Final" }, { ...simulateMatch(qualifiers[1], qualifiers[2]), stage: "Third place" });
    champion = final.homeGoals >= final.awayGoals ? qualifiers[0].name : qualifiers[1].name;
    runnerUp = champion === qualifiers[0].name ? qualifiers[1].name : qualifiers[0].name;
  } else if (qualifiers.length === 2) {
    const final = simulateMatch(qualifiers[0], qualifiers[1]); knockouts.push({ ...final, stage: "Final" });
    champion = final.homeGoals >= final.awayGoals ? qualifiers[0].name : qualifiers[1].name;
    runnerUp = champion === qualifiers[0].name ? qualifiers[1].name : qualifiers[0].name;
  } else champion = qualifiers[0]?.name || null;
  const events = [...league, ...knockouts].flatMap(m => m.events);
  const playerStats = new Map();
  events.forEach(event => {
    if (event.type !== "goal" && event.type !== "assist") return;
    const key = JSON.stringify([event.manager, event.player]);
    const stats = playerStats.get(key) || { player: event.player, manager: event.manager, goals: 0, assists: 0 };
    if (event.type === "goal") stats.goals++;
    else stats.assists++;
    playerStats.set(key, stats);
  });
  const playerLeaders = [...playerStats.values()];
  const topScorers = playerLeaders.filter(player => player.goals > 0)
    .sort((a, b) => b.goals - a.goals || b.assists - a.assists || a.player.localeCompare(b.player)).slice(0, 5);
  const topAssists = playerLeaders.filter(player => player.assists > 0)
    .sort((a, b) => b.assists - a.assists || b.goals - a.goals || a.player.localeCompare(b.player)).slice(0, 5);
  room.results = { standings, league, knockouts, champion, runnerUp, topScorers, topAssists,
    totals: { goals: events.filter(e => e.type === "goal").length, assists: events.filter(e => e.type === "assist").length, yellowCards: events.filter(e => e.type === "yellow").length, redCards: events.filter(e => e.type === "red").length },
    events: events.slice(0, 60), simulated: true };
  room.status = "simulation";
  room.simulation = {
    matches: [...league.map(match => ({ ...match, stage: "League" })), ...knockouts],
    completed: 0,
    current: null,
    currentMatch: null,
    recent: [],
    speed: 4,
    standings: teams.map(m => ({ id: m.id, name: m.name, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 }))
  };
  publishSimulationMatch(room);
}function cleanName(value) { return String(value || "").trim().replace(/[<>]/g, "").slice(0, 20); }

app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.use("/css", express.static(path.join(__dirname, "css"), { index: false }));
app.get("/js/client.js", (_req, res) => res.sendFile(path.join(__dirname, "js", "client.js")));
app.get("/players-prime.json", (_req, res) => res.sendFile(path.join(__dirname, "players-prime.json")));
app.get("/health", (_req, res) => res.json({ ok: true, rooms: rooms.size, players: Object.values(rosters).reduce((sum, players) => sum + players.length, 0) }));
io.on("connection", socket => {
  socket.on("create", ({ name, mode, wallet }, ack = () => {}) => {
    name = cleanName(name);
    if (!name) return ack({ error: "Enter your manager name." });
    if (!Object.hasOwn(rosters, mode)) return ack({ error: "Choose a player mode." });
    const initialWallet = Number(wallet ?? 100);
    if (!Number.isSafeInteger(initialWallet) || initialWallet < 1) return ack({ error: "Enter a whole number of credits greater than zero." });
    const room = { code: code(), hostId: socket.id, status: "lobby", mode, wallet: initialWallet, managers: [], topSales: [], queue: [], skippedPlayers: [], passed: new Set(), warnedPhases: new Set(), queueIndex: 0, current: null, bid: 0, bidderId: null, deadline: 0, timer: null };
    room.managers.push({ id: socket.id, socketId: socket.id, name, jersey: null, budget: initialWallet, wallet: initialWallet, formation: null, slots: null, squad: [], tactic: null, lineup: null, ready: false, connected: true });
    rooms.set(room.code, room); socket.join(room.code); socket.data.room = room.code; socket.data.manager = socket.id;
    ack({ ok: true, code: room.code, managerId: socket.id }); emitRoom(room);
  });
  socket.on("join", ({ code: roomCode, name }, ack = () => {}) => {
    const room = rooms.get(String(roomCode || "").toUpperCase()); name = cleanName(name);
    if (!room) return ack({ error: "That room code was not found." });
    if (room.status !== "lobby") return ack({ error: "This auction has already started." });
    if (room.managers.length >= 8) return ack({ error: "This room is full." });
    if (!name) return ack({ error: "Enter your manager name." });
    const manager = { id: socket.id, socketId: socket.id, name, jersey: null, budget: room.wallet, wallet: room.wallet, formation: null, slots: null, squad: [], tactic: null, lineup: null, ready: false, connected: true };
    room.managers.push(manager); socket.join(room.code); socket.data.room = room.code; socket.data.manager = manager.id;
    ack({ ok: true, code: room.code, managerId: manager.id }); emitRoom(room);
  });
  socket.on("reconnect-room", ({ code: roomCode, managerId }, ack = () => {}) => {
    const room = rooms.get(String(roomCode || "").toUpperCase());
    const m = room?.managers.find(x => x.id === managerId);
    if (!m) return ack({ error: "Your room session could not be restored." });
    if (m.connected) m.socketId && io.sockets.sockets.get(m.socketId)?.disconnect(true);
    m.socketId = socket.id; m.connected = true;
    if (room.hostId === managerId) room.hostId = managerId;
    socket.join(room.code); socket.data.room = room.code; socket.data.manager = managerId;
    ack({ ok: true, code: room.code, managerId }); emitRoom(room);
  });
  socket.on("kick-manager", ({ managerId }) => {
    const room = rooms.get(socket.data.room);
    if (!room || room.hostId !== socket.data.manager || !["lobby", "formation", "tactics"].includes(room.status)) return;
    const target = room.managers.find(m => m.id === managerId);
    if (!target || target.id === room.hostId) return;
    const targetSocket = io.sockets.sockets.get(target.socketId);
    targetSocket?.emit("kicked");
    targetSocket?.leave(room.code);
    if (targetSocket) { targetSocket.data.room = null; targetSocket.data.manager = null; }
    room.managers = room.managers.filter(m => m.id !== target.id);
    emitRoom(room);
  });
  socket.on("leave-room", () => {
    const room = rooms.get(socket.data.room), manager = room?.managers.find(m => m.id === socket.data.manager);
    if (!room || !manager) return;
    if (manager.id === room.hostId) return fail(socket, "The host can close the room or return everyone to the lobby.");
    manager.connected = false;
    if (["simulation", "finished"].includes(room.status)) manager.leftRoom = true;
    else room.managers = room.managers.filter(m => m.id !== manager.id);
    if (room.status === "auction") {
      room.passed.delete(manager.id);
      if (room.bidderId === manager.id && room.current) { room.bidderId = null; room.bid = room.current.startingBid - 1; }
    }
    socket.leave(room.code); socket.data.room = null; socket.data.manager = null;
    emitRoom(room); socket.emit("left-room");
  });
  socket.on("close-room", () => {
    const room = rooms.get(socket.data.room);
    if (!room || room.hostId !== socket.data.manager) return;
    clearTimer(room); clearReviewTimer(room); clearTimeout(room.simTimer);
    io.to(room.code).emit("room-closed");
    room.managers.forEach(manager => {
      const memberSocket = io.sockets.sockets.get(manager.socketId);
      memberSocket?.leave(room.code);
      if (memberSocket) { memberSocket.data.room = null; memberSocket.data.manager = null; }
    });
    rooms.delete(room.code);
  });
  socket.on("return-to-lobby", () => {
    const room = rooms.get(socket.data.room);
    if (!room || room.status !== "finished" || !room.managers.some(manager => manager.id === socket.data.manager)) return fail(socket, "The room can return to the lobby after the tournament is complete.");
    clearTimer(room); clearReviewTimer(room); clearTimeout(room.simTimer);
    room.managers = room.managers.filter(manager => !manager.leftRoom);
    room.status = "lobby"; room.queue = []; room.skippedPlayers = []; room.passed = new Set(); room.warnedPhases = new Set();
    room.queueIndex = 0; room.current = null; room.bid = 0; room.bidderId = null; room.deadline = 0;
    room.topSales = []; room.simulation = null; room.results = null;
    room.managers.forEach(manager => {
      manager.budget = manager.wallet; manager.formation = null; manager.slots = null; manager.squad = [];
      manager.tactic = null; manager.lineup = null; manager.ready = false;
    });
    room.simTimer = null; room.tacticsDeadline = 0;
    emitRoom(room); io.to(room.code).emit("notice", "The room returned to the lobby. Choose formations to play again.");
  });
  socket.on("formation", ({ formation }) => {
    const room = rooms.get(socket.data.room), m = room?.managers.find(x => x.id === socket.data.manager);
    if (!room || room.status !== "formation" || !FORMATIONS[formation] || !m) return;
    m.formation = formation; m.slots = blankSlots(formation); emitRoom(room);
  });
  socket.on("jersey", ({ jerseyId }) => {
    const room = rooms.get(socket.data.room), m = room?.managers.find(x => x.id === socket.data.manager);
    const jersey = JERSEYS.find(item => item.id === jerseyId);
    if (!room || !m || !["lobby", "formation"].includes(room.status) || !jersey) return;
    if (room.managers.some(other => other.id !== m.id && other.jersey?.id === jersey.id)) return fail(socket, "That jersey is already taken. Choose another color.");
    m.jersey = jersey; emitRoom(room);
  });
  socket.on("start-formations", () => {
    const room = rooms.get(socket.data.room);
    if (!room || room.hostId !== socket.data.manager || room.status !== "lobby") return;
    if (room.managers.length < 2) return fail(socket, "At least two managers are needed.");
    if (room.managers.some(m => !m.jersey)) return fail(socket, "Every manager must choose a unique jersey before the auction.");
    room.status = "formation"; emitRoom(room);
  });
  socket.on("start-auction", () => {
    const room = rooms.get(socket.data.room);
    if (!room || room.hostId !== socket.data.manager || room.status !== "formation") return;
    if (room.managers.length < 2) return fail(socket, "At least two managers are needed.");
    if (room.managers.some(m => !m.jersey)) return fail(socket, "Every manager must choose a unique jersey before the auction.");
    if (room.managers.some(m => !m.formation)) return fail(socket, "Every manager must choose a formation first.");
    room.status = "auction"; room.queue = buildAuctionQueue(rosters[room.mode]); room.queueIndex = 0; room.warnedPhases = new Set();
    schedulePlayer(room);
  });
  socket.on("bid", ({ increment }) => {
    const room = rooms.get(socket.data.room), m = room?.managers.find(x => x.id === socket.data.manager);
    if (!room || room.status !== "auction" || !m || !room.current || Date.now() >= room.deadline || room.passed.has(m.id)) return;
    if (!canTake(m, room.current)) return fail(socket, "Your formation has no open slot for this position.");
    const amount = room.bid + Math.max(1, Math.min(10, Number(increment) || 1));
    if (amount > m.budget) return fail(socket, "That bid is above your remaining credits.");
    room.bid = amount; room.bidderId = m.id; room.deadline = Date.now() + TIMER_SECONDS * 1000;
    clearTimer(room); room.timer = setTimeout(() => resolvePlayer(room), TIMER_SECONDS * 1000); emitRoom(room);
  });
  socket.on("all-in", () => {
    const room = rooms.get(socket.data.room), m = room?.managers.find(x => x.id === socket.data.manager);
    if (!room || room.status !== "auction" || !m || !room.current || Date.now() >= room.deadline || room.passed.has(m.id)) return;
    if (!canTake(m, room.current)) return fail(socket, "Your formation has no open slot for this position.");
    if (room.bidderId === m.id) return;
    const amount = Math.min(Math.floor(m.wallet * ALL_IN_WALLET_FRACTION), m.budget);
    if (amount <= room.bid) return fail(socket, "Your All In limit cannot beat the current bid.");
    room.bid = amount; room.bidderId = m.id; room.deadline = Date.now() + TIMER_SECONDS * 1000;
    clearTimer(room); room.timer = setTimeout(() => resolvePlayer(room), TIMER_SECONDS * 1000); emitRoom(room);
  });
  socket.on("pass", () => {
    const room = rooms.get(socket.data.room), m = room?.managers.find(x => x.id === socket.data.manager);
    if (!room || room.status !== "auction" || !m || !room.current || !canTake(m, room.current)) return;
    if (room.passed.has(m.id) || room.bidderId === m.id) return;
    room.passed.add(m.id);
    emitRoom(room);
    const options = eligible(room, room.current);
    const everyoneElseIsOut = options.length > 0 && options.every(x => x.id === room.bidderId || room.passed.has(x.id));
    if (everyoneElseIsOut) {
      clearTimer(room);
      resolvePlayer(room);
    }
  });  socket.on("tactic", ({ tactic }) => {
    const room = rooms.get(socket.data.room), m = room?.managers.find(x => x.id === socket.data.manager);
    if (!room || room.status !== "tactics" || !m || !TACTICS.includes(tactic)) return;
    m.tactic = tactic; m.ready = false; emitRoom(room);
  });
  socket.on("ready", () => {
    const room = rooms.get(socket.data.room), m = room?.managers.find(x => x.id === socket.data.manager);
    if (!room || room.status !== "tactics" || !m?.tactic) return fail(socket, "Choose a tactic before readying.");
    if (!m.jersey) return fail(socket, "Choose a jersey before readying your team.");
    m.ready = true; emitRoom(room);

  });
  socket.on("simulation-speed", ({ speed }) => {
    const room = rooms.get(socket.data.room);
    if (!room || room.status !== "simulation" || room.hostId !== socket.data.manager) return;
    const value = Number(speed);
    if (![1, 2, 4, 8].includes(value)) return;
    room.simulation.speed = value; emitRoom(room);
  });
  socket.on("start-simulation", () => {
    const room = rooms.get(socket.data.room);
    if (!room || room.status !== "tactics" || room.hostId !== socket.data.manager) return;
    if (room.managers.some(m => !m.tactic || !m.ready)) return fail(socket, "Every manager must review their team and mark ready first.");
    clearReviewTimer(room);
    runTournament(room);
  });
  socket.on("set-lineup", ({ playerIds }) => {
    const room = rooms.get(socket.data.room), m = room?.managers.find(x => x.id === socket.data.manager);
    if (!room || room.status !== "tactics" || !m || !Array.isArray(playerIds) || playerIds.length !== 11) return;
    const owned = new Set(m.squad.map(p => p.id));
    const selected = playerIds.filter(Boolean);
    if (new Set(selected).size !== selected.length || selected.length !== owned.size || selected.some(id => !owned.has(id))) return;
    m.lineup = playerIds; m.ready = false; emitRoom(room);
  });
  socket.on("disconnect", () => {
    const room = rooms.get(socket.data.room), m = room?.managers.find(x => x.id === socket.data.manager);
    if (m && m.socketId === socket.id) { m.connected = false; emitRoom(room); }
  });
});
if (require.main === module) server.listen(PORT, () => console.log("Efoot Auction listening at http://localhost:" + PORT));
module.exports = server;






