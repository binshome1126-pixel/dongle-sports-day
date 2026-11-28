(() => {
  'use strict';

  const STORE_KEY = 'dongle-hour:live:v1';
  const REWARD = 10;
  const COST = 10;
  const MAX_SNACKS = 3;
  const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
  // 사람마다 고를 수 있는 약속 (첫 번째가 기본 약속)
  const MISSIONS = {
    bori: ['저녁 식탁에 수저 놓기', '장난감 스스로 정리하기', '신발 가지런히 놓기'],
    maru: ['그림책 10분 읽어 주기', '양치 스스로 하기', '빨래 바구니에 넣기'],
    mom: ['저녁 식탁 같이 차리기', '아이와 10분 이야기하기', '가족 사진 한 장 찍기'],
    dad: ['설거지 도와주기', '아이와 10분 놀아 주기', '분리수거 함께 하기']
  };
  const FALLBACK_MISSIONS = ['오늘의 약속 지키기'];
  const GAME_ID = 'island-climb';
  const KEY_SETS = { 2: ['A', 'L'], 3: ['A', 'G', 'L'], 4: ['A', 'F', 'J', 'L'] };
  const PET_STAGES = ['기본 동글이', '새싹 동글이', '새싹 동글이', '꼬리별 동글이'];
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
  const chosen = {};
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

    if (screen === 'home') renderHome(d);
    else if (screen === 'ready') renderReady();
    else if (screen === 'result') renderResult();
  }

  function renderHome(day) {
    $('member-tabs').replaceChildren(
      ...state.members.map((m) =>
        el('button', {
          class: 'member-tab',
          type: 'button',
          'aria-pressed': String(m.id === selectedId),
          onclick: () => { selectedId = m.id; render(); }
        }, m.name, el('small', { text: `코인 ${m.coins}` }))
      )
    );

    const m = member(selectedId);
    const doneValue = state.completed[`${day.key}/${m.id}`];
    const done = Boolean(doneValue);
    const list = MISSIONS[m.id] || FALLBACK_MISSIONS;
    const pick = done && typeof doneValue === 'string' && list.includes(doneValue)
      ? list.indexOf(doneValue)
      : Math.min(chosen[m.id] || 0, list.length - 1);
    $('mission-list').replaceChildren(
      ...list.map((text, i) =>
        el('button', {
          class: 'mission-opt',
          type: 'button',
          role: 'radio',
          'aria-checked': String(i === pick),
          disabled: done,
          onclick: () => { chosen[m.id] = i; render(); }
        }, el('span', { class: 'mark', text: done && i === pick ? '✓' : i === pick ? '●' : '○' }), text)
      )
    );
    const btn = $('complete-btn');
    btn.disabled = done;
    btn.textContent = done ? '오늘 완료 ✓' : '완료';
    $('complete-note').textContent = done
      ? `${m.name}, 오늘 약속 지켰어요! 내일 또 만나요.`
      : `‘${list[pick]}’ 하고 완료를 누르면 ${REWARD}코인을 받아요.`;

    $('coin-count').textContent = String(m.coins);
    const canvas = $('pet-canvas');
    if (canvas.width !== Math.round(200 * DPR)) prepCanvas(canvas);
    $('pet-stage').textContent = PET_STAGES[m.snacks];
    $('snack-line').textContent = `별간식 ${m.snacks}/${MAX_SNACKS}개 · ${m.name}의 동글이`;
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
  function completeMission() {
    const day = today();
    const m = member(selectedId);
    const key = `${day.key}/${m.id}`;
    const ok = update((s) => {
      if (s.completed[key]) return false;
      const t = s.members.find((x) => x.id === m.id);
      if (!t) return false;
      const list = MISSIONS[m.id] || FALLBACK_MISSIONS;
      s.completed[key] = list[Math.min(chosen[m.id] || 0, list.length - 1)];
      t.coins += REWARD;
    });
    flash(ok ? `${m.name}에게 ${REWARD}코인!` : '오늘 약속은 이미 완료했어요.');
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
    Object.keys(chosen).forEach((k) => delete chosen[k]);
    selectedId = state.members[0].id;
    render();
    flash('처음 상태로 돌아갔어요.');
  }

  // ---------- 연결 ----------
  $('complete-btn').addEventListener('click', completeMission);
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
