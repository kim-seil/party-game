// 부하/흐름 테스트: 가짜 참가자 N명 + 사회자 봇이 전체 행사를 자동 진행
// 사용법: (서버 실행 후) node scripts/loadtest.js [URL] [인원]
//   예) node scripts/loadtest.js http://localhost:3000 50
// ⚠️ 테스트 참가자가 서버에 남으므로, 끝나면 사회자 화면에서 [전체 초기화] 하세요.
const { io } = require('socket.io-client');

const URL = process.argv[2] || 'http://localhost:3000';
const N = Number(process.argv[3] || 50);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '1234';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

const bots = [];
let maxLatency = 0;

function makeBot(i) {
  return new Promise((resolve, reject) => {
    const s = io(URL, { transports: ['websocket'], forceNew: true });
    const bot = { s, i, last: null, did: new Set(), states: 0 };
    s.on('connect', () => {
      s.emit('join', { name: `테스트${i + 1}`, dept: `${(i % 5) + 1}팀` }, (res) => (res.ok ? resolve(bot) : reject(res)));
    });
    s.on('connect_error', reject);
    s.on('state', (v) => {
      bot.states++;
      maxLatency = Math.max(maxLatency, Math.abs(Date.now() - v.serverNow));
      bot.last = v;
      act(bot, v);
    });
  });
}

// 각 게임 상태에 맞춰 사람처럼 행동
function act(bot, v) {
  const g = v.game;
  if (v.phase !== 'game' || !g) return;
  const key = `${g.id}-${g.stage}-${g.round}`;
  if (bot.did.has(key)) return;
  if (g.id === 'rps' && g.stage === 'pick' && g.isAlive) {
    bot.did.add(key);
    setTimeout(() => bot.s.emit('input', { hand: ['rock', 'paper', 'scissors'][rand(0, 2)] }), rand(500, 5000));
  } else if (g.id === 'colorFind' && g.stage === 'play') {
    bot.did.add(key);
    let score = 0;
    const t = setInterval(() => bot.s.emit('input', { score: ++score }), rand(700, 2500));
    setTimeout(() => clearInterval(t), 29000);
  } else if (g.id === 'stop10' && g.stage === 'play') {
    bot.did.add(key);
    setTimeout(() => bot.s.emit('input', { ms: rand(8500, 11500) }), rand(12000, 25000));
  } else if (g.id === 'schulte' && g.stage === 'play') {
    bot.did.add(key);
    const ms = rand(15000, 70000);
    // 60초 안에 못 끝낸 봇은 진행도 제출
    if (ms < 58000) setTimeout(() => bot.s.emit('input', { ms }), ms);
    else setTimeout(() => bot.s.emit('input', { progress: rand(10, 24) }), 60200);
  } else if (g.id === 'reaction' && g.stage === 'play') {
    bot.did.add(key);
    setTimeout(() => bot.s.emit('input', { times: [rand(180, 450), rand(180, 450), Math.random() < 0.1 ? 1000 : rand(180, 450)] }), rand(5000, 15000));
  } else if (g.id === 'unique' && g.stage === 'play') {
    bot.did.add(key);
    setTimeout(() => bot.s.emit('input', { n: rand(1, 20) }), rand(1000, 12000));
  }
}

function adminBot() {
  return new Promise((resolve, reject) => {
    const s = io(URL, { transports: ['websocket'], forceNew: true });
    const admin = { s, last: null };
    s.on('admin:state', (st) => { admin.last = st; });
    s.on('connect', () => s.emit('admin:login', ADMIN_PASSWORD, (r) => (r.ok ? resolve(admin) : reject(new Error('관리자 로그인 실패')))));
  });
}

async function waitFor(admin, pred, label, timeout = 60000) {
  const t0 = Date.now();
  while (!(admin.last && pred(admin.last))) {
    if (Date.now() - t0 > timeout) throw new Error(`시간 초과: ${label}`);
    await sleep(200);
  }
}

async function main() {
  console.log(`▶ ${URL} 에 참가자 ${N}명 접속 중…`);
  const t0 = Date.now();
  for (let i = 0; i < N; i++) bots.push(await makeBot(i));
  console.log(`  ✓ ${N}명 입장 완료 (${Date.now() - t0}ms)`);

  const admin = await adminBot();
  const emit = (...a) => admin.s.emit(...a);
  await waitFor(admin, (s) => s.players.length >= N, '참가자 목록');
  console.log(`  ✓ 사회자 화면 참가자 ${admin.last.players.length}명 확인`);

  for (const id of admin.last.games.map((g) => g.id)) {
    emit('admin:openGame', id);
    await waitFor(admin, (s) => s.game && s.game.id === id, `${id} 열기`);
    if (id === 'rps') {
      // 라운드마다: 사회자 랜덤 손 → 7초 뒤 자동 공개 → 생존자 1명 이하가 되면 최종 결과
      emit('admin:gameAction', 'random');
      while (true) {
        await waitFor(admin, (s) => s.game.stage === 'reveal' || s.game.stage === 'done', '가위바위보 공개', 20000);
        if (admin.last.game.stage === 'done') break;
        console.log(`    ${admin.last.game.info}`);
        const last = admin.last.game.actions.some((a) => a.action === 'finish');
        emit('admin:gameAction', last ? 'finish' : 'random');
        await waitFor(admin, (s) => s.game.stage !== 'reveal', '가위바위보 다음');
      }
    } else {
      emit('admin:gameAction', 'start');
    }
    await waitFor(admin, (s) => s.game.stage === 'done', `${id} 종료`, 80000);
    await sleep(300);
    const b = bots[0].last.game;
    const top = b.result.top.slice(0, 3).map((r) => `${r.rank}위 ${r.name}(${r.label})`).join(', ');
    console.log(`  ✓ [${b.name}] 순위 ${b.result.rankedCount}명 · TOP3: ${top}`);
    emit('admin:toLobby');
  }

  emit('admin:setPrizes', ['커피 쿠폰', '치킨 쿠폰', '에어팟']);
  emit('admin:openRoulette');
  await waitFor(admin, (s) => s.phase === 'roulette' && s.roulette.prizes.length === 3, '룰렛 열기');
  for (let i = 0; i < 3; i++) {
    emit('admin:draw', i);
    await waitFor(admin, (s) => s.roulette.prizes[i].winnerName, `추첨 ${i + 1}`, 15000);
    console.log(`  ✓ 룰렛: ${admin.last.roulette.prizes[i].name} → ${admin.last.roulette.prizes[i].winnerName}`);
  }
  const winners = admin.last.roulette.prizes.map((p) => p.winnerName);
  if (new Set(winners).size !== winners.length) throw new Error('중복 당첨 발생');

  const top5 = admin.last.players.slice(0, 5).map((p) => `${p.name} ${p.points}점`).join(', ');
  const avgStates = Math.round(bots.reduce((a, b) => a + b.states, 0) / bots.length);
  console.log(`\n✅ 전체 흐름 통과 · 누적 TOP5: ${top5}`);
  console.log(`   참가자당 수신 상태 ${avgStates}회 · 최대 시각차 ${maxLatency}ms`);
  bots.forEach((b) => b.s.close());
  admin.s.close();
  process.exit(0);
}

main().catch((e) => {
  console.error('❌ 실패:', e.message);
  process.exit(1);
});
