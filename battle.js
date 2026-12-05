// ⚔️ 1:1 한자 배틀 (PeerJS로 두 기기를 직접 연결, 방장이 게임을 진행)
(() => {
  "use strict";
  const H = window.HANMUN;
  const $ = s => document.querySelector(s);
  const esc = H.esc;
  const shuffle = H.shuffle;

  const AVATARS = ["🐯", "🐉", "🐼", "🦊", "🐢", "🦅", "🐲", "🦁"];
  const SKILLS = [
    { id: "power", key: "1", icon: "💥", name: "강타", cost: 2, desc: "다음 공격 2배" },
    { id: "ink", key: "2", icon: "🖌️", name: "먹물", cost: 2, desc: "상대 화면 4초 가리기" },
    { id: "shield", key: "3", icon: "🛡️", name: "방패", cost: 3, desc: "다음 공격 1번 막기" },
    { id: "heal", key: "4", icon: "🍵", name: "회복", cost: 3, desc: "HP 20 회복" },
  ];
  const MAX_ENERGY = 6;
  const PREFIX = "hanmun-btl-";

  const store = {
    get(k, d) { try { const v = localStorage.getItem("hanmun_" + k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem("hanmun_" + k, JSON.stringify(v)); } catch {} }
  };

  // ───────── 정답 판정 ─────────
  const JONG_L = 8; // 종성 ㄹ
  function stem(w) {
    if (w.length > 1 && w.endsWith("다")) w = w.slice(0, -1);
    if (w.length > 1 && w.endsWith("을")) w = w.slice(0, -1);
    const c = w.charCodeAt(w.length - 1) - 0xac00;
    if (c >= 0 && c < 11172 && c % 28 === JONG_L) w = w.slice(0, -1) + String.fromCharCode(0xac00 + c - JONG_L);
    return w;
  }
  function parseHun(hun) {
    const huns = [], eums = [];
    hun.split("/").forEach(alt => {
      const t = alt.trim().split(/\s+/);
      const e = t.pop(), h = t.join("");
      e.replace(/[()]/g, " ").split(" ").filter(Boolean).forEach(x => eums.push(x));
      const m = h.match(/^(.*?)\((.*?)\)(.*)$/);
      if (m) { huns.push(m[1] + m[3], m[2] + m[3]); } else huns.push(h);
    });
    return { huns: huns.filter(Boolean), eums };
  }
  const norm = s => s.replace(/[\s.,:!?'"“”‘’·]/g, "");
  function checkAnswer(round, input, mode) {
    if (!norm(input)) return false;
    const s = norm(input);
    if (round.kind === "char") {
      const { huns, eums } = parseHun(round.hun);
      const s = norm(input.replace(/\(.*?\)/g, ""));
      if (mode === "eum") return eums.includes(s) || (s.length > 1 && eums.includes(s.slice(-1)));
      if (s.length < 2) return false;
      const e = s.slice(-1), h = s.slice(0, -1);
      return eums.includes(e) && huns.some(x => x === h || stem(x) === stem(h));
    }
    const it = ITEMS.find(i => i.id === round.itemId);
    return [it.reading, H.readOf(it), "자왈" + it.reading, "자왈" + H.readOf(it)].map(norm).flatMap(x => [x, x.replace(/^자왈/, "")]).includes(s);
  }
  window.HANMUN_CHECK = { checkAnswer, parseHun, stem }; // 테스트용

  // ───────── 소리 ─────────
  let muted = store.get("btlMute", false), actx = null;
  function beep(freqs, dur = 0.12, type = "sine", vol = 0.15) {
    if (muted) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      freqs.forEach((f, i) => {
        const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * dur;
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur);
      });
    } catch {}
  }
  const SFX = {
    hit: () => beep([180, 110], 0.09, "square", 0.12),
    hurt: () => beep([140, 70], 0.12, "sawtooth", 0.12),
    ok: () => beep([660, 990], 0.08),
    wrong: () => beep([200], 0.18, "square", 0.08),
    skill: () => beep([400, 600, 800], 0.06, "triangle"),
    tick: () => beep([880], 0.05, "sine", 0.08),
    win: () => beep([523, 659, 784, 1046], 0.14, "triangle"),
    lose: () => beep([392, 330, 262], 0.2, "triangle"),
  };

  // ───────── 연결 ─────────
  let peer = null, conn = null, role = null; // role: "host" | "guest"
  const isLocal = location.hash === "#local"; // 같은 브라우저 두 탭 테스트용
  let bc = null;

  function lobbyMsg(t, bad) { const m = $("#bLobbyMsg"); m.textContent = t; m.className = "lobby-msg" + (bad ? " bad" : ""); }

  function sendRaw(obj) {
    if (isLocal) { bc && bc.postMessage({ from: role, data: obj }); return; }
    if (conn && conn.open) conn.send(obj);
  }
  function setupConn(c) {
    conn = c;
    c.on("data", d => onData(d));
    c.on("close", () => onDisconnect());
    c.on("error", () => onDisconnect());
  }

  function createRoom() {
    if (!saveProfile()) return;
    role = "host";
    const code = String(1000 + Math.floor(Math.random() * 9000));
    lobbyMsg("방을 만드는 중…");
    if (isLocal) {
      bc = new BroadcastChannel(PREFIX + code);
      bc.onmessage = e => { if (e.data.from !== role) onData(e.data.data); };
      openRoom(code); return;
    }
    if (!window.Peer) return lobbyMsg("연결 도구를 불러오지 못했어요. 새로고침해 보세요.", true);
    peer = new Peer(PREFIX + code);
    peer.on("open", () => openRoom(code));
    peer.on("connection", c => {
      if (conn && conn.open) { c.on("open", () => { c.send({ t: "full" }); setTimeout(() => c.close(), 300); }); return; }
      setupConn(c);
    });
    peer.on("error", e => {
      if (e.type === "unavailable-id") { peer.destroy(); createRoom(); return; }
      lobbyMsg("연결 오류: " + (e.type || e) + " · 인터넷 연결을 확인해 주세요.", true);
    });
  }

  function joinRoom() {
    if (!saveProfile()) return;
    const code = $("#bCode").value.trim();
    if (!/^\d{4}$/.test(code)) return lobbyMsg("코드 4자리를 입력해 주세요.", true);
    role = "guest";
    lobbyMsg("연결하는 중…");
    if (isLocal) {
      bc = new BroadcastChannel(PREFIX + code);
      bc.onmessage = e => { if (e.data.from !== role) onData(e.data.data); };
      sendRaw({ t: "hello", p: me() });
      return;
    }
    if (!window.Peer) return lobbyMsg("연결 도구를 불러오지 못했어요. 새로고침해 보세요.", true);
    peer = new Peer();
    peer.on("open", () => {
      const c = peer.connect(PREFIX + code, { reliable: true });
      setupConn(c);
      c.on("open", () => sendRaw({ t: "hello", p: me() }));
      setTimeout(() => { if (!G) lobbyMsg("방을 찾지 못했어요. 코드를 다시 확인해 주세요.", true); }, 8000);
    });
    peer.on("error", e => {
      lobbyMsg(e.type === "peer-unavailable" ? "그 코드의 방이 없어요. 코드를 다시 확인해 주세요." : "연결 오류: " + (e.type || e), true);
      cleanup(false);
    });
  }

  function cleanup(toLobby = true) {
    clearTimeout(hostTimer); clearTimeout(nextTimer);
    try { conn && conn.close(); } catch {}
    try { peer && peer.destroy(); } catch {}
    try { bc && bc.close(); } catch {}
    peer = conn = bc = null; G = null; role = null; lastRoundId = null;
    if (toLobby) showView("lobby");
  }
  function onDisconnect() {
    if (!G) return;
    const wasPlaying = G.phase === "play" || G.phase === "countdown";
    if (role === "host" && G.phase === "room") {
      G.players.guest = null; renderRoom(); broadcast(); return;
    }
    cleanup();
    lobbyMsg(wasPlaying ? "상대와 연결이 끊겼어요." : "방이 닫혔어요.", true);
  }

  // ───────── 프로필 ─────────
  let avatar = store.get("btlAvatar", AVATARS[0]);
  $("#bName").value = store.get("btlName", "");
  function renderAvatars() {
    $("#bAvatars").innerHTML = AVATARS.map(a => `<button class="av ${a === avatar ? "on" : ""}" data-a="${a}">${a}</button>`).join("");
  }
  $("#bAvatars").addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (b) { avatar = b.dataset.a; store.set("btlAvatar", avatar); renderAvatars(); } });
  function saveProfile() {
    const n = $("#bName").value.trim();
    if (!n) { lobbyMsg("닉네임을 입력해 주세요.", true); $("#bName").focus(); return false; }
    store.set("btlName", n); return true;
  }
  const me = () => ({ name: $("#bName").value.trim().slice(0, 8), avatar });

  // ───────── 게임 상태 (방장이 관리) ─────────
  let G = null;
  let hostTimer = null, nextTimer = null, charDeck = [], idiomDeck = [];
  const other = r => r === "host" ? "guest" : "host";

  function newPlayer(p, maxHp) {
    return { ...p, hp: maxHp, maxHp, energy: 0, combo: 0, shield: false, power: false,
      stats: { correct: 0, wrong: 0, totalMs: 0, maxCombo: 0, dmg: 0 } };
  }
  function openRoom(code) {
    G = {
      code, phase: "room",
      settings: { mode: "full", hp: 150, idiom: true },
      players: { host: newPlayer(me(), 150), guest: null },
      round: null, log: [], rematch: {},
    };
    showView("room"); renderRoom();
  }
  function broadcast() { if (role === "host") { sendRaw({ t: "state", s: G }); render(); } }
  function emit(fx) { if (role === "host") { sendRaw({ t: "fx", fx }); playFx(fx); } }

  function hostHandle(from, m) {
    if (!G) return;
    const p = G.players[from];
    switch (m.t) {
      case "hello":
        if (G.players.guest && G.phase !== "room") return;
        G.players.guest = newPlayer(m.p, G.settings.hp);
        renderRoom(); broadcast(); SFX.ok(); break;
      case "answer": {
        const r = G.round;
        if (G.phase !== "play" || !r || r.id !== m.rid || r.resolved) return;
        resolveHit(from, m.ms); break;
      }
      case "miss":
        if (G.phase !== "play" || !p) return;
        p.stats.wrong++; p.combo = 0; broadcast(); break;
      case "skill": useSkillHost(from, m.s); break;
      case "typing": if (from === "guest") playFx({ kind: "typing", who: "guest" }); break;
      case "rematch":
        if (G.phase !== "end") return;
        G.rematch[from] = true; broadcast();
        if (G.rematch.host && G.rematch.guest) startGame();
        break;
      case "quit":
        if (G.phase !== "play") return;
        endGame(other(from), true); break;
    }
  }

  function startGame() {
    clearTimeout(hostTimer); clearTimeout(nextTimer);
    const hp = G.settings.hp;
    G.players.host = newPlayer({ name: G.players.host.name, avatar: G.players.host.avatar }, hp);
    G.players.guest = newPlayer({ name: G.players.guest.name, avatar: G.players.guest.avatar }, hp);
    G.log = []; G.rematch = {}; G.round = null; G.winner = null; G.forfeit = false;
    charDeck = []; idiomDeck = [];
    G.phase = "countdown"; broadcast(); emit({ kind: "countdown" });
    nextTimer = setTimeout(() => { G.phase = "play"; nextRound(); }, 3300);
  }

  function nextRound() {
    if (!G || G.phase !== "play") return;
    const items = H.filtered();
    const chars = H.charList();
    const useIdiom = G.settings.idiom && items.length && Math.random() < 0.22 && (G.round ? G.round.kind === "char" : false);
    let round;
    if (useIdiom) {
      if (!idiomDeck.length) idiomDeck = shuffle(items);
      const it = idiomDeck.pop();
      const len = it.hanja.replace(/\s/g, "").length;
      round = { kind: "idiom", itemId: it.id, text: H.show(it), answer: H.readOf(it), len, dur: len > 5 ? 32000 : 20000 };
    } else {
      if (!charDeck.length) charDeck = shuffle(chars);
      const c = charDeck.pop();
      round = { kind: "char", h: c.h, hun: c.hun, answer: c.hun, used: c.items.map(i => i.hanja.split(" ")[0]).slice(0, 3), dur: 15000 };
    }
    round.id = (G.round ? G.round.id : 0) + 1;
    round.resolved = false;
    G.round = round;
    broadcast();
    hostTimer = setTimeout(() => {
      if (!G || G.round !== round || round.resolved) return;
      round.resolved = true; round.winner = null;
      G.players.host.combo = G.players.guest.combo = 0;
      G.log.unshift({ q: round.kind === "char" ? round.h : round.text, a: round.answer, who: null });
      broadcast(); emit({ kind: "timeout", rid: round.id });
      nextTimer = setTimeout(nextRound, 2200);
    }, round.dur);
  }

  function resolveHit(from, ms) {
    const r = G.round, p = G.players[from], o = G.players[other(from)];
    r.resolved = true; r.winner = from;
    clearTimeout(hostTimer);
    p.combo++; o.combo = 0;
    p.stats.correct++; p.stats.totalMs += ms; p.stats.maxCombo = Math.max(p.stats.maxCombo, p.combo);
    let base = r.kind === "char" ? 10 : Math.min(30, 16 + 2 * Math.max(0, r.len - 4));
    const speed = Math.max(0, Math.round(8 - ms / 1000 * 1.2));
    const mult = Math.min(1.6, 1 + 0.15 * (p.combo - 1));
    let dmg = Math.round((base + speed) * mult);
    const powered = p.power; if (powered) { dmg *= 2; p.power = false; }
    const crit = Math.random() < 0.12; if (crit) dmg = Math.round(dmg * 1.5);
    let blocked = false;
    if (o.shield) { blocked = true; o.shield = false; dmg = 0; }
    o.hp = Math.max(0, o.hp - dmg);
    p.stats.dmg += dmg;
    p.energy = Math.min(MAX_ENERGY, p.energy + (r.kind === "idiom" ? 2 : 1));
    G.log.unshift({ q: r.kind === "char" ? r.h : r.text, a: r.answer, who: from, dmg, blocked, crit });
    broadcast();
    emit({ kind: "hit", by: from, dmg, crit, blocked, powered, combo: p.combo, ms, rid: r.id });
    if (o.hp <= 0) nextTimer = setTimeout(() => endGame(from), 1400);
    else nextTimer = setTimeout(nextRound, 1700);
  }

  function useSkillHost(from, sid) {
    if (!G || G.phase !== "play") return;
    const p = G.players[from], s = SKILLS.find(x => x.id === sid);
    if (!s || p.energy < s.cost) return;
    if (sid === "power" && p.power) return;
    if (sid === "shield" && p.shield) return;
    if (sid === "heal" && p.hp >= p.maxHp) return;
    p.energy -= s.cost;
    if (sid === "power") p.power = true;
    if (sid === "shield") p.shield = true;
    if (sid === "heal") p.hp = Math.min(p.maxHp, p.hp + 20);
    broadcast();
    emit({ kind: "skill", by: from, s: sid });
  }

  function endGame(winner, forfeit = false) {
    clearTimeout(hostTimer); clearTimeout(nextTimer);
    G.phase = "end"; G.winner = winner; G.forfeit = forfeit; G.rematch = {};
    broadcast(); emit({ kind: "end" });
  }

  // ───────── 메시지 수신 ─────────
  function onData(d) {
    if (!d || !d.t) return;
    if (role === "host") return hostHandle("guest", d);
    // 참가자
    if (d.t === "full") { lobbyMsg("이미 두 명이 있는 방이에요.", true); cleanup(false); return; }
    if (d.t === "state") {
      const first = !G;
      G = d.s;
      if (first) lobbyMsg("");
      render(); return;
    }
    if (d.t === "fx") playFx(d.fx);
  }
  function act(m) { // 내 행동을 방장에게
    if (role === "host") hostHandle("host", m); else sendRaw(m);
  }

  // ───────── 화면 ─────────
  function showView(v) {
    ["lobby", "room", "game", "end"].forEach(x => $("#b" + x[0].toUpperCase() + x.slice(1)).classList.toggle("hidden", x !== v));
  }
  function rangeText() {
    const st = H.state;
    const ls = [...st.lessons].sort().map(n => n + "과").join("·");
    return `${ls} / ${[...st.srcs].join("+")}`;
  }
  function renderRoom() {
    if (!G) return;
    $("#bRoomCode").textContent = G.code;
    const P = G.players;
    const slot = (p, label) => p
      ? `<div class="rp"><span class="rav">${esc(p.avatar)}</span><b>${esc(p.name)}</b><small>${label}</small></div>`
      : `<div class="rp empty"><span class="rav">⏳</span><b>기다리는 중…</b><small>코드 <b>${esc(G.code)}</b>를 알려 주세요</small></div>`;
    $("#bRoomPlayers").innerHTML = slot(P.host, "방장") + `<div class="vs small">VS</div>` + slot(P.guest, "도전자");
    const s = G.settings, host = role === "host";
    const dis = host ? "" : "disabled";
    $("#bSettings").innerHTML = `
      <label>문제 방식
        <select data-set="mode" ${dis}>
          <option value="full" ${s.mode === "full" ? "selected" : ""}>훈음 모두 쓰기 (예: 배울 학)</option>
          <option value="eum" ${s.mode === "eum" ? "selected" : ""}>음만 쓰기 (쉬움, 예: 학)</option>
        </select></label>
      <label>체력
        <select data-set="hp" ${dis}>
          ${[80, 100, 150, 200].map(v => `<option value="${v}" ${s.hp === v ? "selected" : ""}>${v}</option>`).join("")}
        </select></label>
      <label class="switch"><input type="checkbox" data-set="idiom" ${s.idiom ? "checked" : ""} ${dis}> 🏯 성어 라운드</label>
      <div class="muted" style="width:100%">출제 범위: ${host ? esc(rangeText()) + " <small>(위쪽 단원 버튼으로 바꿀 수 있어요)</small>" : "방장이 정해요"}</div>`;
    $("#bStart").classList.toggle("hidden", !host);
    $("#bStart").disabled = !P.guest;
    $("#bRoomMsg").textContent = host ? (P.guest ? "준비 완료! 게임을 시작하세요." : "친구가 들어오면 시작할 수 있어요.") : "방장이 시작하기를 기다리는 중…";
  }
  $("#bSettings").addEventListener("change", e => {
    const k = e.target.dataset.set; if (!k || role !== "host") return;
    G.settings[k] = k === "idiom" ? e.target.checked : k === "hp" ? +e.target.value : e.target.value;
    if (k === "hp") { G.players.host.hp = G.players.host.maxHp = G.settings.hp; if (G.players.guest) G.players.guest.hp = G.players.guest.maxHp = G.settings.hp; }
    broadcast();
  });

  let lastRoundId = null, roundStart = 0, locked = false, answeredRound = null, rafId = null, hintShown = 0;

  function fighterHTML(p, mine) {
    const pct = Math.max(0, p.hp / p.maxHp * 100);
    const col = pct > 50 ? "var(--green)" : pct > 25 ? "var(--gold)" : "var(--red)";
    return `<div class="fav">${esc(p.avatar)}</div>
      <div class="finfo">
        <div class="fname">${esc(p.name)} ${mine ? "<small>(나)</small>" : ""}<span class="typing" id="${mine ? "tyMe" : "tyOp"}">✍️</span></div>
        <div class="hpbar"><div style="width:${pct}%;background:${col}"></div><span>${p.hp} / ${p.maxHp}</span></div>
        <div class="fmeta">
          <span class="energy">${Array.from({ length: MAX_ENERGY }, (_, i) => `<i class="${i < p.energy ? "on" : ""}"></i>`).join("")}</span>
          ${p.combo >= 2 ? `<span class="badge-c">🔥${p.combo}콤보</span>` : ""}
          ${p.shield ? `<span class="badge-s">🛡️</span>` : ""}
          ${p.power ? `<span class="badge-p">💥</span>` : ""}
        </div>
      </div>`;
  }

  function render() {
    if (!G) return;
    if (G.phase === "room") { showView("room"); renderRoom(); return; }
    if (G.phase === "end") { showView("end"); renderEnd(); return; }
    showView("game");
    const my = G.players[role], op = G.players[other(role)];
    if (!my || !op) return;
    $("#fMe").innerHTML = fighterHTML(my, true);
    $("#fOp").innerHTML = fighterHTML(op, false);
    renderSkills(my);
    const r = G.round;
    if (G.phase === "countdown") lastRoundId = null;
    if (G.phase === "countdown" || !r) {
      $("#bQ").innerHTML = ""; $("#bHint").textContent = ""; $("#bRoundTag").textContent = "";
      $("#bAns").disabled = true;
    } else {
      if (r.id !== lastRoundId) newRoundLocal(r);
      if (r.resolved) {
        $("#bAns").disabled = true;
        $("#bHint").innerHTML = `정답: <b>${esc(r.answer)}</b>`;
        $("#bHint").className = "bhint reveal";
      }
    }
    $("#bLog").innerHTML = G.log.slice(0, 8).map(l => {
      const who = l.who ? G.players[l.who] : null;
      return `<div class="${l.who === role ? "mine" : l.who ? "theirs" : ""}"><span class="lq">${esc(l.q)}</span> <b>${esc(l.a)}</b>
        <span class="lw">${who ? `${esc(who.avatar)} ${esc(who.name)} ${l.blocked ? "🛡️막힘" : "-" + l.dmg}${l.crit ? " 치명타!" : ""}` : "⏰ 시간 초과"}</span></div>`;
    }).join("");
  }

  function newRoundLocal(r) {
    lastRoundId = r.id; roundStart = performance.now(); locked = false; answeredRound = null; hintShown = 0;
    const inp = $("#bAns");
    inp.disabled = false; inp.value = ""; inp.classList.remove("bad", "good");
    inp.placeholder = r.kind === "idiom" ? "독음 입력 후 Enter (예: 교학상장)" : G.settings.mode === "eum" ? "음 입력 후 Enter (예: 학)" : "훈음 입력 후 Enter (예: 배울 학)";
    setTimeout(() => inp.focus(), 30);
    $("#bHint").textContent = ""; $("#bHint").className = "bhint";
    if (r.kind === "char") {
      $("#bRoundTag").innerHTML = `라운드 ${r.id} · ${G.settings.mode === "eum" ? "음 쓰기" : "훈음 쓰기"}`;
      $("#bQ").innerHTML = `<div class="bchar pop">${esc(r.h)}</div>`;
    } else {
      $("#bRoundTag").innerHTML = `라운드 ${r.id} · <b class="gold">🏯 성어 라운드! 독음 쓰기</b>`;
      $("#bQ").innerHTML = `<div class="bidiom pop ${r.len > 5 ? "long" : ""}">${esc(r.text)}</div>`;
      flashBanner("🏯 성어 라운드!", "gold");
    }
    cancelAnimationFrame(rafId);
    const tick = () => {
      if (!G || !G.round || G.round.id !== r.id) return;
      const el = performance.now() - roundStart, left = Math.max(0, 1 - el / r.dur);
      $("#bTimer").style.width = (left * 100) + "%";
      $("#bTimer").style.background = left < 0.25 ? "var(--red)" : left < 0.5 ? "var(--gold)" : "var(--green)";
      if (!G.round.resolved) {
        if (hintShown < 1 && el > r.dur * 0.45) { hintShown = 1; showHint(r, 1); }
        if (hintShown < 2 && el > r.dur * 0.72) { hintShown = 2; showHint(r, 2); }
      }
      if (left > 0 && !G.round.resolved) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }
  function showHint(r, lv) {
    let t;
    if (r.kind === "char") {
      const { huns, eums } = parseHun(r.hun);
      if (G.settings.mode === "eum") t = lv === 1 ? `힌트: 뜻은 '${huns[0]}'` : `힌트: 쓰인 곳 ${r.used.join(", ")}`;
      else t = lv === 1 ? `힌트: 쓰인 곳 ${r.used.join(", ")}` : `힌트: 음은 '${eums[0]}'`;
    } else {
      const a = r.answer.replace(/\s/g, "");
      t = lv === 1 ? `힌트: '${a.slice(0, 1)}…'로 시작` : `힌트: '${a.slice(0, 2)}…'`;
    }
    $("#bHint").textContent = "💡 " + t;
  }

  function renderSkills(my) {
    $("#bSkills").innerHTML = SKILLS.map(s => {
      const can = my.energy >= s.cost && G.phase === "play" && !(s.id === "power" && my.power) && !(s.id === "shield" && my.shield) && !(s.id === "heal" && my.hp >= my.maxHp);
      return `<button class="skill ${can ? "ready" : ""}" data-s="${s.id}" ${can ? "" : "disabled"} title="${s.desc}">
        <span class="sk-key">${s.key}</span><span class="sk-ic">${s.icon}</span><b>${s.name}</b><small>⚡${s.cost} · ${s.desc}</small></button>`;
    }).join("");
  }
  $("#bSkills").addEventListener("click", e => { const b = e.target.closest("[data-s]"); if (b && !b.disabled) useSkill(b.dataset.s); });
  function useSkill(sid) {
    if (!G || G.phase !== "play") return;
    const my = G.players[role], s = SKILLS.find(x => x.id === sid);
    if (my.energy < s.cost) { SFX.wrong(); return; }
    act({ t: "skill", s: sid });
    $("#bAns").focus();
  }

  // 입력
  let enterPending = false, lastTyping = 0;
  const inp = $("#bAns");
  inp.addEventListener("keydown", e => {
    if (/^[1-4]$/.test(e.key)) { e.preventDefault(); useSkill(SKILLS[+e.key - 1].id); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (enterPending) return;
    enterPending = true;
    setTimeout(() => { enterPending = false; submit(); }, 20); // 한글 조합 마무리 기다리기
  });
  inp.addEventListener("input", () => {
    const now = Date.now();
    if (G && G.phase === "play" && now - lastTyping > 500) { lastTyping = now; if (role === "guest") sendRaw({ t: "typing" }); else sendRaw({ t: "fx", fx: { kind: "typing", who: "host" } }); }
  });
  function submit() {
    if (!G || G.phase !== "play" || !G.round || G.round.resolved || locked || answeredRound === G.round.id) return;
    const v = inp.value;
    if (!norm(v)) return;
    if (checkAnswer(G.round, v, G.settings.mode)) {
      answeredRound = G.round.id;
      inp.classList.add("good"); inp.disabled = true;
      act({ t: "answer", rid: G.round.id, ms: Math.round(performance.now() - roundStart) });
    } else {
      SFX.wrong();
      locked = true; inp.classList.add("bad");
      $("#bStage").classList.remove("shake"); void $("#bStage").offsetWidth; $("#bStage").classList.add("shake");
      act({ t: "miss" });
      setTimeout(() => { locked = false; inp.classList.remove("bad"); inp.select(); }, 800);
    }
  }

  // 효과
  function flashBanner(text, cls = "") {
    const b = $("#bBanner");
    b.className = "bbanner"; b.textContent = text; void b.offsetWidth; b.className = "bbanner show " + cls;
  }
  function floatDmg(target, text, cls) {
    const el = document.createElement("div");
    el.className = "dmg " + cls; el.textContent = text;
    target.appendChild(el); setTimeout(() => el.remove(), 1200);
  }
  function playFx(fx) {
    if (!G) return;
    const mine = fx.by === role;
    const youEl = $("#fMe"), opEl = $("#fOp");
    switch (fx.kind) {
      case "countdown": {
        showView("game"); render();
        let n = 3; const c = $("#bCount");
        const step = () => {
          c.className = "bcount show"; c.textContent = n > 0 ? n : "시작!";
          n > 0 ? SFX.tick() : SFX.ok();
          if (n-- > 0) setTimeout(step, 800); else setTimeout(() => c.className = "bcount", 700);
        };
        step(); break;
      }
      case "hit": {
        const target = mine ? opEl : youEl;
        if (fx.blocked) { floatDmg(target, "🛡️ 막음!", "block"); flashBanner(mine ? "방패에 막혔어요!" : "🛡️ 방패로 막았어요!", "blue"); SFX.skill(); break; }
        floatDmg(target, `-${fx.dmg}${fx.crit ? "!" : ""}`, fx.crit ? "crit" : "");
        target.classList.remove("hurt"); void target.offsetWidth; target.classList.add("hurt");
        const parts = [];
        if (fx.crit) parts.push("💢 치명타!");
        if (fx.powered) parts.push("💥 강타!");
        if (fx.combo >= 2) parts.push(`🔥 ${fx.combo}콤보`);
        const sec = (fx.ms / 1000).toFixed(1) + "초";
        flashBanner(mine ? `⚔️ 공격 성공! ${sec} ${parts.join(" ")}` : `💦 공격당했어요! ${parts.join(" ")}`, mine ? "green" : "red");
        if (mine) { SFX.ok(); SFX.hit(); } else { SFX.hurt(); document.body.classList.remove("redflash"); void document.body.offsetWidth; document.body.classList.add("redflash"); }
        break;
      }
      case "timeout": flashBanner("⏰ 시간 초과!", ""); SFX.wrong(); break;
      case "skill": {
        const s = SKILLS.find(x => x.id === fx.s);
        SFX.skill();
        if (fx.s === "ink") {
          if (!mine) {
            const ink = $("#bInk"); ink.className = "ink"; void ink.offsetWidth; ink.className = "ink show";
            ink.innerHTML = Array.from({ length: 7 }, () => `<i style="left:${Math.random() * 80}%;top:${Math.random() * 70}%;width:${60 + Math.random() * 90}px;height:${60 + Math.random() * 90}px"></i>`).join("");
            setTimeout(() => ink.className = "ink", 4000);
            flashBanner("🖌️ 먹물 공격을 받았어요!", "red");
          } else flashBanner("🖌️ 상대에게 먹물을 뿌렸어요!", "green");
        } else {
          const who = G.players[fx.by];
          floatDmg(mine ? youEl : opEl, `${s.icon} ${s.name}`, "skillf");
          if (!mine) flashBanner(`${who.name}: ${s.icon} ${s.name}!`, "");
        }
        break;
      }
      case "typing": {
        if (fx.who === role) break;
        const t = $("#tyOp"); if (!t) break;
        t.classList.add("on"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 900);
        break;
      }
      case "end": {
        const won = G.winner === role;
        won ? SFX.win() : SFX.lose(); break;
      }
    }
  }

  function renderEnd() {
    const won = G.winner === role;
    const my = G.players[role], op = G.players[other(role)];
    const stat = p => {
      const avg = p.stats.correct ? (p.stats.totalMs / p.stats.correct / 1000).toFixed(1) + "초" : "-";
      return `<div class="es"><div class="fav">${esc(p.avatar)}</div><b>${esc(p.name)}</b>
        <ul><li>맞힘 <b>${p.stats.correct}</b></li><li>틀림 <b>${p.stats.wrong}</b></li><li>평균 속도 <b>${avg}</b></li><li>최대 콤보 <b>${p.stats.maxCombo}</b></li><li>준 피해 <b>${p.stats.dmg}</b></li></ul></div>`;
    };
    const iWant = G.rematch[role], theyWant = G.rematch[other(role)];
    $("#bEnd").innerHTML = `
      <div class="end-banner ${won ? "win" : "lose"}">${won ? "🏆 승리!" : "😵 패배…"}</div>
      <p style="text-align:center" class="muted">${G.forfeit ? (won ? "상대가 기권했어요." : "기권했어요.") : won ? "멋져요! 한자 실력이 빛났어요." : "다음엔 이길 수 있어요! 아래 한자를 복습해 봐요."}</p>
      <div class="end-stats">${stat(my)}${stat(op)}</div>
      <h3>이번 판에 나온 문제</h3>
      <div class="blog end">${G.log.slice().reverse().map(l => `<div class="${l.who === role ? "mine" : l.who ? "theirs" : ""}"><span class="lq">${esc(l.q)}</span> <b>${esc(l.a)}</b>
        <span class="lw">${l.who ? (l.who === role ? "내가 맞힘" : "상대가 맞힘") : "아무도 못 맞힘"}</span></div>`).join("") || "<p class='muted'>없음</p>"}</div>
      <div class="qfoot">
        <button class="ghost red" id="bEndLeave">나가기</button>
        <button class="primary" id="bRematch" ${iWant ? "disabled" : ""}>${iWant ? (theyWant ? "시작 중…" : "상대를 기다리는 중…") : theyWant ? "🔥 상대가 재대결을 원해요! 다시 하기" : "다시 하기"}</button>
      </div>`;
    $("#bEndLeave").onclick = () => { cleanup(); lobbyMsg(""); };
    $("#bRematch").onclick = () => act({ t: "rematch" });
  }

  // 버튼
  $("#bCreate").onclick = createRoom;
  $("#bJoin").onclick = joinRoom;
  $("#bCode").addEventListener("keydown", e => { if (e.key === "Enter") joinRoom(); });
  $("#bStart").onclick = () => { if (role === "host" && G && G.players.guest) startGame(); };
  $("#bLeave").onclick = () => { cleanup(); lobbyMsg(""); };
  $("#bQuit").onclick = () => { if (confirm("기권할까요?")) act({ t: "quit" }); };
  const setMute = () => { $("#bMute").textContent = muted ? "🔇 소리 꺼짐" : "🔊 소리"; };
  $("#bMute").onclick = () => { muted = !muted; store.set("btlMute", muted); setMute(); };
  setMute();
  // 방장이 단원 범위를 바꾸면 대기실 표시 갱신
  document.querySelector(".filters").addEventListener("click", () => setTimeout(() => { if (G && G.phase === "room") renderRoom(); }, 0));
  window.addEventListener("beforeunload", () => { try { peer && peer.destroy(); } catch {} });

  renderAvatars();
})();
