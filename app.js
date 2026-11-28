(() => {
  'use strict';

  const STORE_KEY = 'dongle-hour:live:v1';
  const REWARD = 10;
  const COST = 10;
  const MAX_SNACKS = 3;
  const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
  // 사람마다 고를 수 있는 약속 (첫 번째가 기본 약속)
  const MISSIONS = {
    bori: ['저녁 식탁에 수저 놓기', '장난감 스스로 정리하기', '신발 가지런히 놓기', '자기 전에 이불 펴기'],
    maru: ['그림책 10분 읽어 주기', '양치 스스로 하기', '빨래 바구니에 넣기', '물컵 싱크대에 놓기'],
    mom: ['저녁 식탁 같이 차리기', '아이와 10분 이야기하기', '가족 사진 한 장 찍기', '칭찬 한마디 건네기'],
    dad: ['설거지 도와주기', '아이와 10분 놀아 주기', '분리수거 함께 하기', '아이 책 읽어 주기']
  };
  const FALLBACK_MISSIONS = ['오늘의 약속 지키기'];
  const GAME_ID = 'island-climb';
  const KEY_SETS = { 2: ['A', 'L'], 3: ['A', 'G', 'L'], 4: ['A', 'F', 'J', 'L'] };
  const PET_STAGES = ['기본 동글이', '새싹 동글이', '꽃 핀 동글이', '꼬리별 동글이'];
  const DPR = Math.min(window.devicePixelRatio || 1, 2);

  const $ = (id) => document.getElementById(id);

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    kids.flat().forEach((c) => { if (c != null) n.append(c); });
    return n;
  }

  // ---------- 저장소 (막히면 메모리로 계속) ----------
  const mem = new Map();
  let persistent = true;
  const ls = (() => {
    try {
      const s = window.localStorage;
      s.setItem('dongle-hour:probe', '1');
      s.removeItem('dongle-hour:probe');
      return s;
    } catch (e) {
      persistent = false;
      return null;
    }
  })();
  const store = {
    get(k) {
      if (persistent && ls) {
        try { return ls.getItem(k); } catch (e) { persistent = false; }
      }
      return mem.has(k) ? mem.get(k) : null;
    },
    set(k, v) {
      if (persistent && ls) {
        try { ls.setItem(k, v); return; } catch (e) { persistent = false; }
      }
      mem.set(k, v);
    }
  };

  // ---------- 상태 ----------
  function defaultState() {
    return {
      members: [
        { id: 'bori', name: '보리', color: '#EA8A60', snacks: 2, coins: 0 },
        { id: 'maru', name: '마루', color: '#709ADD', snacks: 0, coins: 0 },
        { id: 'mom', name: '엄마', color: '#B88BD9', snacks: 0, coins: 0 },
        { id: 'dad', name: '아빠', color: '#62B58C', snacks: 0, coins: 0 }
      ],
      completed: {},
      deck: [],
      results: []
    };
  }

  function clampInt(v, lo, hi) {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
  }

  function sanitize(raw) {
    const base = defaultState();
    const s = raw && typeof raw === 'object' ? raw : {};
    const members = Array.isArray(s.members)
      ? s.members
          .filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string')
          .slice(0, 4)
          .map((m) => ({
            id: m.id,
            name: m.name,
            color: typeof m.color === 'string' ? m.color : '#EA8A60',
            snacks: clampInt(m.snacks, 0, MAX_SNACKS),
            coins: clampInt(m.coins, 0, 999999)
          }))
      : [];
    return {
      members: members.length === 4 ? members : base.members,
      completed: s.completed && typeof s.completed === 'object' && !Array.isArray(s.completed) ? s.completed : {},
      deck: [],
      results: Array.isArray(s.results) ? s.results.slice(-30) : []
    };
  }

  function loadState(fallback) {
    const text = store.get(STORE_KEY);
    if (text == null && fallback) return sanitize(JSON.parse(JSON.stringify(fallback)));
    let raw = null;
    try { raw = JSON.parse(text); } catch (e) { /* 기본값 사용 */ }
    return sanitize(raw);
  }

  let state = loadState();

  // 항상 저장소의 최신값을 읽어 한 번의 갱신으로 저장한다. fn이 false를 돌려주면 저장하지 않는다.
  function update(fn) {
    const next = loadState(state);
    if (fn(next) === false) return false;
    store.set(STORE_KEY, JSON.stringify(next));
    state = next;
    render();
    return true;
  }

  const pad = (n) => String(n).padStart(2, '0');
  function today() {
    const d = new Date();
    return { key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, dow: d.getDay(), month: d.getMonth() + 1, date: d.getDate() };
  }

  // ---------- 화면 ----------
  const SCREENS = ['home', 'ready', 'game', 'result'];
  let screen = 'home'; // 접속하면 항상 미션 화면부터
  let selectedId = state.members[0].id;
  let lastResult = null;
  let celebrate = null;
  let activeGame = null;
  let playToken = 0;
  let toastTimer = 0;
  let resetArmed = 0;
  let lastDateKey = today().key;

  function flash(msg) {
    const t = $('toast');
    t.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.textContent = ''; }, 3200);
  }

  function leaveGame() {
    playToken++;
    if (activeGame) {
      try { activeGame.destroy(); } catch (e) { /* 무시 */ }
    }
    activeGame = null;
  }

  function go(name) {
    if (name !== 'game') leaveGame();
    screen = name;
    render();
    window.scrollTo(0, 0);
  }

  function member(id) {
    return state.members.find((m) => m.id === id) || state.members[0];
  }

  function nameOf(id) {
    const m = state.members.find((x) => x.id === id);
    return m ? m.name : id;
  }

  // ---------- 캐릭터 그리기 ----------
  function prepCanvas(c) {
    const css = Number(c.dataset.css) || 160;
    c.width = Math.round(css * DPR);
    c.height = Math.round(css * DPR);
    c.style.width = css + 'px';
    c.style.height = css + 'px';
  }

  function poseFor(id, now) {
    if (!celebrate || celebrate.id !== id) return 0;
    const p = (now - celebrate.start) / 1300;
    if (p >= 1) { celebrate = null; return 0; }
    return Math.sin(Math.PI * p);
  }

  function drawDongle(c, m, pose, time) {
    const css = Number(c.dataset.css) || 160;
    const ctx = c.getContext('2d');
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, css, css);
    const art = window.DongleArt;
    if (art && typeof art.draw === 'function') {
      try {
        art.draw(ctx, { x: css / 2, y: css * 0.6, size: css * 0.3, color: m.color, snacks: m.snacks, pose, time });
        return;
      } catch (e) { /* 아래 대체 그림 */ }
    }
    ctx.fillStyle = m.color;
    ctx.beginPath();
    ctx.arc(css / 2, css * 0.6, css * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  function frame(ms) {
    const time = ms / 1000;
    document.querySelectorAll('canvas.dongle').forEach((c) => {
      if (c.offsetParent === null) return;
      const m = c.dataset.member ? state.members.find((x) => x.id === c.dataset.member) : member(selectedId);
      if (m) drawDongle(c, m, poseFor(m.id, ms), time);
    });
    requestAnimationFrame(frame);
  }

  // ---------- 렌더 ----------
  function render() {
    if (!state.members.some((m) => m.id === selectedId)) selectedId = state.members[0].id;
    document.body.dataset.theme = screen === 'home' ? 'weekday' : 'sunday';
    SCREENS.forEach((s) => { $('screen-' + s).hidden = s !== screen; });
    $('home-bottom').hidden = screen !== 'home';

    const d = today();
    $('day-chip').textContent = `${d.month}월 ${d.date}일 ${DAY_NAMES[d.dow]}요일`;
    $('storage-warning').hidden = persistent;
    $('family-chip').hidden = screen !== 'home';

    if (screen === 'home') renderHome(d);
    else if (screen === 'ready') renderReady();
    else if (screen === 'result') renderResult();
  }

  function questDone(day, m, list, i) {
    return Boolean(state.completed[`${day.key}/${m.id}/${i}`]) || state.completed[`${day.key}/${m.id}`] === list[i];
  }

  function renderHome(day) {
    const listOf = (m) => MISSIONS[m.id] || FALLBACK_MISSIONS;
    const countDone = (m) => listOf(m).filter((_, i) => questDone(day, m, listOf(m), i)).length;
    const totalAll = state.members.reduce((n, m) => n + listOf(m).length, 0);
    const doneAll = state.members.reduce((n, m) => n + countDone(m), 0);
    $('family-chip').textContent = `가족 퀘스트 ${doneAll}/${totalAll}`;

    $('member-tabs').replaceChildren(
      ...state.members.map((m) => {
        const n = countDone(m);
        const total = listOf(m).length;
        const c = el('canvas', { class: 'dongle', 'data-css': '64', 'data-member': m.id, 'aria-hidden': 'true' });
        prepCanvas(c);
        return el('button', {
          class: 'member-card',
          type: 'button',
          'aria-pressed': String(m.id === selectedId),
          onclick: () => { selectedId = m.id; render(); }
        },
        c,
        el('span', null,
          el('span', { class: 'm-name', text: m.name }),
          el('span', { class: 'm-meta', text: `코인 ${m.coins}` }),
          el('span', { class: 'm-meta' }, '퀘스트 ', el('span', { class: n === total ? 'm-done' : null, text: `${n}/${total}` }))
        ));
      })
    );

    const m = member(selectedId);
    const list = listOf(m);
    const doneCount = countDone(m);
    $('quest-title').textContent = `${m.name}의 퀘스트`;
    $('quest-count').textContent = `${doneCount}/${list.length} 완료`;
    $('quest-bar').style.width = `${Math.round((doneCount / list.length) * 100)}%`;
    $('mission-list').replaceChildren(
      ...list.map((text, i) => {
        const done = questDone(day, m, list, i);
        return el('div', { class: 'quest' + (done ? ' done' : '') },
          el('span', { class: 'q-no', text: String(i + 1) }),
          el('span', { class: 'q-text', text }),
          el('span', { class: 'coin-pill', text: `+${REWARD}` }),
          el('button', {
            class: 'q-btn',
            type: 'button',
            disabled: done,
            'aria-label': `${text} ${done ? '완료함' : '완료'}`,
            onclick: (e) => completeMission(i, e.currentTarget)
          }, done ? '완료 ✓' : '완료')
        );
      })
    );

    $('coin-count').textContent = String(m.coins);
    const canvas = $('pet-canvas');
    if (canvas.width !== Math.round(220 * DPR)) prepCanvas(canvas);
    $('pet-level').textContent = `Lv.${m.snacks + 1}`;
    $('pet-stage').textContent = PET_STAGES[m.snacks];
    $('star-row').replaceChildren(
      ...[0, 1, 2].map((i) => el('i', { class: i < m.snacks ? 'on' : null, text: '★' }))
    );
    $('snack-line').textContent = `${m.name}의 동글이 · 별간식 ${m.snacks}/${MAX_SNACKS}개`;
    const feed = $('feed-btn');
    const full = m.snacks >= MAX_SNACKS;
    feed.disabled = full || m.coins < COST;
    $('feed-note').textContent = full
      ? '꼬리별이 다 자랐어요!'
      : m.coins < COST ? `코인이 ${COST - m.coins}개 모자라요.` : '';
    $('reset-btn').textContent = resetArmed ? '정말 지울까요? 한 번 더 누르세요' : '기록 처음부터 지우기';
  }
  function renderReady() {
    const keys = KEY_SETS[Math.max(2, Math.min(4, state.members.length))];
    $('roster').replaceChildren(
      ...state.members.slice(0, 4).map((m, i) => {
        const c = el('canvas', { class: 'dongle', 'data-css': '140', 'data-member': m.id, 'aria-label': `${m.name}의 동글이` });
        prepCanvas(c);
        return el('li', null,
          c,
          el('span', { class: 'name', text: m.name }),
          el('span', { class: 'stage', text: PET_STAGES[m.snacks] }),
          el('span', null, '키 ', el('span', { class: 'key-badge', text: keys[i] }))
        );
      })
    );
  }

  function renderResult() {
    const r = lastResult;
    const body = $('result-body');
    if (!r) { body.replaceChildren(); return; }
    const scores = r.scores && typeof r.scores === 'object' ? r.scores : {};
    const winners = Array.isArray(r.winnerIds) ? r.winnerIds : [];
    const rows = Object.keys(scores).sort((a, b) => (Number(scores[b]) || 0) - (Number(scores[a]) || 0));
    const names = winners.map(nameOf).join(', ');
    body.replaceChildren(
      el('p', { class: 'eyebrow', text: '섬 오르기 결과' }),
      el('h2', {
        class: 'result-title ok',
        text: !winners.length ? '무승부' : winners.length > 1 ? `공동 우승: ${names}` : `우승: ${names}`
      }),
      el('ul', { class: 'score-list' },
        rows.map((id) =>
          el('li', { class: winners.includes(id) ? 'win' : '' },
            el('span', null, nameOf(id), winners.includes(id) ? el('span', { class: 'win-tag', text: '우승' }) : null),
            el('span', { text: `${Number(scores[id]) || 0}섬` })
          )
        )
      )
    );
  }

  // ---------- 동작 ----------
  function floatReward(x, y, text) {
    const n = el('span', { class: 'float-reward', text });
    n.style.left = x + 'px';
    n.style.top = y + 'px';
    document.body.append(n);
    setTimeout(() => n.remove(), 1200);
  }

  function bumpWallet() {
    const w = document.querySelector('.wallet');
    if (!w) return;
    w.classList.remove('bump');
    void w.offsetWidth;
    w.classList.add('bump');
  }

  function completeMission(i, btn) {
    const day = today();
    const m = member(selectedId);
    const list = MISSIONS[m.id] || FALLBACK_MISSIONS;
    const key = `${day.key}/${m.id}/${i}`;
    const rect = btn ? btn.getBoundingClientRect() : null;
    const ok = update((s) => {
      if (s.completed[key] || s.completed[`${day.key}/${m.id}`] === list[i]) return false;
      const t = s.members.find((x) => x.id === m.id);
      if (!t) return false;
      s.completed[key] = list[i];
      t.coins += REWARD;
    });
    if (ok) {
      if (rect) floatReward(rect.left + rect.width / 2, rect.top, `+${REWARD} 코인`);
      bumpWallet();
      flash(`${m.name} 퀘스트 완료! +${REWARD}코인`);
    } else {
      flash('이미 끝낸 퀘스트예요.');
    }
  }
  function feedSnack() {
    const id = selectedId;
    const ok = update((s) => {
      const t = s.members.find((x) => x.id === id);
      if (!t || t.coins < COST || t.snacks >= MAX_SNACKS) return false;
      t.coins -= COST;
      t.snacks += 1;
    });
    if (!ok) return;
    celebrate = { id, start: performance.now() };
    flash(member(id).snacks >= MAX_SNACKS ? '꼬리별이 자랐어요!' : '냠냠! 별간식을 먹었어요.');
  }

  function saveRoundResult(result) {
    update((s) => {
      s.results.push({
        gameId: GAME_ID,
        date: today().key,
        scores: result.scores || {},
        winnerIds: Array.isArray(result.winnerIds) ? result.winnerIds : []
      });
      s.results = s.results.slice(-30);
    });
  }

  function showResultCard(result) {
    lastResult = result;
    go('result');
  }

  function play() {
    leaveGame();
    const token = ++playToken;
    screen = 'game';
    render();
    const stage = $('game-stage');
    stage.replaceChildren();
    const api = window.DongleGames;
    if (!api || typeof api.start !== 'function') {
      stage.append(el('p', { class: 'note', text: '게임 파일(games.js)을 찾을 수 없어요.' }));
      return;
    }
    let handle = null;
    try {
      handle = api.start({
        mount: stage,
        gameId: GAME_ID,
        players: state.members.slice(0, 4).map(({ id, name, color, snacks }) => ({ id, name, color, snacks })),
        onFinish(result) {
          if (token !== playToken || !result) return;
          playToken++;
          if (handle && typeof handle.destroy === 'function') handle.destroy();
          activeGame = null;
          saveRoundResult(result);
          showResultCard(result);
        }
      });
    } catch (e) {
      stage.append(el('p', { class: 'note', text: '게임을 열지 못했어요. 그만하기를 눌러 주세요.' }));
      return;
    }
    if (token !== playToken) {
      if (handle && typeof handle.destroy === 'function') handle.destroy();
    } else {
      activeGame = handle;
    }
  }

  function resetAll() {
    if (!resetArmed) {
      resetArmed = setTimeout(() => { resetArmed = 0; render(); }, 4000);
      render();
      return;
    }
    clearTimeout(resetArmed);
    resetArmed = 0;
    store.set(STORE_KEY, JSON.stringify(defaultState()));
    state = loadState();
    selectedId = state.members[0].id;
    render();
    flash('처음 상태로 돌아갔어요.');
  }

  // ---------- 연결 ----------
  $('feed-btn').addEventListener('click', feedSnack);
  $('to-game').addEventListener('click', () => go('ready'));
  $('start-btn').addEventListener('click', play);
  $('leave-btn').addEventListener('click', () => go('ready'));
  $('again-btn').addEventListener('click', () => go('ready'));
  $('result-home').addEventListener('click', () => go('home'));
  $('reset-btn').addEventListener('click', resetAll);

  // 자정을 지나거나 다른 창에서 저장이 바뀌면 화면을 맞춘다.
  function syncFromStorage() {
    if (screen === 'game') return;
    lastDateKey = today().key;
    state = loadState(state);
    render();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncFromStorage(); });
  window.addEventListener('focus', syncFromStorage);
  setInterval(() => { if (today().key !== lastDateKey) syncFromStorage(); }, 30000);

  // 결과 화면을 게임 없이 확인할 수 있는 콜백 예시
  window.DongleApp = {
    showResultCard,
    samples: {
      win: { gameId: GAME_ID, scores: { bori: 9, maru: 6, mom: 4, dad: 3 }, winnerIds: ['bori'] },
      tie: { gameId: GAME_ID, scores: { bori: 7, maru: 7, mom: 4, dad: 3 }, winnerIds: ['bori', 'maru'] }
    }
  };

  prepCanvas($('pet-canvas'));
  render();
  requestAnimationFrame(frame);
})();
