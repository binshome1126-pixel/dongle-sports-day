(() => {
  'use strict';

  const PROFILE_KEY = 'fq:profile:v1';
  const stateKey = (name) => `fq:state:v1:${name}`;
  const REWARD = 10;
  const COST = 10;
  const MAX_SNACKS = 3;
  const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
  const QUESTS = ['저녁 식탁에 수저 놓기', '장난감 스스로 정리하기', '신발 가지런히 놓기', '자기 전에 이불 펴기', '그림책 10분 읽기'];
  const COLORS = ['#EA8A60', '#709ADD', '#B88BD9', '#62B58C', '#E9708F', '#E0B040', '#5BB5C9', '#8E8BE8'];
  const GAME_ID = 'island-climb';
  const PET_STAGES = ['기본 동글이', '새싹 동글이', '꽃 핀 동글이', '꼬리별 동글이'];
  const DPR = Math.min(window.devicePixelRatio || 1, 2);

  const $ = (id) => document.getElementById(id);

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'style') n.style.cssText = v;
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
      s.setItem('fq:probe', '1');
      s.removeItem('fq:probe');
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

  // ---------- 내 프로필(로그인)과 내 기록 ----------
  let profile = null; // {name, color}
  let state = null;   // {coins, snacks, completed, results}

  function clampInt(v, lo, hi) {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
  }

  function sanitize(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    return {
      coins: clampInt(s.coins, 0, 999999),
      snacks: clampInt(s.snacks, 0, MAX_SNACKS),
      completed: s.completed && typeof s.completed === 'object' && !Array.isArray(s.completed) ? s.completed : {},
      results: Array.isArray(s.results) ? s.results.slice(-30) : []
    };
  }

  function loadProfile() {
    try {
      const p = JSON.parse(store.get(PROFILE_KEY));
      if (p && typeof p.name === 'string' && p.name.trim()) {
        return { name: p.name.trim().slice(0, 8), color: COLORS.includes(p.color) ? p.color : COLORS[0] };
      }
    } catch (e) { /* 로그인 화면으로 */ }
    return null;
  }

  function loadState(fallback) {
    const text = profile ? store.get(stateKey(profile.name)) : null;
    if (text == null && fallback) return sanitize(JSON.parse(JSON.stringify(fallback)));
    let raw = null;
    try { raw = JSON.parse(text); } catch (e) { /* 기본값 */ }
    return sanitize(raw);
  }

  // 항상 저장소의 최신값을 읽어 한 번의 갱신으로 저장한다. fn이 false를 돌려주면 저장하지 않는다.
  function update(fn) {
    const next = loadState(state);
    if (fn(next) === false) return false;
    store.set(stateKey(profile.name), JSON.stringify(next));
    state = next;
    render();
    return true;
  }

  const pad = (n) => String(n).padStart(2, '0');
  function today() {
    const d = new Date();
    return { key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, dow: d.getDay(), month: d.getMonth() + 1, date: d.getDate() };
  }

  function me() {
    return { id: room ? room.id : 'solo', name: profile.name, color: profile.color, snacks: state.snacks };
  }

  // ---------- 화면 ----------
  const SCREENS = ['login', 'home', 'lobby', 'room', 'game', 'result'];
  let screen = 'login';
  let loginColor = COLORS[0];
  let lastResult = null;
  let lastPlayers = [];
  let celebrate = null;
  let activeGame = null;
  let playToken = 0;
  let toastTimer = 0;
  let resetArmed = 0;
  let lastDateKey = today().key;
  let room = null;          // 연결된 방
  let roster = [];          // 방 참가자
  let pendingRoom = null;   // 초대 링크로 들어온 방 코드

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

  function leaveRoom() {
    if (room) {
      try { room.close(); } catch (e) { /* 무시 */ }
    }
    room = null;
    roster = [];
  }

  function go(name) {
    if (name !== 'game') leaveGame();
    screen = name;
    render();
    window.scrollTo(0, 0);
  }

  // ---------- 캐릭터 그리기 ----------
  function prepCanvas(c) {
    const css = Number(c.dataset.css) || 160;
    c.width = Math.round(css * DPR);
    c.height = Math.round(css * DPR);
    c.style.width = css + 'px';
    c.style.height = css + 'px';
  }

  function poseFor(now) {
    if (!celebrate) return 0;
    const p = (now - celebrate.start) / 1300;
    if (p >= 1) { celebrate = null; return 0; }
    return Math.sin(Math.PI * p);
  }

  function drawDongle(c, who, pose, time) {
    const css = Number(c.dataset.css) || 160;
    const ctx = c.getContext('2d');
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, css, css);
    const art = window.DongleArt;
    if (art && typeof art.draw === 'function') {
      try {
        art.draw(ctx, { x: css / 2, y: css * 0.6, size: css * 0.3, color: who.color, snacks: who.snacks, pose, time });
        return;
      } catch (e) { /* 아래 대체 그림 */ }
    }
    ctx.fillStyle = who.color;
    ctx.beginPath();
    ctx.arc(css / 2, css * 0.6, css * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  function frame(ms) {
    const time = ms / 1000;
    document.querySelectorAll('canvas.dongle').forEach((c) => {
      if (c.offsetParent === null || !profile) return;
      if (c.dataset.pid) {
        const who = roster.find((x) => x.id === c.dataset.pid);
        if (who) drawDongle(c, who, 0, time);
      } else {
        drawDongle(c, { color: profile.color, snacks: state.snacks }, poseFor(ms), time);
      }
    });
    requestAnimationFrame(frame);
  }

  // ---------- 렌더 ----------
  function render() {
    document.body.dataset.theme = screen === 'home' || screen === 'login' ? 'weekday' : 'sunday';
    SCREENS.forEach((s) => { $('screen-' + s).hidden = s !== screen; });
    $('home-bottom').hidden = screen !== 'home';
    $('storage-warning').hidden = persistent;
    $('user-chip').hidden = !profile || screen === 'login';
    if (profile) $('user-chip').textContent = `${profile.name} · 이름 바꾸기`;
    $('quest-chip').hidden = screen !== 'home';

    if (screen === 'login') renderLogin();
    else if (screen === 'home') renderHome(today());
    else if (screen === 'room') renderRoom();
    else if (screen === 'result') renderResult();
  }

  function renderLogin() {
    $('swatches').replaceChildren(
      ...COLORS.map((c) =>
        el('button', {
          class: 'swatch',
          type: 'button',
          role: 'radio',
          'aria-checked': String(c === loginColor),
          'aria-label': `색 ${c}`,
          style: `background:${c}`,
          onclick: () => { loginColor = c; renderLogin(); }
        })
      )
    );
  }

  function questDone(day, i) {
    return Boolean(state.completed[`${day.key}/${i}`]);
  }

  function renderHome(day) {
    const doneCount = QUESTS.filter((_, i) => questDone(day, i)).length;
    $('quest-chip').textContent = `내 퀘스트 ${doneCount}/${QUESTS.length}`;
    $('quest-title').textContent = `${profile.name}의 퀘스트`;
    $('quest-count').textContent = `${doneCount}/${QUESTS.length} 완료`;
    $('quest-bar').style.width = `${Math.round((doneCount / QUESTS.length) * 100)}%`;
    $('mission-list').replaceChildren(
      ...QUESTS.map((text, i) => {
        const done = questDone(day, i);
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

    $('coin-count').textContent = String(state.coins);
    const canvas = $('pet-canvas');
    if (canvas.width !== Math.round(220 * DPR)) prepCanvas(canvas);
    $('pet-level').textContent = `Lv.${state.snacks + 1}`;
    $('pet-stage').textContent = PET_STAGES[state.snacks];
    $('star-row').replaceChildren(
      ...[0, 1, 2].map((i) => el('i', { class: i < state.snacks ? 'on' : null, text: '★' }))
    );
    $('snack-line').textContent = `${profile.name}의 동글이 · 별간식 ${state.snacks}/${MAX_SNACKS}개`;
    const full = state.snacks >= MAX_SNACKS;
    $('feed-btn').disabled = full || state.coins < COST;
    $('feed-note').textContent = full
      ? '꼬리별이 다 자랐어요!'
      : state.coins < COST ? `코인이 ${COST - state.coins}개 모자라요.` : '';
    $('reset-btn').textContent = resetArmed ? '정말 지울까요? 한 번 더 누르세요' : '내 기록 처음부터 지우기';
  }

  function renderRoom() {
    if (!room) return;
    $('room-code').textContent = room.code;
    $('room-link').value = inviteLink(room.code);
    const keysHint = roster.length;
    $('roster').replaceChildren(
      ...roster.slice(0, 4).map((p) => {
        const c = el('canvas', { class: 'dongle', 'data-css': '150', 'data-pid': p.id, 'aria-label': `${p.name}의 동글이` });
        prepCanvas(c);
        return el('li', null,
          c,
          el('span', { class: 'name', text: p.name }),
          el('span', { class: 'stage', text: PET_STAGES[p.snacks] || PET_STAGES[0] }),
          p.id === room.id ? el('span', { class: 'you', text: '나' }) : null,
          p.id === 'h' ? el('span', { class: 'host-tag', text: '방장' }) : null
        );
      })
    );
    void keysHint;
    $('room-start').hidden = !room.isHost;
    $('room-wait').hidden = room.isHost;
  }

  function renderResult() {
    const r = lastResult;
    const body = $('result-body');
    if (!r) { body.replaceChildren(); return; }
    const nameOf = (id) => {
      const p = lastPlayers.find((x) => x.id === id);
      return p ? p.name : id;
    };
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

  // ---------- 동작: 퀘스트와 간식 ----------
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
    const key = `${day.key}/${i}`;
    const rect = btn ? btn.getBoundingClientRect() : null;
    const ok = update((s) => {
      if (s.completed[key]) return false;
      s.completed[key] = QUESTS[i];
      s.coins += REWARD;
    });
    if (ok) {
      if (rect) floatReward(rect.left + rect.width / 2, rect.top, `+${REWARD} 코인`);
      bumpWallet();
      flash(`퀘스트 완료! +${REWARD}코인`);
    } else {
      flash('이미 끝낸 퀘스트예요.');
    }
  }

  function feedSnack() {
    const ok = update((s) => {
      if (s.coins < COST || s.snacks >= MAX_SNACKS) return false;
      s.coins -= COST;
      s.snacks += 1;
    });
    if (!ok) return;
    celebrate = { start: performance.now() };
    flash(state.snacks >= MAX_SNACKS ? '꼬리별이 자랐어요!' : '냠냠! 별간식을 먹었어요.');
  }

  function resetAll() {
    if (!resetArmed) {
      resetArmed = setTimeout(() => { resetArmed = 0; render(); }, 4000);
      render();
      return;
    }
    clearTimeout(resetArmed);
    resetArmed = 0;
    store.set(stateKey(profile.name), JSON.stringify(sanitize({})));
    state = loadState();
    render();
    flash('처음 상태로 돌아갔어요.');
  }

  // ---------- 로그인 ----------
  function login(name, color) {
    profile = { name, color };
    store.set(PROFILE_KEY, JSON.stringify(profile));
    state = loadState();
    if (pendingRoom) {
      const code = pendingRoom;
      pendingRoom = null;
      go('lobby');
      joinRoom(code);
    } else {
      go('home');
    }
  }

  function logout() {
    leaveRoom();
    leaveGame();
    profile = null;
    state = null;
    $('name-input').value = '';
    go('login');
  }

  // ---------- 방 ----------
  function inviteLink(code) {
    const u = new URL(location.href);
    u.search = '';
    u.hash = '';
    u.searchParams.set('room', code);
    return u.toString();
  }

  function setLobbyMsg(t) {
    $('lobby-msg').textContent = t || '';
  }

  function netErrorText(e) {
    const m = (e && (e.type || e.message)) || '';
    if (m === 'peer-unavailable') return '그런 방을 찾지 못했어요. 코드를 다시 확인해 주세요.';
    if (m === 'full') return '방이 가득 찼어요. (최대 4명)';
    if (m === 'busy') return '이미 게임 중인 방이에요. 끝난 뒤에 들어오세요.';
    if (m === 'peerjs-missing') return '온라인 연결 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.';
    if (m === 'timeout') return '연결이 오래 걸려요. 잠시 뒤 다시 시도해 주세요.';
    return '연결하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.';
  }

  const netHandlers = {
    onRoster(players) {
      roster = players;
      if (screen === 'room') renderRoom();
    },
    onMsg(m) {
      if (!m) return;
      if (m.t === 'start') {
        startGame(Number(m.seed), Array.isArray(m.players) ? m.players : roster);
      } else if (activeGame) {
        activeGame.receive(m);
      }
    },
    onClose() {
      leaveRoom();
      if (screen === 'room' || screen === 'game' || screen === 'result') {
        go('lobby');
        setLobbyMsg('방과의 연결이 끊어졌어요.');
      }
    },
    onError(e) {
      flash(netErrorText(e));
    }
  };

  async function createRoom() {
    setLobbyMsg('방을 만드는 중이에요…');
    $('create-btn').disabled = true;
    try {
      room = await window.FQNet.host({ name: profile.name, color: profile.color, snacks: state.snacks }, netHandlers);
      roster = room.roster();
      setLobbyMsg('');
      go('room');
    } catch (e) {
      room = null;
      setLobbyMsg(netErrorText(e));
    } finally {
      $('create-btn').disabled = false;
    }
  }

  async function joinRoom(code) {
    code = String(code || '').trim().toUpperCase();
    if (code.length !== 4) { setLobbyMsg('방 코드는 4글자예요.'); return; }
    setLobbyMsg('방에 들어가는 중이에요…');
    $('join-btn').disabled = true;
    try {
      room = await window.FQNet.join(code, { name: profile.name, color: profile.color, snacks: state.snacks }, netHandlers);
      setLobbyMsg('');
      go('room');
    } catch (e) {
      room = null;
      setLobbyMsg(netErrorText(e));
    } finally {
      $('join-btn').disabled = false;
    }
  }

  function copyLink() {
    const link = $('room-link');
    link.select();
    const done = () => flash('초대 링크를 복사했어요.');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link.value).then(done, () => { try { document.execCommand('copy'); done(); } catch (e) { flash('링크를 길게 눌러 복사해 주세요.'); } });
    } else {
      try { document.execCommand('copy'); done(); } catch (e) { flash('링크를 길게 눌러 복사해 주세요.'); }
    }
  }

  // ---------- 게임 ----------
  function hostStart() {
    if (!room || !room.isHost) return;
    const players = room.roster();
    const seed = Math.floor(Math.random() * 2147483000) + 1;
    room.setLocked(true);
    room.send({ t: 'start', seed, players });
    startGame(seed, players);
  }

  function soloStart() {
    leaveRoom();
    startGame(Math.floor(Math.random() * 2147483000) + 1, [me()]);
  }

  function startGame(seed, players) {
    leaveGame();
    lastPlayers = players.slice(0, 4);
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
        players: lastPlayers.map(({ id, name, color, snacks }) => ({ id, name, color, snacks })),
        localId: room ? room.id : 'solo',
        seed,
        send: room ? (m) => room.send(m) : null,
        onFinish(result) {
          if (token !== playToken || !result) return;
          playToken++;
          if (handle && typeof handle.destroy === 'function') handle.destroy();
          activeGame = null;
          saveRoundResult(result);
          lastResult = result;
          if (room && room.isHost) room.setLocked(false);
          go('result');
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

  // ---------- 연결 ----------
  $('feed-btn').addEventListener('click', feedSnack);
  $('reset-btn').addEventListener('click', resetAll);
  $('to-game').addEventListener('click', () => { setLobbyMsg(''); go('lobby'); });
  $('lobby-back').addEventListener('click', () => go('home'));
  $('create-btn').addEventListener('click', createRoom);
  $('solo-btn').addEventListener('click', soloStart);
  $('join-form').addEventListener('submit', (e) => { e.preventDefault(); joinRoom($('code-input').value); });
  $('room-start').addEventListener('click', hostStart);
  $('room-leave').addEventListener('click', () => { leaveRoom(); go('lobby'); });
  $('copy-link').addEventListener('click', copyLink);
  $('leave-btn').addEventListener('click', () => {
    if (room) { go('room'); } else { go('lobby'); }
  });
  $('again-btn').addEventListener('click', () => go(room ? 'room' : 'lobby'));
  $('result-home').addEventListener('click', () => { leaveRoom(); go('home'); });
  $('user-chip').addEventListener('click', logout);
  $('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('name-input').value.trim().slice(0, 8);
    if (!name) { $('name-input').focus(); return; }
    login(name, loginColor);
  });
  $('code-input').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

  // 자정을 지나거나 다른 창에서 저장이 바뀌면 화면을 맞춘다.
  function syncFromStorage() {
    if (!profile || screen === 'game' || screen === 'login') return;
    lastDateKey = today().key;
    state = loadState(state);
    render();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncFromStorage(); });
  window.addEventListener('focus', syncFromStorage);
  setInterval(() => { if (today().key !== lastDateKey) syncFromStorage(); }, 30000);

  // ---------- 시작 ----------
  const params = new URLSearchParams(location.search);
  const roomParam = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (roomParam.length === 4) pendingRoom = roomParam;

  profile = loadProfile();
  if (profile) {
    state = loadState();
    $('name-input').value = profile.name;
    loginColor = profile.color;
    if (pendingRoom) {
      const code = pendingRoom;
      pendingRoom = null;
      screen = 'lobby';
      render();
      joinRoom(code);
    } else {
      screen = 'home';
    }
  } else {
    screen = 'login';
  }

  prepCanvas($('pet-canvas'));
  render();
  requestAnimationFrame(frame);
})();
