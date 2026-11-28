/* 섬 오르기: 위로 떠 있는 섬을 밟으며 올라가는 점프 게임.
   밟은 섬은 잠깐 흔들린 뒤 아래로 떨어지므로 빨리 다음 섬으로 점프해야 한다.
   사람마다 자기 키(2명 A/L, 3명 A/G/L, 4명 A/F/J/L)로 자기 칸에서 동시에 달린다.
   공개 함수: window.DongleGames.start({mount, gameId, players, onFinish}) -> {destroy()}
   결과: {gameId:'island-climb', scores:{id:올라간 섬 수}, winnerIds:[id,...]} */
(() => {
  'use strict';

  const GAME_ID = 'island-climb';
  const LANE_W = 240;        // 한 칸의 논리 너비
  const GRAVITY = 1900;
  const JUMP_V = 780;
  const RADIUS = 22;         // 캐릭터 반지름
  const SPEED = 95;          // 좌우로 오가는 속도
  const WOBBLE_START = 1.25; // 첫 섬들: 밟고 나서 흔들리는 시간(초)
  const WOBBLE_END = 0.5;    // 높이 올라간 뒤의 흔들리는 시간
  const FALL_START = 380;    // 첫 섬들이 떨어지는 가속도(느림)
  const FALL_END = 1900;     // 높이 올라간 뒤의 가속도(빠름)
  const GAP_MIN = 88;
  const GAP_MAX = 118;
  const COUNTDOWN = 3.2;
  const TIME_LIMIT = 60;
  const BUFFER = 0.14;       // 착지 직전에 누른 키도 인정하는 시간
  const KEY_SETS = { 1: ['A'], 2: ['A', 'L'], 3: ['A', 'G', 'L'], 4: ['A', 'F', 'J', 'L'] };
  const FONT = '"Malgun Gothic","Apple SD Gothic Neo",sans-serif';

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeLane(player, seed) {
    // 맨 아래 시작 섬은 밟아도 떨어지지 않는다.
    const ground = { x: LANE_W / 2, w: LANE_W * 0.86, y: 0, off: 0, vy: 0, t: 0, state: 'idle', n: 0, solid: true };
    return {
      player,
      rand: rng(seed),
      islands: [ground],
      lastY: 0,
      count: 0,
      cam: -64,
      p: { x: LANE_W / 2, y: 0, vy: 0, island: ground, dir: 1, alive: true, score: 0, buf: 0 }
    };
  }

  function generate(lane, upto) {
    while (lane.lastY < upto) {
      lane.count += 1;
      lane.lastY += GAP_MIN + lane.rand() * (GAP_MAX - GAP_MIN);
      const w = 92 + lane.rand() * 30;
      const x = w / 2 + 8 + lane.rand() * (LANE_W - w - 16);
      // 올라갈수록(섬 번호가 커질수록) 흔들리는 시간은 짧아지고 떨어지는 속도는 빨라진다.
      const d = Math.min(1, lane.count / 35);
      lane.islands.push({
        x, w, y: lane.lastY, off: 0, vy: 0, t: 0, state: 'idle', n: lane.count,
        wobble: WOBBLE_START + (WOBBLE_END - WOBBLE_START) * d,
        fg: FALL_START + (FALL_END - FALL_START) * d
      });
    }
  }

  const top = (i) => i.y + i.off;

  function jump(p) {
    p.vy = JUMP_V;
    p.island = null;
    p.buf = 0;
  }

  function stepLane(lane, dt, Hl) {
    for (const i of lane.islands) {
      if (i.state === 'wobble') {
        i.t += dt;
        if (i.t >= i.wobble) i.state = 'fall';
      } else if (i.state === 'fall') {
        i.vy += i.fg * dt;
        i.off -= i.vy * dt;
      }
    }
    const p = lane.p;
    if (!p.alive) return;
    p.buf = Math.max(0, p.buf - dt);
    p.x += p.dir * SPEED * dt;
    const lo = RADIUS * 0.6;
    const hi = LANE_W - RADIUS * 0.6;
    if (p.x > hi) { p.x = hi; p.dir = -1; }
    if (p.x < lo) { p.x = lo; p.dir = 1; }

    if (p.island) {
      p.y = top(p.island);
    } else {
      const prev = p.y;
      p.vy -= GRAVITY * dt;
      p.y += p.vy * dt;
      if (p.vy <= 0) {
        for (const i of lane.islands) {
          if (i.state === 'fall') continue;
          const t = top(i);
          if (prev >= t - 0.5 && p.y <= t && Math.abs(p.x - i.x) <= i.w / 2 + 4) {
            p.y = t;
            p.vy = 0;
            p.island = i;
            if (i.state === 'idle' && !i.solid) {
              i.state = 'wobble';
              i.t = 0;
              if (i.n > 0) p.score += 1;
            }
            if (p.buf > 0) jump(p);
            break;
          }
        }
      }
    }

    const target = p.y - Hl * 0.32;
    if (target > lane.cam) lane.cam += (target - lane.cam) * Math.min(1, dt * 6);
    generate(lane, lane.cam + Hl + 160);
    if (p.y < lane.cam - 30) {
      p.alive = false;
      p.island = null;
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawIsland(ctx, i, sy, time) {
    const ty = sy(top(i));
    // 흔들흔들: 밟은 뒤 떨어질 때가 가까울수록 더 크게 흔들린다.
    const prog = i.state === 'wobble' && i.wobble ? Math.min(1, Math.max(0, i.t / i.wobble)) : 0;
    const shake = i.state === 'wobble' ? Math.sin(time * 16) * (1.5 + 4.5 * prog) : 0;
    const tilt = i.state === 'wobble' ? Math.sin(time * 13) * (0.02 + 0.07 * prog) : 0;
    const x = i.x + shake;
    const hw = i.w / 2;
    ctx.save();
    ctx.translate(x, ty);
    ctx.rotate(tilt);
    ctx.translate(-x, -ty);
    ctx.globalAlpha = i.state === 'fall' ? Math.max(0, 1 + i.off / 320) : 1;
    ctx.beginPath();
    ctx.moveTo(x - hw, ty);
    ctx.lineTo(x + hw, ty);
    ctx.quadraticCurveTo(x + hw * 0.65, ty + 26, x, ty + 34);
    ctx.quadraticCurveTo(x - hw * 0.65, ty + 26, x - hw, ty);
    ctx.closePath();
    ctx.fillStyle = i.state === 'idle' ? '#a98468' : '#c58f63';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, ty, hw, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = i.state === 'idle' ? '#7fc783' : '#e0b45a';
    ctx.fill();
    ctx.restore();
  }

  function drawLane(ctx, lane, rx, ry, rw, rh, time) {
    const s = rw / LANE_W;
    const Hl = rh / s;
    const sy = (wy) => Hl - (wy - lane.cam);
    const p = lane.p;
    const pl = lane.player;
    ctx.save();
    ctx.beginPath();
    ctx.rect(rx, ry, rw, rh);
    ctx.clip();
    ctx.translate(rx, ry);
    ctx.scale(s, s);

    const g = ctx.createLinearGradient(0, 0, 0, Hl);
    g.addColorStop(0, '#cdbff3');
    g.addColorStop(1, '#f3ecff');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, LANE_W, Hl);
    // 천천히 내려가는 구름
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    for (let k = 0; k < 4; k++) {
      const span = Hl + 120;
      const cy = ((((k * 190 - lane.cam * 0.25) % span) + span) % span) - 40;
      const cx = (k * 97 + 30) % LANE_W;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 34, 11, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 20, cy - 7, 20, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const i of lane.islands) {
      const ty = sy(top(i));
      if (ty < -50 || ty > Hl + 60) continue;
      drawIsland(ctx, i, sy, time);
    }

    if (p.alive) {
      const feet = sy(p.y);
      const pose = p.island ? 0 : Math.min(1, Math.abs(p.vy) / JUMP_V);
      const art = window.DongleArt;
      if (art && art.draw) {
        try {
          art.draw(ctx, { x: p.x, y: feet - RADIUS * 0.88, size: RADIUS, color: pl.color, snacks: pl.snacks, pose, time });
        } catch (e) { /* 아래 대체 그림 */ }
      } else {
        ctx.fillStyle = pl.color;
        ctx.beginPath();
        ctx.arc(p.x, feet - RADIUS, RADIUS, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 윗줄: 이름과 올라간 섬 수
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.fillRect(0, 0, LANE_W, 34);
    ctx.fillStyle = '#2f2a45';
    ctx.font = `800 16px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(pl.name, 10, 17);
    ctx.textAlign = 'right';
    ctx.fillText(`${p.score}섬`, LANE_W - 10, 17);

    // 아랫줄: 내 키
    const bw = 64;
    roundRect(ctx, LANE_W / 2 - bw / 2, Hl - 34, bw, 26, 8);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#2f2a45';
    ctx.stroke();
    ctx.fillStyle = '#2f2a45';
    ctx.textAlign = 'center';
    ctx.font = `900 16px ${FONT}`;
    ctx.fillText(`키 ${lane.key}`, LANE_W / 2, Hl - 21);

    if (!p.alive) {
      ctx.fillStyle = 'rgba(47,42,69,0.55)';
      ctx.fillRect(0, 34, LANE_W, Hl - 34);
      ctx.fillStyle = '#fff';
      ctx.font = `900 30px ${FONT}`;
      ctx.fillText('추락!', LANE_W / 2, Hl * 0.42);
      ctx.font = `800 18px ${FONT}`;
      ctx.fillText(`${p.score}섬 올랐어요`, LANE_W / 2, Hl * 0.42 + 34);
    }
    ctx.restore();
  }

  function start(options) {
    const opts = options || {};
    const mount = opts.mount;
    const players = (Array.isArray(opts.players) ? opts.players : []).slice(0, 4);
    const onFinish = typeof opts.onFinish === 'function' ? opts.onFinish : () => {};
    if (!mount || !players.length) return { destroy() {} };

    const keys = KEY_SETS[Math.max(1, Math.min(4, players.length))];
    const seed = (Date.now() & 0xffff) + 17;
    const lanes = players.map((pl, i) => {
      const lane = makeLane(pl, seed);
      lane.key = keys[i];
      return lane;
    });

    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;touch-action:manipulation;';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '섬 오르기 경기 화면');
    mount.replaceChildren(canvas);
    const ctx = canvas.getContext('2d');
    let W = 0;
    let H = 0;
    let dpr = 1;

    let cols = lanes.length;
    let rows = 1;
    let cw = 0;
    let ch = 0;

    // 좁은 화면(폰)에서는 3~4명을 2×2로 놓아 칸을 크게 쓴다.
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(280, mount.clientWidth || 640);
      cols = W < 560 && lanes.length > 2 ? 2 : lanes.length;
      rows = Math.ceil(lanes.length / cols);
      const maxH = rows > 1 ? 780 : 620;
      H = Math.round(Math.max(380, Math.min(window.innerHeight * (rows > 1 ? 0.78 : 0.7), maxH)));
      cw = W / cols;
      ch = H / rows;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.height = H + 'px';
    }
    resize();

    let phase = 'count';
    let clock = 0;      // 카운트다운과 경기 시간
    let endClock = 0;
    let finished = false;
    let destroyed = false;
    let raf = 0;
    let last = 0;
    const held = new Set();

    // 카운트다운 동안 보이는 첫 장면을 만든다.
    lanes.forEach((l) => generate(l, 700));

    function press(i) {
      if (phase !== 'play' || destroyed) return;
      const p = lanes[i].p;
      if (!p.alive) return;
      if (p.island) jump(p);
      else p.buf = BUFFER;
    }

    const ac = new AbortController();
    const sig = { signal: ac.signal };
    window.addEventListener('keydown', (e) => {
      if (e.repeat || held.has(e.code)) return;
      const i = keys.findIndex((k) => e.code === 'Key' + k);
      if (i < 0 || i >= lanes.length) return;
      held.add(e.code);
      e.preventDefault();
      press(i);
    }, sig);
    window.addEventListener('keyup', (e) => held.delete(e.code), sig);
    window.addEventListener('blur', () => held.clear(), sig);
    window.addEventListener('resize', resize, sig);
    canvas.addEventListener('pointerdown', (e) => {
      const r = canvas.getBoundingClientRect();
      const col = Math.min(cols - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * cols)));
      const row = Math.min(rows - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * rows)));
      const i = row * cols + col;
      if (i < lanes.length) press(i);
    }, sig);

    function finish() {
      if (finished || destroyed) return;
      finished = true;
      const scores = {};
      lanes.forEach((l) => { scores[l.player.id] = l.p.score; });
      const best = Math.max(...Object.values(scores));
      const winnerIds = lanes.filter((l) => l.p.score === best).map((l) => l.player.id);
      onFinish({ gameId: GAME_ID, scores, winnerIds });
    }

    function frame(now) {
      if (destroyed) return;
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      const time = now / 1000;
      clock += dt;

      const Hl = ch / (cw / LANE_W);
      if (phase === 'count' && clock >= COUNTDOWN) {
        phase = 'play';
        clock = 0;
      }
      if (phase === 'play') {
        lanes.forEach((l) => stepLane(l, dt, Hl));
        if (lanes.every((l) => !l.p.alive) || clock >= TIME_LIMIT) {
          phase = 'end';
          endClock = 0;
        }
      } else if (phase === 'end') {
        endClock += dt;
        lanes.forEach((l) => stepLane(l, dt, Hl));
        if (endClock > 1.4) finish();
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      lanes.forEach((l, i) => {
        drawLane(ctx, l, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch, time);
      });
      ctx.fillStyle = 'rgba(47,42,69,0.35)';
      for (let c = 1; c < cols; c++) ctx.fillRect(c * cw - 1, 0, 2, H);
      for (let r = 1; r < rows; r++) ctx.fillRect(0, r * ch - 1, W, 2);

      // 가운데 안내
      const fs = Math.min(W, 640);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (phase === 'count') {
        const n = Math.ceil(COUNTDOWN - clock - 0.2);
        ctx.fillStyle = 'rgba(47,42,69,0.45)';
        ctx.fillRect(0, H * 0.28, W, H * 0.3);
        ctx.fillStyle = '#fff';
        ctx.font = `900 ${Math.round(fs * 0.16)}px ${FONT}`;
        ctx.fillText(n > 0 ? String(n) : 'GO!', W / 2, H * 0.38);
        ctx.font = `800 ${Math.round(fs * 0.04)}px ${FONT}`;
        ctx.fillText('내 키로 점프! 밟은 섬은 곧 떨어져요', W / 2, H * 0.51);
      } else if (phase === 'play') {
        const left = Math.max(0, Math.ceil(TIME_LIMIT - clock));
        ctx.fillStyle = 'rgba(47,42,69,0.78)';
        roundRect(ctx, W / 2 - 40, 38, 80, 28, 14);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = `800 16px ${FONT}`;
        ctx.fillText(`${left}초`, W / 2, 52);
        if (clock < 1.2) {
          ctx.font = `900 ${Math.round(fs * 0.1)}px ${FONT}`;
          ctx.strokeStyle = 'rgba(47,42,69,0.7)';
          ctx.lineWidth = 6;
          ctx.strokeText('GO!', W / 2, H * 0.38);
          ctx.fillText('GO!', W / 2, H * 0.38);
        }
      } else if (phase === 'end') {
        ctx.fillStyle = 'rgba(47,42,69,0.55)';
        ctx.fillRect(0, H * 0.4, W, H * 0.16);
        ctx.fillStyle = '#fff';
        ctx.font = `900 ${Math.round(fs * 0.09)}px ${FONT}`;
        ctx.fillText('경기 끝!', W / 2, H * 0.48);
      }
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    return {
      destroy() {
        destroyed = true;
        cancelAnimationFrame(raf);
        ac.abort();
        held.clear();
        if (canvas.parentNode === mount) mount.removeChild(canvas);
      }
    };
  }

  window.DongleGames = { start, gameIds: [GAME_ID] };
})();
