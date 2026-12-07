// 회식 경품 추첨 미니게임 서버 (Express + Socket.io)
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { pointsForRank } = require('./games/util');
const Roulette = require('./games/roulette');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '1234';
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'state.json');

// 사회자 화면에 이 순서대로 표시된다
const GAME_CLASSES = [
  require('./games/rps'),
  require('./games/colorFind'),
  require('./games/stop10'),
  require('./games/schulte'),
  require('./games/reaction'),
  require('./games/uniqueNumber'),
];
const GAMES = Object.fromEntries(GAME_CLASSES.map((G) => [G.meta.id, G]));

// ---------------- 상태 ----------------
// store: 파일로 저장되는 데이터 / phase·game: 진행 상태(메모리)
let store = { players: {}, results: {}, prizes: [], excludeWinners: true };
try {
  if (fs.existsSync(DATA_FILE)) store = { ...store, ...JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) };
} catch (e) {
  console.error('저장 파일을 읽지 못했습니다. 새로 시작합니다.', e.message);
}

let phase = 'lobby'; // lobby | game | roulette
let game = null;
let gameTimers = [];

let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    fs.mkdir(path.dirname(DATA_FILE), { recursive: true }, () => {
      fs.writeFile(DATA_FILE, JSON.stringify(store), (err) => err && console.error('저장 실패', err.message));
    });
  }, 1000);
}

const activePlayers = () => Object.values(store.players).filter((p) => !p.kicked);
const nameOf = (id) => (store.players[id] ? store.players[id].name : '(알수없음)');

function computeScores() {
  const scores = {};
  for (const p of Object.values(store.players)) scores[p.id] = 0;
  for (const [gameId, r] of Object.entries(store.results)) {
    if (!GAMES[gameId]) continue; // 목록에서 빠진 게임의 예전 기록은 무시
    const rankedIds = new Set();
    for (const e of r.ranked) {
      rankedIds.add(e.id);
      if (e.id in scores) scores[e.id] += pointsForRank(e.rank);
    }
    for (const id of r.participants) if (!rankedIds.has(id) && id in scores) scores[id] += 1;
  }
  return scores;
}
let scoreCache = null;
const ticketsOf = (id) => 1 + ((scoreCache || computeScores())[id] || 0);

// ---------------- 브로드캐스트 ----------------
let broadcastPending = false;
function changed() {
  if (broadcastPending) return;
  broadcastPending = true;
  setTimeout(() => {
    broadcastPending = false;
    try {
      broadcast();
    } catch (e) {
      console.error('broadcast 오류', e);
    }
  }, 30);
}

const roulette = new Roulette(store, {
  players: activePlayers,
  ticketsOf,
  nameOf,
  changed,
  save,
});

function gameMeta(G) {
  const { id, name, emoji, howTo } = G.meta;
  return { id, name, emoji, howTo, done: !!store.results[id] };
}

function playerView(pid, scores, leaderboard, onlineCount) {
  const p = store.players[pid];
  const points = scores[pid] || 0;
  const view = {
    serverNow: Date.now(),
    phase,
    me: { id: p.id, name: p.name, dept: p.dept, points, tickets: 1 + points },
    playerCount: onlineCount,
    leaderboard,
    games: GAME_CLASSES.map(gameMeta),
    game: null,
    roulette: null,
  };
  if (phase === 'game' && game) view.game = { ...gameMeta(GAMES[game.id]), ...game.view(pid) };
  if (phase === 'roulette') view.roulette = roulette.view(pid);
  return view;
}

function adminView(scores, online) {
  return {
    serverNow: Date.now(),
    phase,
    games: GAME_CLASSES.map(gameMeta),
    game: phase === 'game' && game ? { ...gameMeta(GAMES[game.id]), ...game.adminView() } : null,
    roulette: roulette.adminView(),
    players: activePlayers()
      .map((p) => ({ id: p.id, name: p.name, dept: p.dept, points: scores[p.id] || 0, online: online.has(p.id) }))
      .sort((a, b) => b.points - a.points),
  };
}

function onlineIds() {
  const ids = new Set();
  for (const s of io.sockets.sockets.values()) if (s.data.playerId) ids.add(s.data.playerId);
  return ids;
}

function broadcast() {
  scoreCache = computeScores();
  const online = onlineIds();
  const leaderboard = activePlayers()
    .map((p) => ({ name: p.name, points: scoreCache[p.id] || 0 }))
    .filter((x) => x.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, 5);

  for (const s of io.sockets.sockets.values()) {
    const pid = s.data.playerId;
    if (pid && store.players[pid] && !store.players[pid].kicked) {
      s.emit('state', playerView(pid, scoreCache, leaderboard, online.size));
    }
  }
  io.to('admin').emit('admin:state', adminView(scoreCache, online));
  scoreCache = null;
}

