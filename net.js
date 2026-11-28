/* 방 연결 (서버 없이 PeerJS 공개 중계 서버로 기기끼리 직접 연결)
   방장이 방 코드(4글자)로 방을 만들고, 다른 사람은 코드로 들어온다.
   방장이 허브가 되어 모든 메시지를 다른 참가자에게 전달한다.
   window.FQNet.host(profile, handlers) / window.FQNet.join(code, profile, handlers)
   handlers: {onRoster(players), onMsg(msg), onClose(), onError(err)}
   반환(Promise): {code, id, isHost, send(msg), close(), roster(), setLocked(bool)} */
(() => {
  'use strict';

  const PREFIX = 'fqroom-';
  const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const MAX_PLAYERS = 4;

  function makeCode() {
    let s = '';
    for (let i = 0; i < 4; i++) s += CHARS[Math.floor(Math.random() * CHARS.length)];
    return s;
  }

  function clean(p) {
    const name = String((p && p.name) || '').trim().slice(0, 8) || '손님';
    const color = /^#[0-9a-fA-F]{6}$/.test(p && p.color) ? p.color : '#EA8A60';
    const snacks = Math.max(0, Math.min(3, Math.floor(Number(p && p.snacks)) || 0));
    return { name, color, snacks };
  }

  function ready() {
    return typeof window.Peer === 'function';
  }

  function host(profile, h) {
    h = h || {};
    return new Promise((resolve, reject) => {
      if (!ready()) { reject(new Error('peerjs-missing')); return; }
      let tries = 0;
      const open = () => {
        const code = makeCode();
        const peer = new window.Peer(PREFIX + code);
        let settled = false;
        peer.on('error', (e) => {
          if (!settled && e && e.type === 'unavailable-id' && tries++ < 6) {
            try { peer.destroy(); } catch (x) { /* 무시 */ }
            open();
            return;
          }
          if (!settled) { settled = true; reject(e); } else if (h.onError) h.onError(e);
        });
        peer.on('open', () => {
          settled = true;
          const conns = new Map();
          const roster = [Object.assign({ id: 'h' }, clean(profile))];
          let locked = false;

          const toAll = (m, exceptId) => {
            conns.forEach((c, id) => { if (id !== exceptId && c.open) c.send(m); });
          };
          const pushRoster = () => {
            toAll({ t: 'roster', players: roster });
            if (h.onRoster) h.onRoster(roster.slice());
          };

          peer.on('connection', (conn) => {
            conn.on('data', (d) => {
              if (!d || typeof d !== 'object') return;
              if (d.t === 'hello') {
                if (locked) { conn.send({ t: 'busy' }); setTimeout(() => conn.close(), 300); return; }
                if (roster.length >= MAX_PLAYERS) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 300); return; }
                conns.set(conn.peer, conn);
                roster.push(Object.assign({ id: conn.peer }, clean(d)));
                conn.send({ t: 'welcome', id: conn.peer });
                pushRoster();
                return;
              }
              if (!conns.has(conn.peer)) return;
              d.from = conn.peer;
              toAll(d, conn.peer);
              if (h.onMsg) h.onMsg(d);
            });
            conn.on('close', () => {
              if (!conns.has(conn.peer)) return;
              conns.delete(conn.peer);
              const i = roster.findIndex((p) => p.id === conn.peer);
              if (i >= 0) roster.splice(i, 1);
              const left = { t: 'left', id: conn.peer };
              toAll(left);
              if (h.onMsg) h.onMsg(left);
              pushRoster();
            });
          });
          peer.on('disconnected', () => { try { peer.reconnect(); } catch (x) { /* 무시 */ } });

          resolve({
            code,
            id: 'h',
            isHost: true,
            roster: () => roster.slice(),
            setLocked: (v) => { locked = Boolean(v); },
            send: (m) => { m.from = 'h'; toAll(m); },
            close: () => { try { peer.destroy(); } catch (x) { /* 무시 */ } }
          });
        });
      };
      open();
    });
  }

  function join(code, profile, h) {
    h = h || {};
    return new Promise((resolve, reject) => {
      if (!ready()) { reject(new Error('peerjs-missing')); return; }
      const peer = new window.Peer();
      let settled = false;
      let timer = 0;
      const fail = (e) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          try { peer.destroy(); } catch (x) { /* 무시 */ }
          reject(e);
        } else if (h.onError) h.onError(e);
      };
      peer.on('error', fail);
      peer.on('open', (myId) => {
        const conn = peer.connect(PREFIX + String(code).toUpperCase(), { reliable: true });
        timer = setTimeout(() => fail(new Error('timeout')), 12000);
        conn.on('open', () => conn.send(Object.assign({ t: 'hello' }, clean(profile))));
        conn.on('data', (d) => {
          if (!d || typeof d !== 'object') return;
          if (d.t === 'welcome') {
            settled = true;
            clearTimeout(timer);
            resolve({
              code: String(code).toUpperCase(),
              id: myId,
              isHost: false,
              roster: () => [],
              setLocked: () => {},
              send: (m) => { if (conn.open) conn.send(m); },
              close: () => { try { peer.destroy(); } catch (x) { /* 무시 */ } }
            });
            return;
          }
          if (d.t === 'full' || d.t === 'busy') { fail(new Error(d.t)); return; }
          if (d.t === 'roster') { if (h.onRoster) h.onRoster(d.players || []); return; }
          if (h.onMsg) h.onMsg(d);
        });
        conn.on('close', () => { if (settled && h.onClose) h.onClose(); else fail(new Error('closed')); });
      });
    });
  }

  window.FQNet = { host, join, available: ready, MAX_PLAYERS };
})();
