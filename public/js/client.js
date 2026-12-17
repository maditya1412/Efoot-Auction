const socket = io();
const $ = (id) => document.getElementById(id);
const formations = ["3-5-2","3-4-2-1","3-4-3","4-3-3","4-3-2-1","4-2-3-1","4-1-2-1-2","4-4-2","4-5-1","5-4-1","5-3-2"];
const jerseys = [
  {id:"blue",name:"Blue",color:"#2878ff"},{id:"red",name:"Red",color:"#ed4545"},
  {id:"green",name:"Green",color:"#21a66b"},{id:"yellow",name:"Yellow",color:"#e5b82e"},
  {id:"purple",name:"Purple",color:"#9255d7"},{id:"orange",name:"Orange",color:"#e77a2d"},
  {id:"pink",name:"Pink",color:"#df5798"},{id:"cyan",name:"Cyan",color:"#27a9c2"}
];
const tactics = [
  ["Tiki Taka","Short passing and patient possession."],
  ["Counter Attack","Fast transitions into space."],
  ["Long Ball","Direct service and early runs."],
  ["Out Wide","Width, crosses and wing play."]
];
let roomState = null, roomCode = "", managerId = "", myName = "", chosenFormation = "", chosenTactic = "", countdownHandle = null, selectedLineupIndex = null;
let saved = JSON.parse(sessionStorage.getItem("efoot-session") || "null");
const inviteCode = new URLSearchParams(location.search).get("room");
if (inviteCode) {
  $("joinForm").elements.code.value = inviteCode.toUpperCase();
  $("createForm").hidden = true;
}
function applyTheme(theme) {
  const dark = theme === "dark"; document.body.dataset.theme = dark ? "dark" : "light";
  const button = $("themeToggle"); button.textContent = dark ? "Light mode" : "Dark mode";
  button.setAttribute("aria-pressed", String(dark)); button.setAttribute("aria-label", "Switch to " + (dark ? "light" : "dark") + " mode");
  localStorage.setItem("efoot-theme", dark ? "dark" : "light");
}
applyTheme(localStorage.getItem("efoot-theme") || "dark");
$("themeToggle").addEventListener("click", () => applyTheme(document.body.dataset.theme === "dark" ? "light" : "dark"));
function returnToEntry(message) {
  sessionStorage.removeItem("efoot-session"); saved = null; clearInterval(countdownHandle);
  roomCode = ""; managerId = ""; myName = ""; roomState = null;
  $("room").hidden = true; $("entry").hidden = false; $("createForm").hidden = false;
  $("joinForm").elements.code.value = ""; $("entryNotice").textContent = message;
  history.replaceState(null, "", location.pathname);
}
socket.on("kicked", () => returnToEntry("The host removed you from the room."));
socket.on("room-closed", () => returnToEntry("The host closed the room."));
socket.on("left-room", () => returnToEntry("You left the room."));
socket.on("connect", () => {
  $("connection").textContent = "Connected";
  $("liveDot").classList.add("on");
  if (saved?.code && saved?.managerId) {
    socket.emit("reconnect-room", saved, (response) => {
      if (response?.ok) { roomCode = response.code; managerId = response.managerId; $("entry").hidden = true; $("room").hidden = false; }
      else returnToEntry("Your room is no longer available. Create or join another room.");
    });
  }
});
socket.on("disconnect", () => { $("connection").textContent = "Reconnecting…"; $("liveDot").classList.remove("on"); });
let noticeTimer;
socket.on("notice", (message) => { $("bidNotice").textContent = message; $("entryNotice").textContent = message; const toast=$("noticeToast"); toast.textContent=message; toast.hidden=false; clearTimeout(noticeTimer); noticeTimer=setTimeout(()=>toast.hidden=true,7000); });
socket.on("state", (state) => {
  roomState = state; roomCode = state.code;
  $("entry").hidden = true; $("room").hidden = false;
  $("roomCode").textContent = state.code;
  $("auctionRoomTag").textContent = `ROOM ${state.code}`;
  $("cardMode").textContent = `${({prime:"PRIME",btstEpic:"BIG TIME · SHOW TIME · EPIC",standard:"STANDARD"})[state.mode] || "PRIME"} · UP FOR AUCTION`;
  const me = state.managers.find(m => m.id === managerId);
  if (me) myName = me.name;
  $("managerCount").textContent = `${state.managers.length} / 8`;
  renderManagers(state.managers, me);
  $("walletRules").textContent = "Each manager starts with " + state.wallet + " credits. The host can begin with 2–8 managers.";
  const stage = state.status;
  $("leaveRoomButton").hidden = !me || me.isHost;
  $("closeRoomButton").hidden = !me?.isHost;
  $("backToLobbyButton").hidden = !me || stage !== "finished";
  $("lobbyView").hidden = !["lobby","formation"].includes(stage);
  $("formationPanel").hidden = stage !== "formation";
  $("auctionView").hidden = stage !== "auction";
  $("tacticsView").hidden = stage !== "tactics";
  $("simulationView").hidden = stage !== "simulation";
  $("resultsView").hidden = stage !== "finished";
  $("stageLabel").textContent = ({ lobby:"ROOM LOBBY", formation:"FORMATION LOCK-IN", auction:"LIVE AUCTION", tactics:"TACTICS ROOM", simulation:"LIVE SIMULATION", finished:"TOURNAMENT COMPLETE" })[stage] || "ROOM";
  $("stageTitle").textContent = ({ lobby:"Managers are arriving.", formation:"Choose your shape.", auction:"The market is open.", tactics:"Review the teams before kickoff.", simulation:"Every result moves the table.", finished:"The final whistle." })[stage];
  $("stageDesc").textContent = ({ lobby:"Share the invite link and get your league together.", formation:"Pick your formation and watch the rest of the room get ready.", auction:"Every accepted bid restarts the ten second clock.", tactics:"Choose your playstyle, review every lineup, and mark your team ready.", simulation:"Watch each fixture and follow the table as it changes.", finished:"Here’s how the simulated tournament finished." })[stage];
  $("formationStart").hidden = !(stage === "lobby" && me?.isHost);
  $("formationStart").disabled = state.managers.length < 2 || state.managers.some(manager => !manager.jersey);
  $("auctionStart").hidden = !(stage === "formation" && me?.isHost);
  $("auctionStart").disabled = state.managers.length < 2 || state.managers.some(manager => !manager.formation || !manager.jersey);
  $("formationState").textContent = state.managers.some(m => !m.jersey) ? "Every manager needs a unique jersey before the auction." : state.managers.every(m => m.formation) ? "Every manager has chosen. The host can start the auction." : "Waiting for every manager to choose a formation.";
  if (stage !== "tactics") clearInterval(countdownHandle);
  if (stage === "auction") renderAuction(state, me);
  if (stage === "tactics") renderTactics(state, me);
  if (stage === "simulation" && state.simulation) renderSimulation(state, me);
  if (stage === "finished" && state.results) renderResults(state.results);
});
function setJerseyAvatar(avatar, jersey) {
  avatar.style.backgroundColor = jersey?.color || "";
  avatar.style.color = jersey?.id === "yellow" || jersey?.id === "cyan" ? "#14201a" : "#fff";
  avatar.title = jersey ? jersey.name + " jersey" : "No jersey selected";
}
function renderManagers(managers, me) {
  const list = $("managerList"); list.replaceChildren();
  managers.forEach((m, i) => {
    const li = document.createElement("li"); li.className = "manager-row";
    li.innerHTML = `<span class="avatar"></span><div><strong></strong><br><small></small></div><span class="money"></span>`;
    li.querySelector(".avatar").textContent = m.name.slice(0,1).toUpperCase();
    setJerseyAvatar(li.querySelector(".avatar"), m.jersey);
    li.querySelector("strong").textContent = m.name + (m.id === managerId ? " · YOU" : "");
    li.querySelector("small").textContent = m.formation ? `Formation ${m.formation}${m.ready ? " · READY" : ""}` : (m.connected ? (m.isHost ? "HOST" : "IN THE ROOM") : "RECONNECTING");
    li.querySelector(".money").textContent = m.formation ? (m.squad.length + " / 11") : m.budget + " CR";
    if (me?.isHost && ["lobby", "formation"].includes(roomState?.status) && m.id !== me.id) {
      li.classList.add("can-kick"); const kick = document.createElement("button"); kick.type = "button"; kick.className = "kick-button";
      kick.dataset.kickManager = m.id; kick.textContent = "Kick"; kick.setAttribute("aria-label", "Remove " + m.name + " from the room"); li.append(kick);
    }
    list.append(li);
  });
  const pickedJerseys = new Set(managers.filter(m => m.id !== managerId).map(m => m.jersey?.id).filter(Boolean));
  const choices = $("jerseyChoices"); choices.replaceChildren();
  const jerseyLocked = !["lobby", "formation"].includes(roomState?.status);
  jerseys.forEach(jersey => {
    const button = document.createElement("button"); button.type = "button";
    button.className = "jersey-choice" + (me?.jersey?.id === jersey.id ? " selected" : "");
    button.disabled = jerseyLocked || (pickedJerseys.has(jersey.id) && me?.jersey?.id !== jersey.id);
    button.style.setProperty("--jersey-color", jersey.color);
    button.setAttribute("aria-label", jersey.name + " jersey" + (pickedJerseys.has(jersey.id) && me?.jersey?.id !== jersey.id ? " (taken)" : ""));
    button.innerHTML = `<span class="jersey-swatch"></span><span>${jersey.name}</span>`;
    button.addEventListener("click", () => socket.emit("jersey", {jerseyId:jersey.id}));
    choices.append(button);
  });
  $("formationGrid").replaceChildren();
  formations.forEach(f => {
    const b = document.createElement("button"); b.type = "button"; b.className = "formation-choice" + (me?.formation === f || chosenFormation === f ? " selected" : ""); b.textContent = f;
    b.disabled = !!me?.formation; b.onclick = () => { chosenFormation = f; socket.emit("formation", {formation:f}); }; $("formationGrid").append(b);
  });
}
function positionPhase(position) {
  if (position === "GK") return "GK";
  if (["CB", "LB", "RB"].includes(position)) return "DEF";
  if (["CMF", "AMF", "DMF"].includes(position)) return "MID";
  return "ATT";
}
function playerPhase(player) { return player.phase || positionPhase(player.position); }
function managerCanTake(manager, player) {
  if (!manager || manager.squad.length >= 11) return false;
  const groups = [player.phase, positionPhase(player.position), player.alternatePosition && positionPhase(player.alternatePosition)]
    .filter(Boolean).map(phase => ({GK:"gk",DEF:"def",MID:"mid",ATT:"att"})[phase]);
  return [...new Set(groups)].some(group => manager.slots?.[group] > 0);
}
function getTeamSlots(manager) {
  const available = manager.squad || [], used = new Set();
  const layout = manager.formationLayout || [["CF", "CF"], ["CMF", "CMF", "CMF"], ["LB", "CB", "CB", "RB"], ["GK"]];
  const slots = layout.map(row => row.map(position => ({ position, player: null })));
  const ordered = manager.lineup?.length === 11 ? manager.lineup.map(id => available.find(player => player.id === id) || null) : [];
  if (ordered.length === 11) slots.flat().forEach((slot, index) => { slot.player = ordered[index]; });
  else {
    slots.flat().forEach(slot => { const p = available.find(x => !used.has(x.id) && (x.position === slot.position || x.alternatePosition === slot.position)); if (p) { slot.player = p; used.add(p.id); } });
    slots.flat().forEach(slot => { if (slot.player) return; const p = available.find(x => !used.has(x.id) && playerPhase(x) === positionPhase(slot.position)); if (p) { slot.player = p; used.add(p.id); } });
    slots.flat().forEach(slot => { if (slot.player) return; const p = available.find(x => !used.has(x.id)); if (p) { slot.player = p; used.add(p.id); } });
  }
  return slots;
}
function renderTeamSheet(manager, editable = false) {
  const card = document.createElement("article"); card.className = "team-sheet-card";
  const header = document.createElement("div"); header.className = "team-sheet-header";
  const title = document.createElement("h3"); title.textContent = manager.name + (manager.id === managerId ? " · YOU" : "");
  const meta = document.createElement("span"); meta.textContent = `${manager.formation || "No formation"} · ${(manager.squad || []).length}/11`;
  header.append(title, meta); card.append(header);
  const tactic = document.createElement("p"); tactic.className = "team-sheet-tactic";
  tactic.textContent = `Playstyle: ${manager.tactic || "Choose after the auction"}`; card.append(tactic);
  if (editable) { const help = document.createElement("p"); help.className = "lineup-help"; help.textContent = "Drag players, or tap two players to swap positions."; card.append(help); }
  const slots = getTeamSlots(manager);
  const pitch = document.createElement("div"); pitch.className = "pitch"; pitch.setAttribute("role", "group");
  pitch.setAttribute("aria-label", `${manager.name} ${manager.formation || "team"} formation`);
  let slotIndex = 0;
  slots.forEach(rowSlots => {
    const row=document.createElement("div"); row.className="pitch-row"; row.style.setProperty("--slot-count",rowSlots.length);
    rowSlots.forEach(slotData => {
      const slot=document.createElement("div"); slot.className="pitch-slot"+(slotData.player?" filled":"");
      const role=document.createElement("span"); role.className="pitch-role"; role.textContent=slotData.position;
      if (editable) {
        const index = slotIndex++;
        const pick = document.createElement("button"); pick.type = "button"; pick.className = "lineup-player";
        pick.dataset.lineupSlot = String(index); pick.dataset.playerId = slotData.player?.id || "";
        pick.draggable = !!slotData.player;
        pick.setAttribute("aria-label", slotData.player ? `Move ${slotData.player.name} from ${slotData.position} position. Tap another player to swap.` : `Open ${slotData.position} position`);
        pick.textContent = slotData.player?.name || "Open slot";
        const detail=document.createElement("small");detail.className="pitch-player-detail";detail.textContent=slotData.player?`${slotData.player.position} · ${slotData.player.rating} OVR`:"Drop a player here";
        slot.append(role,pick,detail);
      } else {
        const name=document.createElement("strong");name.className="pitch-player-name";name.textContent=slotData.player?.name||"Open";
        const detail=document.createElement("small");detail.className="pitch-player-detail";detail.textContent=slotData.player?`${slotData.player.position}${slotData.player.alternatePosition?" / "+slotData.player.alternatePosition:""} · ${slotData.player.rating} OVR`:"Waiting for player";
        slot.append(role,name,detail);
      }
      row.append(slot);
    }); pitch.append(row);
  });
  card.append(pitch); return card;
}
function renderAuction(state, me) {
  const a = state.auction; if (!a?.current) return;
  clearInterval(countdownHandle); let seconds = a.secondsLeft;
  countdownHandle = setInterval(() => { seconds = Math.max(0, seconds - 1); $("timer").textContent = seconds; }, 1000);
  const p = a.current;
  $("playerName").textContent = p.name;
  $("playstyle").textContent = p.playstyle || "Prime";
  $("position").textContent = p.position + (p.alternatePosition ? " / " + p.alternatePosition : "");
  $("rating").textContent = p.rating;
  $("phase").textContent = ({GK:"GOALKEEPER PHASE",DEF:"DEFENDER PHASE",MID:"MIDFIELD PHASE",ATT:"ATTACKER PHASE"})[p.phase];
  $("playerStartBid").textContent = `STARTS AT ${p.startingBid} CR`;
  $("bidAmount").textContent = a.bid;
  const leader = state.managers.find(m => m.id === a.bidderId);
  $("bidder").textContent = a.bidderId ? "Leading manager: " + (leader?.name || "Manager") : "Leading manager: none yet";
  $("bidder").classList.toggle("has-leader", !!leader);
  $("bidder").style.setProperty("--bidder-color", leader?.jersey?.color || "#2878ff");
  const playerCard = document.querySelector(".player-card");
  playerCard.classList.toggle("has-leader", !!leader);
  playerCard.style.setProperty("--bidder-color", leader?.jersey?.color || "#2878ff");
  $("bidJersey").style.setProperty("--bidder-color", leader?.jersey?.color || "#2878ff");
  $("bidJersey").classList.toggle("is-visible", !!leader);
  $("timer").textContent = a.secondsLeft;
  $("playerProgress").style.width = `${Math.min(100, a.number / Math.max(1,a.total) * 100)}%`;
  $("playerProgress").parentElement.setAttribute("aria-label", `Player ${a.number} of ${a.total}`);
  const canTakeCurrent = managerCanTake(me, p);
  const canBid = canTakeCurrent && me.budget > a.bid;
  document.querySelectorAll(".bid").forEach(b => b.disabled = !canBid);
  const allInAmount = Math.min(Math.floor((me?.wallet || 0) / 2), me?.budget || 0);
  $("allInButton").textContent = "ALL IN · " + allInAmount + " CR";
  $("allInButton").disabled = !canBid || allInAmount <= a.bid || a.bidderId === me?.id;
  $("passButton").disabled = !canTakeCurrent || !!me?.passedThisPlayer || a.bidderId === me?.id;
  $("auctionManagers").replaceChildren();
  state.managers.forEach(m => {
    const li = document.createElement("li"); li.className="manager-row";
    li.innerHTML='<span class="avatar"></span><div><strong></strong><br><small></small></div><span class="money"></span>';
    li.querySelector(".avatar").textContent=m.name[0].toUpperCase();
    setJerseyAvatar(li.querySelector(".avatar"), m.jersey);
    li.querySelector("strong").textContent=m.name+(m.id===managerId?" · YOU":"");
    li.querySelector("small").textContent = m.formation + " · " + m.squad.length + "/11" + (m.passedThisPlayer ? " · PASSED" : "");
    li.querySelector(".money").textContent=`${m.budget} CR`;
    $("auctionManagers").append(li);
  });
  renderHighestSales(state.topSales || []);
  if (me) {
    $("squadCount").textContent = `${me.squad.length} / 11`;
    $("liveTeamSheet").replaceChildren(renderTeamSheet(me));
    const slots = me.slots;
    $("slotCount").innerHTML = [["GK",slots.gk],["DEF",slots.def],["MID",slots.mid],["ATT",slots.att]].map(([n,v])=>`<span class="slot-chip">${n} <b>${v}</b> open</span>`).join("");
  }
}
function renderHighestSales(sales) {
  const list = $("highestSales"); list.replaceChildren();
  if (!sales.length) { const empty = document.createElement("li"); empty.className = "empty-sale"; empty.textContent = "No players sold yet."; list.append(empty); return; }
  sales.slice(0, 5).forEach((sale, index) => {
    const row = document.createElement("li"); row.className = "highest-sale";
    const rank = document.createElement("span"); rank.className = "sale-rank"; rank.textContent = String(index + 1).padStart(2, "0");
    const jersey = document.createElement("span"); jersey.className = "sale-jersey"; jersey.style.backgroundColor = sale.jersey?.color || "#2878ff"; jersey.setAttribute("aria-label", sale.jersey?.name || "Manager jersey");
    const details = document.createElement("span"); details.className = "sale-details";
    const player = document.createElement("strong"); player.textContent = sale.player;
    const manager = document.createElement("small"); manager.textContent = sale.manager;
    const price = document.createElement("b"); price.className = "sale-price"; price.textContent = sale.price + " CR";
    details.append(player, manager); row.append(rank, jersey, details, price); list.append(row);
  });
}
function renderTactics(state, me) {
  $("tacticGrid").replaceChildren();
  tactics.forEach(([name,desc]) => {
    const b=document.createElement("button"); b.type="button"; b.className="tactic-choice"+((me?.tactic===name||chosenTactic===name)?" selected":"");
    b.innerHTML="<strong></strong><small></small>"; b.querySelector("strong").textContent=name;b.querySelector("small").textContent=desc;
    b.onclick=()=>{chosenTactic=name;socket.emit("tactic",{tactic:name});}; $("tacticGrid").append(b);
  });
  const allReady = state.managers.length > 0 && state.managers.every(m => m.ready && m.tactic);
  $("readyButton").disabled = !me?.tactic || !me?.jersey || !!me?.ready;
  $("readyButton").textContent = me?.ready ? "Team ready ✓" : "Mark my team ready →";
  $("readyStatus").textContent = me?.ready ? "Your lineup and playstyle are confirmed." : "Mark ready after reviewing your team and the other lineups.";
  $("simulationStart").hidden = !(allReady && me?.isHost);
  $("simulationStatus").textContent = allReady ? (me?.isHost ? "Everyone is ready. Start the simulation when you’re set." : "Everyone is ready. Waiting for the host to start the simulation.") : "The simulation stays paused until every manager is ready.";
  clearInterval(countdownHandle);
  let seconds=state.tacticsSecondsLeft ?? 0;
  $("tacticsTimer").textContent = `Simulation begins in ${seconds}s`;
  countdownHandle=setInterval(()=>{seconds=Math.max(0,seconds-1);$("tacticsTimer").textContent=`Simulation begins in ${seconds}s`;},1000);
  $("simulationStatus").textContent = allReady ? (me?.isHost ? "Everyone is ready. You can start now or use the review timer." : "Everyone is ready. Waiting for the host or the review timer.") : "Review and mark ready before the 60 second timer ends.";
  $("tacticManagers").replaceChildren();
  state.managers.forEach(m=>{const li=document.createElement("li");li.className="manager-row";li.innerHTML='<span class="avatar"></span><div><strong></strong><br><small></small></div><span class="money"></span>';li.querySelector(".avatar").textContent=m.name[0].toUpperCase();setJerseyAvatar(li.querySelector(".avatar"),m.jersey);li.querySelector("strong").textContent=m.name;li.querySelector("small").textContent=m.tactic||"Choosing playstyle";li.querySelector(".money").textContent=m.ready?"READY":"REVIEWING";if(me?.isHost&&m.id!==me.id){const kick=document.createElement("button");kick.type="button";kick.className="kick-button";kick.dataset.kickManager=m.id;kick.textContent="Kick";li.append(kick);}$("tacticManagers").append(li);});
  $("teamReviewGrid").replaceChildren(...state.managers.map(m=>renderTeamSheet(m,m.id===managerId)));
}
function renderLiveTeam(manager, layerId, side) {
  const layer = $(layerId); layer.replaceChildren();
  if (!manager) return;
  const rows = getTeamSlots(manager).slice().reverse();
  const depthRows = rows.filter(row => row[0]?.position !== "GK").length;
  let depth = 0, order = 0;
  rows.forEach(row => {
    const goalkeeper = row[0]?.position === "GK";
    const xFromGoal = goalkeeper ? 0.035 : 0.14 + (depth++ / Math.max(1, depthRows - 1)) * 0.30;
    row.forEach((slot, rowIndex) => {
      const player = slot.player;
      const token = document.createElement("span");
      token.className = `live-player ${side}-player${goalkeeper ? " goalkeeper" : ""}`;
      const x = side === "home" ? xFromGoal : 1 - xFromGoal;
      const y = (rowIndex + 1) / (row.length + 1);
      token.style.left = `${x * 100}%`;
      token.style.top = `${y * 100}%`;
      token.style.setProperty("--drift-x", `${(order % 2 ? 1 : -1) * (6 + order % 3 * 2)}px`);
      token.style.setProperty("--drift-y", `${((order % 4) - 1.5) * 5}px`);
      token.style.setProperty("--motion-order", String(order % 8));
      token.style.setProperty("--motion-delay", `${-(order % 8) * 0.7}s`);
      token.title = `${player?.name || "Open slot"} · ${slot.position}${player?.alternatePosition ? " / " + player.alternatePosition : ""}`;
      token.setAttribute("aria-label", token.title);
      layer.append(token); order++;
    });
  });
}
function renderSimulation(state, me) {
  const sim = state.simulation;
  if (!sim) return;
  const current = sim.current;
  const homeManager = state.managers.find(m => m.id === current?.homeId);
  const awayManager = state.managers.find(m => m.id === current?.awayId);
  const pitch = $("livePitch");
  pitch.style.setProperty("--home-kit", homeManager?.jersey?.color || "#2878ff");
  pitch.style.setProperty("--away-kit", awayManager?.jersey?.color || "#ed4545");
  const fixtureKey = current ? `${current.homeId}:${current.awayId}:${current.stage}` : "waiting";
  if (pitch.dataset.fixtureKey !== fixtureKey) {
    renderLiveTeam(homeManager, "liveHomePlayers", "home");
    renderLiveTeam(awayManager, "liveAwayPlayers", "away");
    pitch.dataset.fixtureKey = fixtureKey;
  }
  pitch.classList.toggle("is-live", !!current);
  $("liveMatchStage").textContent = current?.stage === "League" ? "LIVE LEAGUE MATCH" : current?.stage ? "LIVE KNOCKOUT MATCH" : "NEXT FIXTURE";
  $("liveMatchFixture").textContent = current ? `${current.home} vs ${current.away}` : "Teams warming up…";
  $("liveHomeName").textContent = current?.home || "Home";
  $("liveAwayName").textContent = current?.away || "Away";
  $("liveHomeGoals").textContent = current?.homeGoals ?? 0;
  $("liveAwayGoals").textContent = current?.awayGoals ?? 0;
  const latestEvent = current?.events?.at(-1);
  $("liveMatchMinute").textContent = latestEvent ? String(latestEvent.minute).padStart(2, "0") + "′" : "00′";
  $("liveCommentary").textContent = latestEvent ? `${latestEvent.minute}′ · ${latestEvent.player} (${latestEvent.manager}) · ${latestEvent.type === "goal" ? "GOAL!" : latestEvent.type === "assist" ? "Assist" : latestEvent.type === "yellow" ? "Yellow card" : latestEvent.type === "red" ? "Red card" : latestEvent.type}` : current ? "Kick-off · the match is underway." : "Kick-off is moments away.";
  const ball = $("liveBall");
  const attackingHome = latestEvent?.side === "home";
  const isChance = latestEvent && ["goal", "assist"].includes(latestEvent.type);
  const ballX = !latestEvent ? 50 : isChance ? (attackingHome ? 88 : 12) : (attackingHome ? 63 : 37);
  const ballY = latestEvent ? 50 + ((latestEvent.minute % 3) - 1) * 10 : 50;
  ball.style.left = `${ballX}%`; ball.style.top = `${ballY}%`;
  $("simulationStage").textContent = current?.stage === "League" ? "LIVE LEAGUE MATCH" : "LIVE KNOCKOUT MATCH";
  $("simulationFixture").textContent = current ? current.stage + " · " + current.home + " vs " + current.away : "Preparing next fixture…";
  $("simulationProgress").textContent = "Fixture " + Math.min(sim.completed + 1, sim.total) + " of " + sim.total + " · " + sim.speed + "× speed";
  $("simulationHome").textContent = current?.home || "—";
  $("simulationAway").textContent = current?.away || "—";
  $("simulationHomeScore").textContent = current?.homeGoals ?? 0;
  $("simulationAwayScore").textContent = current?.awayGoals ?? 0;
  const eventList = $("simulationEvents");
  eventList.replaceChildren();
  if (current?.events?.length) {
    current.events.forEach(event => {
      const item = document.createElement("li");
      item.className = "manager-row";
      item.textContent = event.minute + "' · " + event.player + " (" + event.manager + ") · " + event.type;
      eventList.append(item);
    });
  } else {
    const item = document.createElement("li");
    item.className = "fine";
    item.textContent = current ? "Kick-off · waiting for the first event…" : "The next match is about to begin.";
    eventList.append(item);
  }

  $("simulationTableProgress").textContent = "Updated after " + sim.standings.reduce((sum, row) => sum + row.played, 0) / 2 + " league matches";
  const table = document.createElement("table");
  const head = table.createTHead().insertRow();
  ["#", "Manager", "P", "W", "D", "L", "GF", "GA", "Pts"].forEach(label => {
    const cell = document.createElement("th"); cell.textContent = label; head.append(cell);
  });
  const body = table.createTBody();
  sim.standings.forEach((row, index) => {
    const tr = body.insertRow();
    [index + 1, row.name, row.played, row.won, row.drawn, row.lost, row.gf, row.ga, row.points].forEach(value => {
      const cell = tr.insertCell(); cell.textContent = value;
    });
    if (row.id === managerId) tr.className = "your-team";
  });
  $("liveStandings").replaceChildren(table);

  $("simulationRecent").replaceChildren();
  (sim.recent || []).forEach(match => {
    const card = document.createElement("div"); card.className = "match";
    const score = document.createElement("strong");
    score.textContent = match.home + " " + match.homeGoals + " – " + match.awayGoals + " " + match.away;
    const details = document.createElement("small");
    details.textContent = match.stage + " · " + (match.events.map(event => event.minute + "' " + event.player + " (" + event.type + ")").join(" · ") || "No recorded events");
    card.append(score, details); $("simulationRecent").append(card);
  });
  const speedControls = $("simulationSpeedControls");
  speedControls.hidden = !me?.isHost;
  speedControls.querySelectorAll("[data-sim-speed]").forEach(button => {
    const selected = Number(button.dataset.simSpeed) === sim.speed;
    button.disabled = selected;
    button.setAttribute("aria-pressed", String(selected));
  });
}
function renderLeaderList(target, players, metric) {
  const container = $(target); container.replaceChildren();
  if (!players?.length) {
    const empty = document.createElement("p"); empty.className = "fine"; empty.textContent = "No " + metric + " recorded.";
    container.append(empty); return;
  }
  players.forEach((player, index) => {
    const row = document.createElement("div"); row.className = "leader-row";
    const rank = document.createElement("span"); rank.className = "leader-rank"; rank.textContent = String(index + 1).padStart(2, "0");
    const identity = document.createElement("div"); identity.className = "leader-identity";
    const name = document.createElement("strong"); name.textContent = player.player;
    const manager = document.createElement("small"); manager.textContent = player.manager;
    identity.append(name, manager);
    const total = document.createElement("b"); total.className = "leader-total";
    const amount = metric === "goals" ? player.goals : player.assists;
    total.textContent = amount + (metric === "goals" ? " G" : " A");
    row.append(rank, identity, total); container.append(row);
  });
}function renderResults(r) {
  $("champion").textContent = r.champion ? `${r.champion} are champions.` : "Tournament complete";
  $("runnerUp").textContent = r.runnerUp ? `Runner-up: ${r.runnerUp}` : "";
  $("standings").innerHTML='<div class="table-row head"><span>MANAGER</span><span>P</span><span>W</span><span>D</span><span>PTS</span></div>';
  r.standings.forEach((m,i)=>{const row=document.createElement("div");row.className="table-row";row.innerHTML="<strong></strong><span></span><span></span><span></span><b></b>";row.children[0].textContent=`${i+1}. ${m.name}`;row.children[1].textContent=m.played;row.children[2].textContent=m.won;row.children[3].textContent=m.drawn;row.children[4].textContent=m.points;$("standings").append(row);});
  $("totals").innerHTML=[["goals","Goals"],["assists","Assists"],["yellowCards","Yellow cards"],["redCards","Red cards"]].map(([k,n])=>`<div class="total"><strong>${r.totals[k]}</strong><span>${n}</span></div>`).join("");
  renderLeaderList("topScorers", r.topScorers, "goals");
  renderLeaderList("topAssists", r.topAssists, "assists");
  $("matches").replaceChildren();
  [...r.league.map(m=>({...m,stage:"League"})),...r.knockouts].forEach(m=>{const div=document.createElement("div");div.className="match";div.innerHTML="<strong></strong><small></small>";div.firstChild.textContent=`${m.home} ${m.homeGoals} – ${m.awayGoals} ${m.away}`;div.lastChild.textContent=`${m.stage} · ${m.events.map(e=>e.minute+"' "+e.player+" ("+e.type+")").join(" · ") || "No recorded events"}`;$("matches").append(div);});
}
function submitRoom(event, type) {
  event.preventDefault(); const form=event.currentTarget; const values=Object.fromEntries(new FormData(form));
  myName=values.name.trim();
  socket.emit(type,{name:myName,code:values.code,mode:values.mode,wallet:values.wallet},response=>{
    if(response?.error){$("entryNotice").textContent=response.error;return;}
    roomCode=response.code;managerId=response.managerId;
    saved = {code:roomCode,managerId}; sessionStorage.setItem("efoot-session",JSON.stringify(saved));
    $("entry").hidden=true;$("room").hidden=false;
    history.replaceState(null,"",`?room=${roomCode}`);
  });
}
$("createForm").addEventListener("submit",e=>submitRoom(e,"create"));
$("joinForm").addEventListener("submit",e=>submitRoom(e,"join"));
$("formationStart").addEventListener("click",()=>socket.emit("start-formations"));
["managerList","tacticManagers"].forEach(id=>$(id).addEventListener("click", event => {
  const button = event.target.closest("[data-kick-manager]"); if (!button) return;
  if (confirm("Remove this manager from the room?")) socket.emit("kick-manager", { managerId: button.dataset.kickManager });
}));
function swapLineupSlots(from, to) {
  const buttons = [...$("teamReviewGrid").querySelectorAll("button[data-lineup-slot]")];
  if (!buttons[from] || !buttons[to]) return;
  const playerIds = buttons.map(button => button.dataset.playerId || null);
  if (!playerIds[from] || !playerIds[to]) return;
  [playerIds[from], playerIds[to]] = [playerIds[to], playerIds[from]];
  selectedLineupIndex = null;
  socket.emit("set-lineup", {playerIds});
}
$("teamReviewGrid").addEventListener("click", event=>{
  const button = event.target.closest("button[data-lineup-slot]");
  if (!button || button.disabled) return;
  const index = Number(button.dataset.lineupSlot);
  if (selectedLineupIndex === null) {
    selectedLineupIndex = index; button.classList.add("selected");
    const card = button.closest(".team-sheet-card");
    card?.classList.add("moving-player");
    return;
  }
  const previous = selectedLineupIndex;
  selectedLineupIndex = null;
  $("teamReviewGrid").querySelectorAll(".lineup-player.selected").forEach(item=>item.classList.remove("selected"));
  $("teamReviewGrid").querySelectorAll(".team-sheet-card.moving-player").forEach(item=>item.classList.remove("moving-player"));
  swapLineupSlots(previous, index);
});
$("teamReviewGrid").addEventListener("dragstart", event=>{
  const button = event.target.closest("button[data-lineup-slot]");
  if (!button?.dataset.playerId) return event.preventDefault();
  selectedLineupIndex = Number(button.dataset.lineupSlot);
  event.dataTransfer.setData("text/plain", String(selectedLineupIndex));
  event.dataTransfer.effectAllowed = "move";
});
$("teamReviewGrid").addEventListener("dragover", event=>{
  if (event.target.closest("button[data-lineup-slot]")) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }
});
$("teamReviewGrid").addEventListener("drop", event=>{
  const button = event.target.closest("button[data-lineup-slot]");
  if (!button) return;
  event.preventDefault();
  const from = Number(event.dataTransfer.getData("text/plain"));
  swapLineupSlots(from, Number(button.dataset.lineupSlot));
});
$("teamReviewGrid").addEventListener("dragend", ()=>{ selectedLineupIndex = null; });
$("leaveRoomButton").addEventListener("click", () => {
  if (confirm("Leave this room? You can only rejoin with a new invite from the host.")) socket.emit("leave-room");
});
$("closeRoomButton").addEventListener("click", () => {
  if (confirm("Close this room and return everyone to the home screen?")) socket.emit("close-room");
});
$("backToLobbyButton").addEventListener("click", () => {
  if (confirm("Return everyone to the lobby? This resets squads, budgets, auction progress, and tournament results.")) socket.emit("return-to-lobby");
});
$("auctionStart").addEventListener("click",()=>socket.emit("start-auction"));
document.querySelectorAll("[data-increment]").forEach(b=>b.addEventListener("click",()=>socket.emit("bid",{increment:Number(b.dataset.increment)})));
$("passButton").addEventListener("click",()=>socket.emit("pass"));
$("allInButton").addEventListener("click",()=>socket.emit("all-in"));
$("readyButton").addEventListener("click",()=>socket.emit("ready"));
$("simulationStart").addEventListener("click",()=>socket.emit("start-simulation"));
document.querySelectorAll("[data-sim-speed]").forEach(button=>button.addEventListener("click",()=>socket.emit("simulation-speed",{speed:Number(button.dataset.simSpeed)})));
$("copyRoomCode").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(roomCode);$("copyRoomCode").textContent="Copied!";}catch{$("copyRoomCode").textContent=roomCode;}});