// ---------------- 게임 제어 ----------------
function clearGame() {
  gameTimers.forEach(clearTimeout);
  gameTimers = [];
  game = null;
}

function openGame(id) {
  const G = GAMES[id];
  if (!G) return;
  clearGame();
  const ctx = {
    participants: activePlayers,
    online: () => {
      const ids = onlineIds();
      return activePlayers().filter((p) => ids.has(p.id));
    },
    nameOf,
    changed,
    later(ms, fn) {
      gameTimers.push(
        setTimeout(() => {
          try {
            fn();
          } catch (e) {
            console.error('게임 타이머 오류', e);
          }
          changed();
        }, ms),
      );
    },
    finish(result) {
      store.results[id] = result;
      save();
      changed();
    },
  };
  game = new G(ctx);
  phase = 'game';
  changed();
}

// ---------------- HTTP ----------------
const app = express();
app.set('trust proxy', true);
app.use(express.static(path.join(__dirname, 'public')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/qr.svg', async (req, res) => {
  const url = `${req.protocol}://${req.get('host')}/`;
  res.type('image/svg+xml').send(await QRCode.toString(url, { type: 'svg', margin: 1, width: 320 }));
});
app.get('/healthz', (req, res) => res.send('ok'));

const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 20000 });

// 이벤트 핸들러 오류가 서버 전체를 죽이지 않도록 감싼다
const safe = (fn) => (...args) => {
  try {
    fn(...args);
  } catch (e) {
    console.error('소켓 처리 오류', e);
  }
};
const reply = (cb, data) => typeof cb === 'function' && cb(data);

io.on('connection', (socket) => {
  // ----- 참가자 -----
  socket.on('join', safe((data, cb) => {
    data = data || {};
    if (data.playerId) {
      const p = store.players[data.playerId];
      if (!p || p.kicked) return reply(cb, { ok: false, reason: 'unknown' });
      socket.data.playerId = p.id;
      reply(cb, { ok: true, playerId: p.id });
      return changed();
    }
    const name = String(data.name || '').trim().slice(0, 12);
    const dept = String(data.dept || '').trim().slice(0, 12);
    if (!name) return reply(cb, { ok: false, reason: '이름을 입력해 주세요.' });
    const id = crypto.randomUUID();
    store.players[id] = { id, name, dept, kicked: false, joinedAt: Date.now() };
    socket.data.playerId = id;
    save();
    reply(cb, { ok: true, playerId: id });
    changed();
  }));

  socket.on('input', safe((data) => {
    const pid = socket.data.playerId;
    if (!pid || !store.players[pid] || store.players[pid].kicked) return;
    if (phase === 'game' && game && data && typeof data === 'object') game.input(pid, data);
  }));

  socket.on('disconnect', () => socket.data.playerId && changed());

  // ----- 관리자 -----
  socket.on('admin:login', safe((pw, cb) => {
    if (pw !== ADMIN_PASSWORD) return reply(cb, { ok: false });
    socket.data.admin = true;
    socket.join('admin');
    reply(cb, { ok: true });
    changed();
  }));

  const adminOn = (event, fn) =>
    socket.on(event, safe((...args) => {
      if (!socket.data.admin) return;
      fn(...args);
      changed();
    }));

  adminOn('admin:openGame', (id) => openGame(id));
  adminOn('admin:gameAction', (action) => game && game.admin(action));
  adminOn('admin:toLobby', () => {
    clearGame();
    phase = 'lobby';
  });
  adminOn('admin:openRoulette', () => {
    clearGame();
    phase = 'roulette';
  });
  adminOn('admin:setPrizes', (lines) => {
    if (Array.isArray(lines) && !roulette.adminView().spinning) roulette.setPrizes(lines);
  });
  adminOn('admin:setExclude', (on) => roulette.setExclude(on));
  adminOn('admin:draw', (index, cb) => reply(cb, roulette.draw(Number(index))));
  adminOn('admin:clearWinner', (index) => roulette.clearWinner(Number(index)));
  adminOn('admin:kick', (pid) => {
    const p = store.players[pid];
    if (!p) return;
    p.kicked = true;
    save();
    for (const s of io.sockets.sockets.values()) {
      if (s.data.playerId === pid) {
        s.emit('kicked');
        s.data.playerId = null;
      }
    }
  });
  adminOn('admin:resetAll', () => {
    clearGame();
    phase = 'lobby';
    store.players = {};
    store.results = {};
    for (const p of store.prizes) p.winnerId = null;
    save();
    for (const s of io.sockets.sockets.values()) {
      if (s.data.playerId) {
        s.emit('kicked', { reset: true });
        s.data.playerId = null;
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`🎉 서버 실행 중: http://localhost:${PORT}  (관리자: /admin, 비밀번호: ${ADMIN_PASSWORD === '1234' ? '1234 (기본값 — 배포 시 ADMIN_PASSWORD 설정 권장)' : '설정됨'})`);
});
