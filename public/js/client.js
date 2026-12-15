const socket = io();
const $ = (id) => document.getElementById(id);
const formations = ["3-5-2","3-4-2-1","3-4-3","4-3-3","4-3-2-1","4-2-3-1","4-1-2-1-2","4-4-2","4-5-1","5-4-1","5-3-2"];
const tactics = [
  ["Tiki Taka","Short passing and patient possession."],
  ["Counter Attack","Fast transitions into space."],
  ["Long Ball","Direct service and early runs."],
  ["Out Wide","Width, crosses and wing play."]
];
let roomState = null, roomCode = "", managerId = "", myName = "", chosenFormation = "", chosenTactic = "", countdownHandle = null;
const saved = JSON.parse(sessionStorage.getItem("efoot-session") || "null");
const inviteCode = new URLSearchParams(location.search).get("room");
if (inviteCode) {
  $("joinForm").elements.code.value = inviteCode.toUpperCase();
  $("createForm").hidden = true;
}
socket.on("connect", () => {
  $("connection").textContent = "Connected";
  $("liveDot").classList.add("on");
  if (saved?.code && saved?.managerId) {
    socket.emit("reconnect-room", saved, (response) => {
      if (response?.ok) { roomCode = response.code; managerId = response.managerId; $("entry").hidden = true; $("room").hidden = false; }
      else sessionStorage.removeItem("efoot-session");
    });
  }
});
socket.on("disconnect", () => { $("connection").textContent = "Reconnecting…"; $("liveDot").classList.remove("on"); });
socket.on("notice", (message) => { $("bidNotice").textContent = message; $("entryNotice").textContent = message; });
socket.on("state", (state) => {
  roomState = state; roomCode = state.code;
  $("entry").hidden = true; $("room").hidden = false;
  $("roomCode").textContent = state.code;
  $("auctionRoomTag").textContent = `ROOM ${state.code}`;
  const me = state.managers.find(m => m.id === managerId);
  if (me) myName = me.name;
  $("managerCount").textContent = `${state.managers.length} / 8`;
  renderManagers(state.managers, me);
  const stage = state.status;
  $("lobbyView").hidden = !["lobby","formation"].includes(stage);
  $("formationPanel").hidden = stage !== "formation";
  $("auctionView").hidden = stage !== "auction";
  $("tacticsView").hidden = stage !== "tactics";
  $("resultsView").hidden = stage !== "finished";
  $("stageLabel").textContent = ({ lobby:"ROOM LOBBY", formation:"FORMATION LOCK-IN", auction:"LIVE AUCTION", tactics:"TACTICS ROOM", finished:"TOURNAMENT COMPLETE" })[stage] || "ROOM";
  $("stageTitle").textContent = ({ lobby:"Managers are arriving.", formation:"Choose your shape.", auction:"The market is open.", tactics:"Set your game plan.", finished:"The final whistle." })[stage];
  $("stageDesc").textContent = ({ lobby:"Share the invite link and get your league together.", formation:"Pick your formation and watch the rest of the room get ready.", auction:"Every accepted bid restarts the ten second clock.", tactics:"Choose one tactic, then mark your team ready.", finished:"Here’s how the simulated tournament finished." })[stage];
  $("formationStart").hidden = !(stage === "lobby" && me?.isHost);
  $("formationStart").disabled = state.managers.length < 2;
  $("auctionStart").hidden = !(stage === "formation" && me?.isHost);
  $("formationState").textContent = state.managers.every(m => m.formation) ? "Every manager has chosen. The host can start the auction." : "Waiting for every manager to choose a formation.";
  if (stage === "auction") renderAuction(state, me);
  if (stage === "tactics") renderTactics(state, me);
  if (stage === "finished" && state.results) renderResults(state.results);
});
function renderManagers(managers, me) {
  const list = $("managerList"); list.replaceChildren();
  managers.forEach((m, i) => {
    const li = document.createElement("li"); li.className = "manager-row";
    li.innerHTML = `<span class="avatar"></span><div><strong></strong><br><small></small></div><span class="money"></span>`;
    li.querySelector(".avatar").textContent = m.name.slice(0,1).toUpperCase();
    li.querySelector("strong").textContent = m.name + (m.id === managerId ? " · YOU" : "");
    li.querySelector("small").textContent = m.formation ? `Formation ${m.formation}${m.ready ? " · READY" : ""}` : (m.connected ? (m.isHost ? "HOST" : "IN THE ROOM") : "RECONNECTING");
    li.querySelector(".money").textContent = m.formation ? (m.squad.length + " / 11") : "100 CR";
    list.append(li);
  });
  $("formationGrid").replaceChildren();
  formations.forEach(f => {
    const b = document.createElement("button"); b.type = "button"; b.className = "formation-choice" + (me?.formation === f || chosenFormation === f ? " selected" : ""); b.textContent = f;
    b.disabled = !!me?.formation; b.onclick = () => { chosenFormation = f; socket.emit("formation", {formation:f}); }; $("formationGrid").append(b);
  });
}
function renderAuction(state, me) {
  const a = state.auction; if (!a?.current) return;
  clearInterval(countdownHandle); let seconds = a.secondsLeft;
  countdownHandle = setInterval(() => { seconds = Math.max(0, seconds - 1); $("timer").textContent = seconds; }, 1000);
  const p = a.current;
  $("playerName").textContent = p.name;
  $("playstyle").textContent = p.playstyle || "Prime";
  $("position").textContent = p.position;
  $("rating").textContent = p.rating;
  $("phase").textContent = ({GK:"GOALKEEPER PHASE",DEF:"DEFENDER PHASE",MID:"MIDFIELD PHASE",ATT:"ATTACKER PHASE"})[p.phase];
  $("playerStartBid").textContent = `STARTS AT ${p.startingBid} CR`;
  $("bidAmount").textContent = a.bid;
  $("bidder").textContent = a.bidderId ? `${state.managers.find(m=>m.id===a.bidderId)?.name || "Manager"} leads` : "No bids yet";
  $("timer").textContent = a.secondsLeft;
  $("playerProgress").style.width = `${Math.min(100, a.number / Math.max(1,a.total) * 100)}%`;
  $("playerProgress").parentElement.setAttribute("aria-label", `Player ${a.number} of ${a.total}`);
  const k = ({GK:"gk",DEF:"def",MID:"mid",ATT:"att"})[p.phase];
  const canBid = me && me.slots?.[k] > 0 && me.budget > a.bid;
  document.querySelectorAll(".bid").forEach(b => b.disabled = !canBid);
  $("passButton").disabled = !me || !canBid;
  $("skipCount").textContent = me ? `${Math.max(0,2-(me.skips?.[p.phase]||0))} free · then 1 CR` : "";
  $("auctionManagers").replaceChildren();
  state.managers.forEach(m => {
    const li = document.createElement("li"); li.className="manager-row";
    li.innerHTML='<span class="avatar"></span><div><strong></strong><br><small></small></div><span class="money"></span>';
    li.querySelector(".avatar").textContent=m.name[0].toUpperCase();
    li.querySelector("strong").textContent=m.name+(m.id===managerId?" · YOU":"");
    li.querySelector("small").textContent=`${m.formation} · ${m.squad.length}/11`;
    li.querySelector(".money").textContent=`${m.budget} CR`;
    $("auctionManagers").append(li);
  });
  if (me) {
    $("squadCount").textContent = `${me.squad.length} / 11`;
    $("squadList").replaceChildren();
    me.squad.forEach(player => {
      const li=document.createElement("li"); li.innerHTML="<span></span><small></small>";
      li.firstChild.textContent=`${player.name} · ${player.position}`;
      li.lastChild.textContent=`${player.rating} OVR · ${player.autoFilled?"AUTO":player.price+" CR"}`;
      $("squadList").append(li);
    });
    const slots = me.slots;
    $("slotCount").innerHTML = [["GK",slots.gk],["DEF",slots.def],["MID",slots.mid],["ATT",slots.att]].map(([n,v])=>`<span class="slot-chip">${n} <b>${v}</b> open</span>`).join("");
  }
}
function renderTactics(state, me) {
  $("tacticGrid").replaceChildren();
  tactics.forEach(([name,desc]) => {
    const b=document.createElement("button"); b.type="button"; b.className="tactic-choice"+((me?.tactic===name||chosenTactic===name)?" selected":"");
    b.innerHTML="<strong></strong><small></small>"; b.querySelector("strong").textContent=name;b.querySelector("small").textContent=desc;
    b.onclick=()=>{chosenTactic=name;socket.emit("tactic",{tactic:name});}; $("tacticGrid").append(b);
  });
  $("readyButton").disabled = !me?.tactic || !!me?.ready;
  $("readyStatus").textContent = me?.ready ? "You’re ready. Waiting for the rest of the room." : "Everyone must ready up before the tournament begins.";
  $("tacticManagers").replaceChildren();
  state.managers.forEach(m=>{const li=document.createElement("li");li.className="manager-row";li.innerHTML='<span class="avatar"></span><div><strong></strong><br><small></small></div><span class="money"></span>';li.querySelector(".avatar").textContent=m.name[0].toUpperCase();li.querySelector("strong").textContent=m.name;li.querySelector("small").textContent=m.tactic||"Choosing tactic";li.querySelector(".money").textContent=m.ready?"READY":"—";$("tacticManagers").append(li);});
}
function renderResults(r) {
  $("champion").textContent = r.champion ? `${r.champion} are champions.` : "Tournament complete";
  $("runnerUp").textContent = r.runnerUp ? `Runner-up: ${r.runnerUp}` : "";
  $("standings").innerHTML='<div class="table-row head"><span>MANAGER</span><span>P</span><span>W</span><span>D</span><span>PTS</span></div>';
  r.standings.forEach((m,i)=>{const row=document.createElement("div");row.className="table-row";row.innerHTML="<strong></strong><span></span><span></span><span></span><b></b>";row.children[0].textContent=`${i+1}. ${m.name}`;row.children[1].textContent=m.played;row.children[2].textContent=m.won;row.children[3].textContent=m.drawn;row.children[4].textContent=m.points;$("standings").append(row);});
  $("totals").innerHTML=[["goals","Goals"],["assists","Assists"],["yellowCards","Yellow cards"],["redCards","Red cards"]].map(([k,n])=>`<div class="total"><strong>${r.totals[k]}</strong><span>${n}</span></div>`).join("");
  $("matches").replaceChildren();
  [...r.league.map(m=>({...m,stage:"League"})),...r.knockouts].forEach(m=>{const div=document.createElement("div");div.className="match";div.innerHTML="<strong></strong><small></small>";div.firstChild.textContent=`${m.home} ${m.homeGoals} – ${m.awayGoals} ${m.away}`;div.lastChild.textContent=`${m.stage} · ${m.events.map(e=>e.minute+"' "+e.player+" ("+e.type+")").join(" · ") || "No recorded events"}`;$("matches").append(div);});
}
function submitRoom(event, type) {
  event.preventDefault(); const form=event.currentTarget; const values=Object.fromEntries(new FormData(form));
  myName=values.name.trim();
  socket.emit(type,{name:myName,code:values.code},response=>{
    if(response?.error){$("entryNotice").textContent=response.error;return;}
    roomCode=response.code;managerId=response.managerId;
    sessionStorage.setItem("efoot-session",JSON.stringify({code:roomCode,managerId}));
    $("entry").hidden=true;$("room").hidden=false;
    history.replaceState(null,"",`?room=${roomCode}`);
  });
}
$("createForm").addEventListener("submit",e=>submitRoom(e,"create"));
$("joinForm").addEventListener("submit",e=>submitRoom(e,"join"));
$("formationStart").addEventListener("click",()=>socket.emit("start-formations"));
$("auctionStart").addEventListener("click",()=>socket.emit("start-auction"));
document.querySelectorAll("[data-increment]").forEach(b=>b.addEventListener("click",()=>socket.emit("bid",{increment:Number(b.dataset.increment)})));
$("passButton").addEventListener("click",()=>socket.emit("pass"));
$("readyButton").addEventListener("click",()=>socket.emit("ready"));
$("copyInvite").addEventListener("click",async()=>{const url=`${location.origin}/?room=${roomCode}`;try{await navigator.clipboard.writeText(url);$("copyInvite").textContent="Copied";}catch{$("copyInvite").textContent=url;}});

