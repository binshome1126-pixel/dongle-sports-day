/* 섬 오르기: 위로 떠 있는 섬을 밟으며 올라가는 멀티플레이 점프 게임.
   방향키(← →)로 움직이고 스페이스로 점프한다. (폰은 화면 버튼)
   밟은 섬은 흔들리다가 떨어지므로 빨리 다음 섬으로 올라가야 한다.
   각자 자기 기기에서 자기 캐릭터를 조작하고, 서로의 위치를 메시지로 주고받아 한 화면에 함께 보여 준다.
   공개 함수:
     window.DongleGames.start({mount, gameId, players, localId, seed, send, onFinish}) -> {destroy(), receive(msg)}
       players: [{id,name,color,snacks}], localId: 내 id, seed: 모두 같은 섬 배치를 만드는 숫자,
       send(msg): 다른 참가자에게 보내는 함수(혼자면 없어도 됨), receive(msg): 받은 메시지를 넣는다.
   결과: {gameId:'island-climb', scores:{id:올라간 섬 수}, winnerIds:[id,...]}
   방장(players[0])이 끝을 정해서 모두에게 알린다. */
(() => {
  'use strict';

  const GAME_ID = 'island-climb';
  const LANE_W = 240;        // 한 칸의 논리 너비
  const GRAVITY = 1900;
  const JUMP_V = 780;
  const RADIUS = 22;         // 캐릭터 반지름
  const MOVE = 150;          // 좌우 이동 속도(섬 위와 공중 모두)
  const EDGE = 8;            // 섬 위에서는 가장자리를 넘어 걷지 않는다
  const BUFFER = 0.12;       // 착지 직전에 누른 점프도 받아 준다
  const WOBBLE_START = 1.7;  // 첫 섬들: 밟고 나서 흔들리는 시간(초)
  const WOBBLE_END = 0.6;    // 높이 올라간 뒤의 흔들리는 시간
  const FALL_START = 320;    // 첫 섬들이 떨어지는 가속도(느림)
  const FALL_END = 1900;     // 높이 올라간 뒤의 가속도(빠름)
  const GAP_MIN = 84;        // 섬 사이 세로 간격
  const COUNTDOWN = 3.2;
  const TIME_LIMIT = 60;
  const MAX_LANE_PX = 320;   // 한 칸의 최대 화면 너비
  const SEND_EVERY = 0.066;  // 내 상태를 보내는 간격(초)
  const STALE = 5;           // 이 시간 동안 소식이 없으면 나간 것으로 본다
  const FONT = '"Malgun Gothic","Apple SD Gothic Neo",sans-serif';
  const KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    Space: 'jump', ArrowUp: 'jump', KeyW: 'jump'
  };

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
      prevC: ground.x,
      cam: -64,
      lastMsg: 0,
      tx: ground.x,
      ty: 0,
      p: { x: ground.x, y: 0, vy: 0, island: ground, dir: 1, alive: true, score: 0, buf: 0 }
    };
  }

  // 모두 같은 seed로 같은 순서의 난수를 쓰므로 모든 기기에서 섬 배치가 같다.
  // 올라갈수록 섬이 좁아지고, 다음 섬이 점프로 닿는 한계에 가깝게 멀어진다.
  function generate(lane, upto) {
    while (lane.lastY < upto) {
      lane.count += 1;
      const d = Math.min(1, lane.count / 35);
      const gap = GAP_MIN + 16 * d + lane.rand() * 22;
      const w = 108 - 36 * d + lane.rand() * 14;
      const air = (JUMP_V + Math.sqrt(JUMP_V * JUMP_V - 2 * GRAVITY * gap)) / GRAVITY;
      const reach = MOVE * air;
      const maxOff = reach * (0.5 + 0.8 * d);
      const off = 24 + lane.rand() * Math.max(0, maxOff - 24);
      const minC = w / 2 + 6;
      const maxC = LANE_W - w / 2 - 6;
      let side = lane.rand() < 0.5 ? -1 : 1;
      let c = lane.prevC + side * off;
      if (c < minC || c > maxC) {
        side = -side;
        c = lane.prevC + side * off;
      }
      c = Math.max(minC, Math.min(maxC, c));
      lane.prevC = c;
      lane.lastY += gap;
      lane.islands.push({
        x: c, w, y: lane.lastY, off: 0, vy: 0, t: 0, state: 'idle', n: lane.count,
        wobble: WOBBLE_START + (WOBBLE_END - WOBBLE_START) * d,
        fg: FALL_START + (FALL_END - FALL_START) * d
      });
    }
  }

  const top = (i) => i.y + i.off;

  function stepIslands(lane, dt) {
    for (const i of lane.islands) {
      if (i.state === 'wobble') {
        i.t += dt;
        if (i.t >= i.wobble) i.state = 'fall';
      } else if (i.state === 'fall') {
        i.vy += i.fg * dt;
        i.off -= i.vy * dt;
      }
    }
  }

  function updateCam(lane, dt, Hl) {
    const target = lane.p.y - Hl * 0.32;
    if (target > lane.cam) lane.cam += (target - lane.cam) * Math.min(1, dt * 6);
    generate(lane, lane.cam + Hl + 160);
  }

  function jump(p) {
    p.vy = JUMP_V;
    p.island = null;
    p.buf = 0;
  }

  // 내 캐릭터: 키 입력으로 움직인다.
  function stepLocal(lane, dt, input, Hl) {
    stepIslands(lane, dt);
    const p = lane.p;
    if (!p.alive) return;
    const mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (mx) p.dir = mx;
    p.buf = Math.max(0, p.buf - dt);

    if (p.island) {
      const i = p.island;
      const lo = i.x - i.w / 2 + EDGE;
      const hi = i.x + i.w / 2 - EDGE;
      p.x = Math.max(lo, Math.min(hi, p.x + mx * MOVE * dt));
      p.y = top(i);
      if (p.buf > 0) jump(p);
    } else {
      const prev = p.y;
      p.x = Math.max(RADIUS * 0.6, Math.min(LANE_W - RADIUS * 0.6, p.x + mx * MOVE * dt));
      p.vy -= GRAVITY * dt;
      p.y += p.vy * dt;
      if (p.vy <= 0) {
        for (const i of lane.islands) {
          if (i.state === 'fall') continue;
          const t = top(i);
          if (prev >= t - 0.5 && p.y <= t && Math.abs(p.x - i.x) <= i.w / 2 + 2) {
            p.y = t;
            p.vy = 0;
            p.island = i;
            p.x = Math.max(i.x - i.w / 2 + EDGE, Math.min(i.x + i.w / 2 - EDGE, p.x));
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
    updateCam(lane, dt, Hl);
    if (p.y < lane.cam - 30) {
      p.alive = false;
      p.island = null;
    }
  }

  // 다른 사람 캐릭터: 받은 위치를 따라간다. 섬 흔들림과 낙하는 같은 규칙으로 직접 계산한다.
  function stepRemote(lane, dt, Hl) {
    stepIslands(lane, dt);
    const p = lane.p;
    const k = Math.min(1, dt * 16);
    p.x += (lane.tx - p.x) * k;
    p.y += (lane.ty - p.y) * k;
    if (p.alive || lane.ty > lane.cam) updateCam(lane, dt, Hl);
  }

  function applyState(lane, m, now) {
    const p = lane.p;
    lane.lastMsg = now;
    lane.tx = Number(m.x) || 0;
    lane.ty = Number(m.y) || 0;
    p.vy = Number(m.vy) || 0;
    p.dir = m.d < 0 ? -1 : 1;
    p.score = Math.max(0, Math.floor(Number(m.s) || 0));
    if (!m.a) { p.alive = false; p.island = null; return; }
    if (m.n >= 0) {
      let isl = lane.islands.find((i) => i.n === m.n);
      while (!isl && lane.count < m.n) { generate(lane, lane.lastY + 1); isl = lane.islands.find((i) => i.n === m.n); }
      if (isl) {
        p.island = isl;
        if (isl.state === 'idle' && !isl.solid) { isl.state = 'wobble'; isl.t = 0; }
      }
    } else {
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

  function drawLane(ctx, lane, rx, ry, rw, rh, time, isMe) {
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
      // 보고 있는 방향 표시
      const ax = p.x + p.dir * (RADIUS + 14);
      const ay = feet - RADIUS;
      ctx.fillStyle = 'rgba(47,42,69,0.6)';
      ctx.beginPath();
      ctx.moveTo(ax + p.dir * 9, ay);
      ctx.lineTo(ax - p.dir * 3, ay - 8);
      ctx.lineTo(ax - p.dir * 3, ay + 8);
      ctx.closePath();
      ctx.fill();
    }

    // 윗줄: 이름과 올라간 섬 수
    ctx.fillStyle = isMe ? 'rgba(255,243,194,0.95)' : 'rgba(255,255,255,0.82)';
    ctx.fillRect(0, 0, LANE_W, 34);
    ctx.fillStyle = '#2f2a45';
    ctx.font = `800 16px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(isMe ? `${pl.name} (나)` : pl.name, 10, 17);
    ctx.textAlign = 'right';
    ctx.fillText(`${p.score}섬`, LANE_W - 10, 17);

    if (!p.alive) {
      ctx.fillStyle = 'rgba(47,42,69,0.55)';
      ctx.fillRect(0, 34, LANE_W, Hl - 34);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.font = `900 30px ${FONT}`;
      ctx.fillText('추락!', LANE_W / 2, Hl * 0.42);
      ctx.font = `800 18px ${FONT}`;
      ctx.fillText(`${p.score}섬 올랐어요`, LANE_W / 2, Hl * 0.42 + 34);
    }
    ctx.restore();
    if (isMe) {
      ctx.save();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#6f50bf';
      ctx.strokeRect(rx + 2, ry + 2, rw - 4, rh - 4);
      ctx.restore();
    }
  }

  function start(options) {
    const opts = options || {};
    const mount = opts.mount;
    const players = (Array.isArray(opts.players) ? opts.players : []).slice(0, 4);
    const onFinish = typeof opts.onFinish === 'function' ? opts.onFinish : () => {};
    const send = typeof opts.send === 'function' ? opts.send : null;
    if (!mount || !players.length) return { destroy() {}, receive() {} };

    const localId = opts.localId;
    const isHost = players[0].id === localId;           // 방장이 끝을 정한다
    const seed = (Number(opts.seed) || Date.now()) & 0x7fffffff;
    const lanes = players.map((pl) => makeLane(pl, seed));
    const mine = lanes.find((l) => l.player.id === localId) || null;

    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;align-items:stretch;';
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;touch-action:none;';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '섬 오르기 경기 화면');
    const hint = document.createElement('p');
    hint.className = 'fq-hint';
    hint.textContent = '← → 로 움직이고, Space 로 점프!';
    const pad = document.createElement('div');
    pad.className = 'fq-pad';
    const btn = (cls, text, label) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = text;
      b.setAttribute('aria-label', label);
      return b;
    };
    const bLeft = btn('fq-btn', '◀', '왼쪽으로 이동');
    const bRight = btn('fq-btn', '▶', '오른쪽으로 이동');
    const bJump = btn('fq-btn fq-jump', '점프', '점프');
    pad.append(bLeft, bRight, bJump);
    wrap.append(canvas, hint, pad);
    mount.replaceChildren(wrap);
    const ctx = canvas.getContext('2d');

    let W = 0;
    let H = 0;
    let dpr = 1;
    let cols = lanes.length;
    let rows = 1;
    let cw = 0;
    let ch = 0;
    let x0 = 0;

    // 좁은 화면에서는 3~4명을 2×2로 놓아 칸을 크게 쓴다. 칸은 너무 넓어지지 않게 가운데로 모은다.
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(280, mount.clientWidth || 640);
      cols = W < 560 && lanes.length > 2 ? 2 : lanes.length;
      rows = Math.ceil(lanes.length / cols);
      H = Math.round(Math.max(380, Math.min(window.innerHeight * (rows > 1 ? 0.72 : 0.7), rows > 1 ? 740 : 620)));
      cw = Math.min(W / cols, MAX_LANE_PX);
      ch = H / rows;
      x0 = (W - cw * cols) / 2;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.height = H + 'px';
    }
    resize();

    let phase = 'count';
    let clock = 0;
    let endClock = 0;
    let finished = false;
    let destroyed = false;
    let raf = 0;
    let last = 0;
    let sendT = 0;
    let now = 0;
    const input = { left: false, right: false };

    lanes.forEach((l) => generate(l, 700));

    function jumpPress() {
      if (phase !== 'play' || destroyed || !mine || !mine.p.alive) return;
      if (mine.p.island) jump(mine.p);
      else mine.p.buf = BUFFER;
    }

    const ac = new AbortController();
    const sig = { signal: ac.signal };
    window.addEventListener('keydown', (e) => {
      const k = KEYMAP[e.code];
      if (!k) return;
      e.preventDefault();
      if (k === 'jump') { if (!e.repeat) jumpPress(); } else input[k] = true;
    }, sig);
    window.addEventListener('keyup', (e) => {
      const k = KEYMAP[e.code];
      if (k === 'left' || k === 'right') input[k] = false;
    }, sig);
    window.addEventListener('blur', () => { input.left = false; input.right = false; }, sig);
    window.addEventListener('resize', resize, sig);

    // 화면 버튼(폰): 누르고 있는 동안 이동, 누르면 점프
    const hold = (el, key) => {
      const on = (e) => { e.preventDefault(); input[key] = true; };
      const off = () => { input[key] = false; };
      el.addEventListener('pointerdown', on, sig);
      el.addEventListener('pointerup', off, sig);
      el.addEventListener('pointerleave', off, sig);
      el.addEventListener('pointercancel', off, sig);
    };
    hold(bLeft, 'left');
    hold(bRight, 'right');
    bJump.addEventListener('pointerdown', (e) => { e.preventDefault(); jumpPress(); }, sig);

    function results() {
      const scores = {};
      lanes.forEach((l) => { scores[l.player.id] = l.p.score; });
      const best = Math.max(...Object.values(scores));
      const winnerIds = lanes.filter((l) => l.p.score === best).map((l) => l.player.id);
      return { gameId: GAME_ID, scores, winnerIds };
    }

    function finish(result) {
      if (finished || destroyed) return;
      finished = true;
      onFinish(result);
    }

    function receive(m) {
      if (!m || destroyed) return;
      if (m.t === 'st') {
        const lane = lanes.find((l) => l.player.id === m.id);
        if (lane && lane !== mine) applyState(lane, m, now);
      } else if (m.t === 'left') {
        const lane = lanes.find((l) => l.player.id === m.id);
        if (lane && lane !== mine) { lane.p.alive = false; lane.p.island = null; }
      } else if (m.t === 'end' && !isHost) {
        const r = m.result;
        if (r && r.scores) finish({ gameId: GAME_ID, scores: r.scores, winnerIds: r.winnerIds || [] });
      }
    }

    function frame(ts) {
      if (destroyed) return;
      const dt = Math.min(0.05, last ? (ts - last) / 1000 : 0.016);
      last = ts;
      const time = ts / 1000;
      clock += dt;
      now += dt;
      const Hl = ch / (cw / LANE_W);

      if (phase === 'count' && clock >= COUNTDOWN) {
        phase = 'play';
        clock = 0;
      }
      if (phase === 'play' || phase === 'end') {
        lanes.forEach((l) => {
          if (l === mine) stepLocal(l, dt, input, Hl);
          else stepRemote(l, dt, Hl);
        });
        // 오래 소식이 없는 사람은 나간 것으로 본다
        if (phase === 'play') {
          lanes.forEach((l) => {
            if (l !== mine && l.p.alive && now - l.lastMsg > STALE + COUNTDOWN && send) {
              l.p.alive = false;
              l.p.island = null;
            }
          });
        }
      }
      if (phase === 'play') {
        if (send && mine) {
          sendT += dt;
          if (sendT >= SEND_EVERY) {
            sendT = 0;
            const p = mine.p;
            send({ t: 'st', id: mine.player.id, x: +p.x.toFixed(1), y: +p.y.toFixed(1), vy: Math.round(p.vy), d: p.dir, n: p.island ? p.island.n : -1, a: p.alive ? 1 : 0, s: p.score });
          }
        }
        if (lanes.every((l) => !l.p.alive) || clock >= TIME_LIMIT) {
          phase = 'end';
          endClock = 0;
          if (send && mine) {
            const p = mine.p;
            send({ t: 'st', id: mine.player.id, x: p.x, y: p.y, vy: 0, d: p.dir, n: p.island ? p.island.n : -1, a: p.alive ? 1 : 0, s: p.score });
          }
        }
      } else if (phase === 'end') {
        endClock += dt;
        if (isHost) {
          if (endClock > 1.4) {
            const r = results();
            if (send) send({ t: 'end', result: r });
            finish(r);
          }
        } else if (endClock > 6) {
          finish(results()); // 방장의 알림이 오지 않으면 내 화면 기준으로 끝낸다
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#e9e3f8';
      ctx.fillRect(0, 0, W, H);
      lanes.forEach((l, i) => {
        drawLane(ctx, l, x0 + (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch, time, l === mine);
      });
      ctx.fillStyle = 'rgba(47,42,69,0.35)';
      for (let c = 1; c < cols; c++) ctx.fillRect(x0 + c * cw - 1, 0, 2, H);
      for (let r = 1; r < rows; r++) ctx.fillRect(x0, r * ch - 1, cw * cols, 2);

      const fs = Math.min(cw * cols, 640);
      const cx = W / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (phase === 'count') {
        const n = Math.ceil(COUNTDOWN - clock - 0.2);
        ctx.fillStyle = 'rgba(47,42,69,0.45)';
        ctx.fillRect(x0, H * 0.28, cw * cols, H * 0.3);
        ctx.fillStyle = '#fff';
        ctx.font = `900 ${Math.round(fs * 0.16)}px ${FONT}`;
        ctx.fillText(n > 0 ? String(n) : 'GO!', cx, H * 0.38);
        ctx.font = `800 ${Math.round(Math.max(14, fs * 0.04))}px ${FONT}`;
        ctx.fillText('← → 이동, Space 점프! 밟은 섬은 곧 떨어져요', cx, H * 0.51);
      } else if (phase === 'play') {
        const left = Math.max(0, Math.ceil(TIME_LIMIT - clock));
        ctx.fillStyle = 'rgba(47,42,69,0.78)';
        roundRect(ctx, cx - 40, 38, 80, 28, 14);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = `800 16px ${FONT}`;
        ctx.fillText(`${left}초`, cx, 52);
        if (clock < 1.2) {
          ctx.font = `900 ${Math.round(fs * 0.1)}px ${FONT}`;
          ctx.strokeStyle = 'rgba(47,42,69,0.7)';
          ctx.lineWidth = 6;
          ctx.strokeText('GO!', cx, H * 0.38);
          ctx.fillText('GO!', cx, H * 0.38);
        }
      } else if (phase === 'end') {
        ctx.fillStyle = 'rgba(47,42,69,0.55)';
        ctx.fillRect(x0, H * 0.4, cw * cols, H * 0.16);
        ctx.fillStyle = '#fff';
        ctx.font = `900 ${Math.round(fs * 0.09)}px ${FONT}`;
        ctx.fillText('경기 끝!', cx, H * 0.48);
      }
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    return {
      receive,
      destroy() {
        destroyed = true;
        cancelAnimationFrame(raf);
        ac.abort();
        input.left = false;
        input.right = false;
        if (wrap.parentNode === mount) mount.removeChild(wrap);
      }
    };
  }

  window.DongleGames = { start, gameIds: [GAME_ID], _sim: { makeLane, generate, stepLocal, jump, top, MOVE, JUMP_V, GRAVITY } };
})();
