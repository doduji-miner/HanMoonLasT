(() => {
  "use strict";

  // ───── 저장소 (localStorage, 실패해도 동작) ─────
  const store = {
    get(k, d) { try { const v = localStorage.getItem("hanmun_" + k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem("hanmun_" + k, JSON.stringify(v)); } catch {} }
  };

  // ───── 상태 ─────
  const state = {
    lessons: new Set(store.get("lessons", Object.keys(LESSONS).map(Number))),
    srcs: new Set(store.get("srcs", ["교과서", "학습지"])),
    wrong: store.get("wrong", {}),       // { id: count }
    known: new Set(store.get("known", [])),
  };

  // ───── 유틸 ─────
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = a => a[Math.random() * a.length | 0];
  const show = it => it.display || it.hanja;
  const readOf = it => it.readingFull || it.reading;
  const isLong = it => it.hanja.replace(/\s/g, "").length > 5;
  const hz = (it, extra = "") => `<div class="hanja ${isLong(it) ? "long" : ""} ${extra}">${esc(show(it))}</div>`;
  const byId = Object.fromEntries(ITEMS.map(i => [i.id, i]));

  const filtered = () => ITEMS.filter(i => state.lessons.has(i.lesson) && state.srcs.has(i.src));
  const saveWrong = () => { store.set("wrong", state.wrong); $("#wrongCount").textContent = Object.keys(state.wrong).length; };

  // ───── 필터 칩 ─────
  function renderChips() {
    const lc = $("#lessonChips");
    lc.innerHTML = `<button class="chip ${state.lessons.size === 5 ? "on" : ""}" data-l="all">전체</button>` +
      Object.entries(LESSONS).map(([n, t]) => `<button class="chip ${state.lessons.has(+n) ? "on" : ""}" data-l="${n}">${esc(t)}</button>`).join("");
    $("#srcChips").innerHTML = ["교과서", "학습지"].map(s =>
      `<button class="chip ${state.srcs.has(s) ? "on" : ""}" data-s="${s}">${s === "교과서" ? "📗 교과서 본문" : "📝 학습지 추가"}</button>`).join("");
  }
  $("#lessonChips").addEventListener("click", e => {
    const b = e.target.closest("[data-l]"); if (!b) return;
    if (b.dataset.l === "all") {
      state.lessons = new Set([12, 13, 14, 15, 16]);
    } else {
      const n = +b.dataset.l;
      if (state.lessons.size === 5) state.lessons = new Set([n]);
      else state.lessons.has(n) ? state.lessons.delete(n) : state.lessons.add(n);
      if (!state.lessons.size) state.lessons.add(n);
    }
    store.set("lessons", [...state.lessons]); refreshAll();
  });
  $("#srcChips").addEventListener("click", e => {
    const b = e.target.closest("[data-s]"); if (!b) return;
    const s = b.dataset.s;
    state.srcs.has(s) ? state.srcs.delete(s) : state.srcs.add(s);
    if (!state.srcs.size) state.srcs.add(s);
    store.set("srcs", [...state.srcs]); refreshAll();
  });

  // ───── 카드 HTML ─────
  function cardHTML(it, opts = {}) {
    const hun = it.chars.filter((c, i, a) => a.findIndex(x => x[0] === c[0] && x[1] === c[1]) === i)
      .map(([h, m]) => `<span><b>${esc(h)}</b>${esc(m)}</span>`).join("");
    return `<article class="card" data-id="${it.id}">
      <div class="tags">
        <span class="tag">${it.lesson}과</span>
        <span class="tag kind">${esc(it.kind)}</span>
        <span class="tag ${it.src === "학습지" ? "ws" : ""}">${esc(it.src)}</span>
        ${it.source ? `<span class="tag">${esc(it.source)}</span>` : ""}
        ${opts.wrong ? `<span class="tag kind">틀린 횟수 ${opts.wrong}</span>` : ""}
      </div>
      ${hz(it)}
      <div class="hideable">
        <div class="reading">${esc(readOf(it))}</div>
        <div class="hun">${hun}</div>
        ${it.proverb ? `<div class="field proverb"><span class="lbl">속담</span>${esc(it.proverb)}</div>` : ""}
        <div class="field"><span class="lbl">풀이</span>${esc(it.literal)}</div>
        <div class="field meaning"><span class="lbl">속뜻</span>${esc(it.meaning)}</div>
        ${it.origin ? `<div class="field origin"><span class="lbl">유래</span>${esc(it.origin)}</div>` : ""}
        ${it.tip ? `<div class="field tip"><span class="lbl">TIP</span>${esc(it.tip)}</div>` : ""}
        <div class="field ex">예) ${esc(it.example.replace("___", isLong(it) ? "‘" + readOf(it).replace(/\.$/, "") + "’" : it.reading))}</div>
      </div>
    </article>`;
  }

  // ───── 학습 탭 ─────
  function renderLearn() {
    const q = $("#search").value.trim().toLowerCase();
    let list = filtered();
    if (q) list = list.filter(it => [it.hanja, show(it), it.reading, readOf(it), it.literal, it.meaning, it.proverb || "", it.origin || "", it.chars.map(c => c.join("")).join("")]
      .join(" ").toLowerCase().replace(/\s/g, "").includes(q.replace(/\s/g, "")));
    const box = $("#cardList");
    box.classList.toggle("blur", $("#hideMode").checked);
    if (!list.length) { box.innerHTML = `<div class="empty">검색 결과가 없어요.</div>`; return; }
    let html = "", last = null;
    list.forEach(it => {
      if (it.lesson !== last) { html += `<div class="lesson-head">${esc(LESSONS[it.lesson])}</div>`; last = it.lesson; }
      html += cardHTML(it);
    });
    box.innerHTML = html;
  }
  $("#search").addEventListener("input", renderLearn);
  $("#hideMode").addEventListener("change", renderLearn);
  $("#cardList").addEventListener("click", e => {
    if (!$("#hideMode").checked) return;
    const c = e.target.closest(".card"); if (c) c.classList.toggle("revealed");
  });
  // 가리기 모드: 카드 단위로 revealed 적용
  const blurStyle = document.createElement("style");
  blurStyle.textContent = `.blur .card.revealed .hideable{filter:none}`;
  document.head.appendChild(blurStyle);

  // ───── 암기카드 ─────
  const flash = { deck: [], i: 0, onlyUnknown: false };
  function buildDeck(shuffleIt = false) {
    let d = filtered();
    if (flash.onlyUnknown) d = d.filter(it => !state.known.has(it.id));
    flash.deck = shuffleIt ? shuffle(d) : d;
    if (flash.i >= flash.deck.length) flash.i = 0;
  }
  function renderFlash() {
    const fc = $("#flashcard"); fc.classList.remove("flipped");
    const known = filtered().filter(it => state.known.has(it.id)).length;
    $("#flashKnown").textContent = `외움 ${known} / ${filtered().length}`;
    if (!flash.deck.length) {
      $("#flashPos").textContent = "0 / 0";
      $("#flashFront").innerHTML = `<p>${flash.onlyUnknown ? "🎉 모두 외웠어요!" : "카드가 없어요."}</p>`;
      $("#flashBack").innerHTML = ""; return;
    }
    const it = flash.deck[flash.i];
    $("#flashPos").textContent = `${flash.i + 1} / ${flash.deck.length}`;
    $("#flashFront").innerHTML = `${state.known.has(it.id) ? `<span class="known-mark">✔ 외움</span>` : ""}
      <div class="tags"><span class="tag">${it.lesson}과</span> <span class="tag kind">${esc(it.kind)}</span></div>
      ${hz(it)}<p class="hint">독음과 뜻을 떠올려 보세요</p>`;
    $("#flashBack").innerHTML = cardHTML(it).replace('class="card"', 'class="card" style="border:none;box-shadow:none;padding:0;background:none"');
  }
  const flip = () => flash.deck.length && $("#flashcard").classList.toggle("flipped");
  const move = d => { if (!flash.deck.length) return; flash.i = (flash.i + d + flash.deck.length) % flash.deck.length; renderFlash(); };
  function mark(k) {
    const it = flash.deck[flash.i]; if (!it) return;
    k ? state.known.add(it.id) : state.known.delete(it.id);
    store.set("known", [...state.known]);
    if (flash.onlyUnknown && k) { buildDeck(); renderFlash(); } else move(1);
  }
  $("#flashcard").addEventListener("click", flip);
  $("#fPrev").onclick = () => move(-1);
  $("#fNext").onclick = () => move(1);
  $("#fKnown").onclick = () => mark(true);
  $("#fUnknown").onclick = () => mark(false);
  $("#fShuffle").onclick = () => { flash.i = 0; buildDeck(true); renderFlash(); };
  $("#fOnlyUnknown").onclick = e => { flash.onlyUnknown = !flash.onlyUnknown; e.target.classList.toggle("on", flash.onlyUnknown); flash.i = 0; buildDeck(); renderFlash(); };
  $("#fReset").onclick = () => { if (confirm("외움 표시를 모두 지울까요?")) { state.known.clear(); store.set("known", []); buildDeck(); renderFlash(); } };
  document.addEventListener("keydown", e => {
    if (!$("#tab-flash").classList.contains("active") || e.target.tagName === "INPUT") return;
    if (e.key === "ArrowRight") move(1);
    else if (e.key === "ArrowLeft") move(-1);
    else if (e.key === " ") { e.preventDefault(); flip(); }
  });

  // ───── 퀴즈 ─────
  const ALL_CHARS = (() => {
    const m = new Map();
    ITEMS.forEach(it => it.chars.forEach(([h, hun]) => { const k = h + "|" + hun; if (!m.has(k)) m.set(k, { h, hun }); }));
    return [...m.values()];
  })();

  const QTYPES = [
    { id: "m2h", name: "속뜻 → 한자", desc: "뜻을 보고 알맞은 성어·문장 고르기", ok: () => true },
    { id: "h2r", name: "한자 → 독음", desc: "한자를 보고 읽는 소리 고르기", ok: () => true },
    { id: "h2m", name: "한자 → 속뜻", desc: "한자를 보고 뜻 고르기", ok: () => true },
    { id: "hun", name: "한 글자 훈음", desc: "낱글자의 뜻과 음 고르기", ok: () => true },
    { id: "blank", name: "빈칸 한자 채우기", desc: "비어 있는 한 글자 고르기", ok: () => true },
    { id: "ctx", name: "문맥에 맞는 성어", desc: "예문 빈칸에 들어갈 말 고르기", ok: () => true },
    { id: "orig", name: "유래 → 성어", desc: "이야기를 보고 성어 맞히기", ok: it => !!it.origin },
    { id: "prov", name: "우리말 속담 → 한자", desc: "속담에 해당하는 한문 고르기", ok: it => !!it.proverb },
    { id: "type", name: "독음 직접 쓰기", desc: "주관식: 한글로 독음 입력", ok: () => true },
  ];
  const savedTypes = new Set(store.get("qtypes", ["m2h", "h2r", "h2m", "hun", "blank", "ctx", "orig", "prov"]));
  $("#qtypes").innerHTML = QTYPES.map(t =>
    `<label><input type="checkbox" value="${t.id}" ${savedTypes.has(t.id) ? "checked" : ""}><span>${t.name}<small>${t.desc}</small></span></label>`).join("");

  function otherItems(it, n, filter = () => true) {
    return shuffle(ITEMS.filter(x => x.id !== it.id && filter(x))).slice(0, n);
  }
  const opt = (html, correct, cls = "") => ({ html, correct, cls });

  function makeQ(type, it) {
    switch (type) {
      case "m2h": {
        const ds = otherItems(it, 3);
        return { label: "속뜻 → 한자", prompt: `<p>다음 뜻에 해당하는 것은?</p><div class="sentence">${esc(it.meaning)}</div>`,
          choices: shuffle([it, ...ds].map(x => opt(`<span class="hz">${esc(show(x))}</span>`, x === it))), it };
      }
      case "h2r": {
        const ds = otherItems(it, 3, x => isLong(x) === isLong(it));
        return { label: "한자 → 독음", prompt: `<p>다음을 바르게 읽은 것은?</p>${hz(it)}`,
          choices: shuffle([it, ...ds].map(x => opt(esc(readOf(x)), x === it))), it, grid: true };
      }
      case "h2m": {
        const ds = otherItems(it, 3);
        return { label: "한자 → 속뜻", prompt: `<p>다음의 뜻으로 알맞은 것은?</p>${hz(it)}`,
          choices: shuffle([it, ...ds].map(x => opt(esc(x.meaning), x === it))), it };
      }
      case "hun": {
        const [h, hun] = pick(it.chars);
        const ds = shuffle(ALL_CHARS.filter(c => c.h !== h && c.hun !== hun)).slice(0, 3);
        return { label: "한 글자 훈음", prompt: `<p>다음 한자의 훈(뜻)과 음으로 알맞은 것은?</p><div class="big-char">${esc(h)}</div><div class="sub">${esc(show(it))} 에 쓰인 글자</div>`,
          choices: shuffle([opt(esc(hun), true), ...ds.map(c => opt(esc(c.hun), false))]), it, grid: true };
      }
      case "blank": {
        const src = show(it);
        const pos = [...src].map((c, i) => [c, i]).filter(([c]) => /[㐀-鿿]/.test(c));
        const [ans, idx] = pick(pos);
        const shown = [...src].map((c, i) => i === idx ? "□" : c).join("");
        const pool = shuffle([...new Set(ALL_CHARS.map(c => c.h))].filter(c => c !== ans && !src.includes(c))).slice(0, 3);
        return { label: "빈칸 한자", prompt: `<p>□에 들어갈 알맞은 한자는?</p><div class="hanja ${isLong(it) ? "long" : ""}">${esc(shown)}</div><div class="sub">${esc(readOf(it))} — ${esc(it.meaning)}</div>`,
          choices: shuffle([opt(esc(ans), true, "char"), ...pool.map(c => opt(esc(c), false, "char"))]), it, grid: true };
      }
      case "ctx": {
        const ds = otherItems(it, 3);
        const s = esc(it.example).replace("___", `<span class="blank">?</span>`);
        return { label: "문맥에 맞는 성어", prompt: `<p>빈칸에 들어갈 말로 가장 알맞은 것은?</p><div class="sentence">${s}</div>`,
          choices: shuffle([it, ...ds].map(x => opt(`<span class="hz">${esc(show(x))}</span> ${esc(x.reading)}`, x === it))), it };
      }
      case "orig": {
        const ds = otherItems(it, 3, x => !!x.origin);
        return { label: "유래 → 성어", prompt: `<p>다음 이야기에서 유래한 성어는?</p><div class="sentence">${esc(it.origin)}</div>`,
          choices: shuffle([it, ...ds].map(x => opt(`<span class="hz">${esc(show(x))}</span>`, x === it))), it, grid: true };
      }
      case "prov": {
        const ds = otherItems(it, 3, x => !!x.proverb);
        return { label: "속담 → 한자", prompt: `<p>다음 속담을 한자로 나타낸 것은?</p><div class="sentence" style="text-align:center;font-size:1.25rem">“${esc(it.proverb)}”</div>`,
          choices: shuffle([it, ...ds].map(x => opt(`<span class="hz">${esc(show(x))}</span>`, x === it))), it };
      }
      case "type":
        return { label: "독음 쓰기 (주관식)", prompt: `<p>다음의 독음을 한글로 쓰세요. <span class="muted">(띄어쓰기·토는 생략 가능)</span></p>${hz(it)}`, typing: true, it };
    }
  }

  const quiz = { qs: [], i: 0, score: 0, log: [] };

  $("#startQuiz").onclick = () => {
    const types = $$("#qtypes input:checked").map(i => i.value);
    if (!types.length) return alert("문제 유형을 하나 이상 골라 주세요.");
    store.set("qtypes", types);
    let pool = filtered();
    if ($("#onlyWrong").checked) pool = pool.filter(it => state.wrong[it.id]);
    if (!pool.length) return alert($("#onlyWrong").checked ? "선택한 범위에 오답노트 항목이 없어요." : "선택된 항목이 없어요.");
    const n = +$("#qCount").value;
    const qs = []; let deck = [], guard = 0;
    while (qs.length < n && guard++ < n * 20) {
      if (!deck.length) deck = shuffle(pool);
      const it = deck.pop();
      const valid = types.filter(t => QTYPES.find(q => q.id === t).ok(it));
      if (!valid.length) continue;
      qs.push(makeQ(pick(valid), it));
    }
    if (!qs.length) return alert("선택한 유형에 맞는 문제가 없어요. (유래·속담 유형은 해당 단원에만 있어요)");
    Object.assign(quiz, { qs, i: 0, score: 0, log: [] });
    $("#quizSetup").classList.add("hidden"); $("#quizResult").classList.add("hidden"); $("#quizBox").classList.remove("hidden");
    renderQ();
  };

  function renderQ() {
    const q = quiz.qs[quiz.i];
    $("#qProgress").textContent = `${quiz.i + 1} / ${quiz.qs.length}`;
    $("#qScore").textContent = `정답 ${quiz.score}`;
    $("#qBar").style.width = (quiz.i / quiz.qs.length * 100) + "%";
    $("#qType").textContent = q.label;
    $("#qPrompt").innerHTML = q.prompt;
    $("#qFeedback").className = "feedback hidden";
    $("#nextQ").classList.add("hidden");
    const box = $("#qChoices");
    box.className = "choices" + (q.grid ? " grid2" : "");
    if (q.typing) {
      box.innerHTML = `<div class="typein"><input id="typeAns" autocomplete="off" placeholder="예: 교학상장"><button class="primary" id="typeOk">확인</button></div>`;
      const inp = $("#typeAns"); inp.focus();
      const submit = () => {
        if (inp.disabled) return;
        const norm = s => s.replace(/[\s.,:!?'"“”‘’]/g, "");
        const v = norm(inp.value);
        if (!v) return;
        const it = q.it;
        const ok = [it.reading, readOf(it), "자왈" + it.reading, "자왈" + readOf(it)].map(norm).includes(v);
        inp.disabled = true; $("#typeOk").disabled = true;
        inp.style.borderColor = ok ? "var(--green)" : "var(--red)";
        answer(ok);
      };
      $("#typeOk").onclick = submit;
      inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); submit(); } });
    } else {
      box.innerHTML = q.choices.map((c, i) => `<button class="choice ${c.cls}" data-i="${i}">${c.html}</button>`).join("");
      $$(".choice", box).forEach(b => b.onclick = () => {
        const c = q.choices[+b.dataset.i];
        $$(".choice", box).forEach((x, i) => { x.disabled = true; if (q.choices[i].correct) x.classList.add("correct"); });
        if (!c.correct) b.classList.add("wrong");
        answer(c.correct);
      });
    }
  }

  function answer(ok) {
    const q = quiz.qs[quiz.i], it = q.it;
    if (ok) {
      quiz.score++;
      if (state.wrong[it.id]) { state.wrong[it.id]--; if (state.wrong[it.id] <= 0) delete state.wrong[it.id]; }
    } else {
      state.wrong[it.id] = Math.min((state.wrong[it.id] || 0) + 1, 3);
    }
    saveWrong();
    quiz.log.push({ it, ok, label: q.label });
    const fb = $("#qFeedback");
    fb.className = "feedback " + (ok ? "ok" : "no");
    fb.innerHTML = `<b>${ok ? "⭕ 정답!" : "❌ 아쉬워요"}</b><br>
      <span class="hanja" style="display:inline">${esc(show(it))}</span> <b style="color:var(--red)">${esc(readOf(it))}</b><br>
      ${it.proverb ? `속담: ${esc(it.proverb)}<br>` : ""}풀이: ${esc(it.literal)}<br>속뜻: ${esc(it.meaning)}`;
    $("#qScore").textContent = `정답 ${quiz.score}`;
    const nb = $("#nextQ"); nb.classList.remove("hidden");
    nb.textContent = quiz.i + 1 < quiz.qs.length ? "다음 문제 ▶" : "결과 보기";
    if (!q.typing) nb.focus();
  }

  $("#nextQ").onclick = () => { quiz.i++; quiz.i < quiz.qs.length ? renderQ() : showResult(); };
  $("#quitQuiz").onclick = () => { if (quiz.log.length) showResult(); else backToSetup(); };
  document.addEventListener("keydown", e => {
    if (!$("#tab-quiz").classList.contains("active") || $("#quizBox").classList.contains("hidden")) return;
    if (e.key === "Enter" && !$("#nextQ").classList.contains("hidden") && e.target.id !== "typeAns" && e.target.id !== "nextQ") { e.preventDefault(); $("#nextQ").click(); }
    if (/^[1-4]$/.test(e.key) && e.target.tagName !== "INPUT") { const b = $$("#qChoices .choice")[+e.key - 1]; if (b && !b.disabled) b.click(); }
  });

  function backToSetup() {
    $("#quizBox").classList.add("hidden"); $("#quizResult").classList.add("hidden"); $("#quizSetup").classList.remove("hidden");
  }
  function showResult() {
    $("#quizBox").classList.add("hidden");
    const total = quiz.log.length, pct = total ? Math.round(quiz.score / total * 100) : 0;
    const wrongs = quiz.log.filter(l => !l.ok);
    const msg = pct === 100 ? "완벽해요! 🎉" : pct >= 80 ? "아주 잘했어요! 👍" : pct >= 60 ? "조금만 더! 💪" : "오답노트로 복습해 봐요 📌";
    $("#quizResult").innerHTML = `<h2>퀴즈 결과</h2>
      <div class="result-score">${quiz.score} / ${total}</div>
      <p style="text-align:center">${pct}점 · ${msg}</p>
      ${wrongs.length ? `<h3>틀린 문제</h3><ul class="result-list">${wrongs.map(l =>
        `<li>[${esc(l.label)}] <span class="hz">${esc(show(l.it))}</span> ${esc(readOf(l.it))} — ${esc(l.it.meaning)}</li>`).join("")}</ul>` : ""}
      <div class="qfoot"><button class="ghost" id="rSetup">설정으로</button><button class="primary" id="rAgain">같은 설정으로 다시</button></div>`;
    $("#quizResult").classList.remove("hidden");
    $("#rSetup").onclick = backToSetup;
    $("#rAgain").onclick = () => $("#startQuiz").click();
  }

  // ───── 오답노트 ─────
  function renderWrong() {
    const ids = Object.keys(state.wrong).filter(id => byId[id]).sort((a, b) => state.wrong[b] - state.wrong[a]);
    $("#wrongList").innerHTML = ids.length ? ids.map(id => cardHTML(byId[id], { wrong: state.wrong[id] })).join("")
      : `<div class="empty">아직 틀린 문제가 없어요. 퀴즈를 풀어 보세요!</div>`;
  }
  $("#clearWrong").onclick = () => { if (confirm("오답노트를 비울까요?")) { state.wrong = {}; saveWrong(); renderWrong(); } };

  // ───── 탭 ─────
  $("#tabs").addEventListener("click", e => {
    const b = e.target.closest("[data-tab]"); if (!b) return;
    $$("#tabs button").forEach(x => x.classList.toggle("active", x === b));
    $$(".tab").forEach(t => t.classList.toggle("active", t.id === "tab-" + b.dataset.tab));
    if (b.dataset.tab === "wrong") renderWrong();
    if (b.dataset.tab === "flash") { buildDeck(); renderFlash(); }
    window.scrollTo({ top: 0 });
  });

  function refreshAll() {
    renderChips(); renderLearn(); buildDeck(); renderFlash(); renderWrong();
  }
  saveWrong();
  refreshAll();
})();
