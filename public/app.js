// 참가자 화면 — 서버가 보내는 state(view)에 따라 화면을 전환한다.
(() => {
  const socket = io();
  const LS_KEY = 'partyPlayerId';
  const $app = document.getElementById('app');
  const $conn = document.getElementById('conn');

  let offset = 0; // 서버시각 - 내 시각
  let view = null;
  let joined = false;
  let screenKey = null;
  let cleanups = [];

  // ---------- 공통 유틸 ----------
  const now = () => Date.now() + offset;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ls = {
    get() { try { return localStorage.getItem(LS_KEY); } catch (e) { return null; } },
    set(v) { try { localStorage.setItem(LS_KEY, v); } catch (e) { /* 무시 */ } },
    del() { try { localStorage.removeItem(LS_KEY); } catch (e) { /* 무시 */ } },
  };
  const vibrate = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* 무시 */ } };
  const send = (data) => socket.emit('input', data);
  const $ = (sel) => $app.querySelector(sel);
  const later = (ms, fn) => { const t = setTimeout(fn, ms); cleanups.push(() => clearTimeout(t)); return t; };
  const every = (ms, fn) => { const t = setInterval(fn, ms); cleanups.push(() => clearInterval(t)); return t; };
  const medal = (r) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : r);

  function setScreen(key, html) {
    cleanups.forEach((f) => f());
    cleanups = [];
    screenKey = key;
    $app.innerHTML = html;
    window.scrollTo(0, 0);
  }

  // 화면 꺼짐 방지 (지원 브라우저만)
  let wakeLock = null;
  async function keepAwake() {
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch (e) { /* 무시 */ }
  }
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && keepAwake());
  document.addEventListener('pointerdown', keepAwake, { once: true });

  // data-ends 속성이 있는 요소는 남은 초를 표시
  setInterval(() => {
    $app.querySelectorAll('[data-ends]').forEach((el) => {
      const left = Math.max(0, Number(el.dataset.ends) - now());
      el.textContent = Math.ceil(left / 1000) + (el.dataset.suffix || '');
    });
  }, 100);

  // ---------- 소켓 ----------
  socket.on('connect', () => {
    $conn.classList.add('hidden');
    const id = ls.get();
    if (!id) return showJoin();
    socket.emit('join', { playerId: id }, (res) => {
      if (res && res.ok) joined = true;
      else { ls.del(); showJoin(); }
    });
  });
  socket.on('disconnect', () => $conn.classList.remove('hidden'));
  socket.on('state', (v) => {
    if (!joined) return;
    offset = v.serverNow - Date.now();
    view = v;
    render();
  });
  socket.on('kicked', (d) => {
    joined = false;
    ls.del();
    if (d && d.reset) return showJoin('새 행사가 시작되었어요. 다시 입장해 주세요!');
    setScreen('kicked', `<div class="center"><div class="big-emoji">🙅</div><h2>퇴장 처리되었습니다</h2><p class="muted">사회자에게 문의해 주세요.</p></div>`);
  });

  // ---------- 입장 ----------
  function showJoin(msg) {
    if (screenKey === 'join' && !msg) return;
    setScreen('join', `
      <div class="center">
        <div class="big-emoji">🎉</div>
        <h1 class="event-heading">SC M OLED CP 개발1반 팀웍행사</h1>
        <p class="muted">미니게임으로 응모권을 모아<br>마지막 룰렛 추첨에 도전하세요!</p>
        ${msg ? `<p>${esc(msg)}</p>` : ''}
        <form id="f" class="card" style="width:100%;display:flex;flex-direction:column;gap:10px">
          <input id="name" maxlength="12" placeholder="이름 (필수)" autocomplete="off">
          <input id="dept" maxlength="12" placeholder="부서/팀 (선택)" autocomplete="off">
          <p id="err" class="muted"></p>
          <button class="btn" id="go">입장하기</button>
        </form>
      </div>`);
    $('#f').onsubmit = (e) => {
      e.preventDefault();
      const name = $('#name').value.trim();
      if (!name) { $('#err').textContent = '이름을 입력해 주세요.'; return; }
      $('#go').disabled = true;
      socket.emit('join', { name, dept: $('#dept').value.trim() }, (res) => {
        if (res && res.ok) { ls.set(res.playerId); joined = true; return; }
        $('#err').textContent = (res && res.reason) || '입장에 실패했어요. 다시 시도해 주세요.';
        $('#go').disabled = false;
      });
    };
  }

  // ---------- 렌더링 ----------
  function screenType(v) {
    if (v.phase === 'roulette') return 'roulette';
    if (v.phase !== 'game' || !v.game) return 'lobby';
    const g = v.game;
    if (g.stage === 'intro' || g.stage === 'countdown' || g.stage === 'done') return g.stage;
    return `${g.id}-${g.stage}`;
  }

  function render() {
    const type = screenType(view);
    const g = view.game;
    const key = `${type}|${g ? g.id : ''}|${g && g.round != null ? g.round : ''}`;
    const screen = screens[type] || screens.lobby;
    if (key !== screenKey) {
      setScreen(key, screen.mount(view));
      if (screen.bind) screen.bind(view);
    }
    if (screen.update) screen.update(view);
    const tk = $('#tk');
    if (tk) tk.textContent = `🎟 응모권 ${view.me.tickets}장`;
  }

  const topbar = (v) => `
    <div class="topbar">
      <span><b>${esc(v.me.name)}</b> ${esc(v.me.dept)}</span>
      <span class="ticket" id="tk"></span>
    </div>`;

  const rankListHtml = (items) =>
    items.length
      ? `<ul class="rank-list">${items.map((r) => `
          <li class="${r.isMe ? 'me' : ''}"><span class="no">${medal(r.rank)}</span><span class="nm">${esc(r.name)}</span><span class="lb">${esc(r.label)}</span></li>`).join('')}</ul>`
      : '<p class="muted">순위에 든 사람이 없어요.</p>';

  const screens = {};

  // 대기실
  screens.lobby = {
    mount: (v) => `
      ${topbar(v)}
      <div class="center" style="flex:0;padding:18px 0 4px">
        <div class="big-emoji">🥂</div>
        <p class="event-title">SC M OLED CP 개발1반 팀웍행사</p>
        <h2>잠시 후 게임이 시작됩니다</h2>
        <p class="muted">화면을 켜 둔 채로 기다려 주세요</p>
        <p>현재 접속 <b id="pc">0</b>명</p>
      </div>
      <div class="card">
        <b>🎟 응모권 모으는 법</b>
        <p class="muted" style="margin-top:6px">게임 순위별로 응모권 지급<br>1등 +10 · 2등 +7 · 3등 +5 · 4~10등 +3 · 참여 +1<br>응모권이 많을수록 마지막 룰렛 당첨 확률 UP!</p>
      </div>
      <div class="card"><h2 style="margin-bottom:10px">🏅 누적 TOP 5</h2><div id="lb"></div></div>
      <div class="card"><b>게임 진행 현황</b><div class="game-chips" id="gc" style="margin-top:10px"></div></div>`,
    update(v) {
      $('#pc').textContent = v.playerCount;
      $('#lb').innerHTML = v.leaderboard.length
        ? rankListHtml(v.leaderboard.map((x, i) => ({ rank: i + 1, name: x.name, label: `${x.points}점`, isMe: false })))
        : '<p class="muted">아직 진행된 게임이 없어요.</p>';
      $('#gc').innerHTML = v.games.map((g) => `<span class="chip ${g.done ? 'done' : ''}">${g.emoji} ${esc(g.name)}${g.done ? ' ✓' : ''}</span>`).join('');
    },
  };

  // 게임 소개
  screens.intro = {
    mount: (v) => `
      ${topbar(v)}
      <div class="center">
        <div class="big-emoji">${v.game.emoji}</div>
        <h1>${esc(v.game.name)}</h1>
        <div class="card"><p>${esc(v.game.howTo)}</p></div>
        <p class="muted">사회자가 곧 시작합니다…</p>
        <div class="spinner"></div>
      </div>`,
  };

  // 3·2·1
  screens.countdown = {
    mount: (v) => `
      <div class="center">
        <h2>${v.game.emoji} ${esc(v.game.name)}</h2>
        <div class="countdown" data-ends="${v.game.endsAt}"></div>
        <p class="muted">준비하세요!</p>
      </div>`,
    bind: () => vibrate(100),
  };

  // 결과
  screens.done = {
    mount(v) {
      const g = v.game;
      const r = g.result;
      let mine;
      if (r.myRank) mine = `<h2>내 순위 ${medal(r.myRank)}${r.myRank > 3 ? '위' : ''}</h2><p class="muted">${esc(r.myLabel)}</p>`;
      else if (r.myPoints) mine = '<h2>참여 완료!</h2>';
      else mine = '<h2>이번 게임은 미참여</h2>';
      const prizeBanner = r.myRank && r.myRank <= 3
        ? '<div class="result-banner good">🎁 경품 수령 대상! 사회자에게 오세요</div>' : '';
      let extra = '';
      if (g.id === 'unique' && g.histogram) {
        extra = `<div class="card">
          <b>숫자별 선택 인원</b>${g.myPick ? `<span class="muted"> · 내 숫자 ${g.myPick} (${g.mySameCount}명 선택)</span>` : ''}
          <div class="num-grid" style="margin-top:10px">${g.histogram.map((c, i) => `
            <button class="${c === 1 ? 'uniq' : c > 1 ? 'dup' : ''} ${g.myPick === i + 1 ? 'sel' : ''}" disabled>${i + 1}<small>${c ? c + '명' : '-'}</small></button>`).join('')}
          </div></div>`;
      }
      return `
        ${topbar(v)}
        <div class="center" style="flex:0;padding-top:6px"><div class="big-emoji">🏆</div><h2>${esc(g.name)} 결과</h2></div>
        ${prizeBanner}
        <div class="card" style="text-align:center">${mine}<p style="margin-top:6px"><span class="ticket">+${r.myPoints} 응모권</span></p></div>
        <div class="card"><h2 style="margin-bottom:10px">TOP 10</h2>${rankListHtml(r.top)}</div>
        ${extra}
        <p class="muted" style="text-align:center">사회자가 다음 순서를 준비 중입니다</p>`;
    },
    bind: (v) => v.game.result.myRank && v.game.result.myRank <= 3 && vibrate([200, 100, 200]),
  };

  // ----- 사회자와 가위바위보 -----
  const HAND_EMOJI = { rock: '✊', paper: '✋', scissors: '✌' };
  const HAND_NAME = { rock: '바위', paper: '보', scissors: '가위' };
  const WINS_AGAINST = { rock: 'paper', paper: 'scissors', scissors: 'rock' }; // value가 key를 이김
  let rpsPick = null;

  screens['rps-pick'] = {
    mount: (v) => `
      ${topbar(v)}
      <div class="row"><b>✊ ${v.game.round}라운드</b><span class="timer" data-ends="${v.game.endsAt}" data-suffix="초"></span></div>
      <div class="card" style="text-align:center"><h2>사회자와 가위바위보!</h2><p class="muted">지거나 비기거나 안 내면 탈락</p></div>
      <p id="st" class="muted" style="text-align:center"></p>
      <div class="rps-btns">${['rock', 'paper', 'scissors'].map((h) => `
        <button class="rps-btn" data-h="${h}">${HAND_EMOJI[h]}<small>${HAND_NAME[h]}</small></button>`).join('')}
      </div>`,
    bind() {
      rpsPick = null;
      $app.querySelectorAll('.rps-btn').forEach((b) => {
        b.onclick = () => {
          if (now() > view.game.endsAt) return;
          rpsPick = b.dataset.h;
          send({ hand: rpsPick });
          vibrate(30);
          screens['rps-pick'].update(view);
        };
      });
    },
    update(v) {
      const g = v.game;
      const pick = rpsPick || g.myPick;
      const canPlay = g.participant && g.isAlive;
      $app.querySelectorAll('.rps-btn').forEach((b) => {
        b.disabled = !canPlay;
        b.classList.toggle('sel', b.dataset.h === pick);
        b.classList.toggle('dim', !!pick && b.dataset.h !== pick);
      });
      $('#st').textContent = !g.participant
        ? '게임 시작 후 입장해서 이번 게임은 관전 중이에요'
        : !g.isAlive
          ? '탈락했어요 😢 관전 중'
          : `생존 ${g.aliveCount}명 · 선택 ${g.pickedCount}명${pick ? ' · 마감 전까지 변경 가능' : ''}`;
    },
  };

  screens['rps-reveal'] = {
    mount(v) {
      const g = v.game;
      const r = g.reveal;
      const winHand = WINS_AGAINST[r.hostHand];
      let banner;
      if (!g.participant) banner = '<div class="result-banner">👀 관전 중</div>';
      else if (r.justEliminated) banner = `<div class="result-banner bad">💥 탈락!${g.myPick ? '' : ' (안 냄)'}</div>`;
      else if (g.isAlive && r.revived) banner = '<div class="result-banner good">😅 전원 패배! 모두 부활</div>';
      else if (g.isAlive) banner = `<div class="result-banner good">🎉 승리! 생존 (남은 ${g.aliveCount}명)</div>`;
      else banner = '<div class="result-banner">👀 관전 중</div>';
      return `
        ${topbar(v)}
        <div class="row"><b>✊ ${g.round}라운드 결과</b>${g.myPick ? `<span class="muted">내 선택 ${HAND_EMOJI[g.myPick]}</span>` : ''}</div>
        <div class="card" style="text-align:center"><p class="muted">사회자</p><div class="host-hand">${HAND_EMOJI[r.hostHand]}</div></div>
        <div class="rps-btns">${['rock', 'paper', 'scissors'].map((h) => `
          <div class="rps-btn ${h === winHand ? 'sel' : 'dim'}">${HAND_EMOJI[h]}<small>${r.counts[h]}명</small></div>`).join('')}
        </div>
        ${banner}
        <p class="muted" style="text-align:center">${r.isLast ? '곧 최종 결과가 발표됩니다' : '사회자가 다음 라운드를 진행합니다'}</p>`;
    },
    bind: (v) => vibrate(v.game.reveal.justEliminated ? [300] : [60, 60, 60]),
  };

  // ----- 10초 멈추기 -----
  screens['stop10-play'] = {
    mount: (v) => `
      ${topbar(v)}
      <div class="row"><b>⏱ 10초 멈추기</b><span class="timer" data-ends="${v.game.endsAt}" data-suffix="초"></span></div>
      <div class="card" style="text-align:center">
        <div class="stop-time" id="tm">0.00</div>
        <p class="muted" id="hint">목표: 정확히 10.00초</p>
      </div>
      <button class="btn stop-btn" id="sb">시작</button>
      <p id="sub" class="muted" style="text-align:center"></p>`,
    bind(v) {
      const { endsAt, hideAfter, target } = v.game;
      let st = v.game.mySubmission ? 'done' : 'ready';
      let t0 = 0;
      let raf = 0;
      cleanups.push(() => cancelAnimationFrame(raf));
      const tm = $('#tm');
      const sb = $('#sb');
      const hint = $('#hint');

      const showDone = (label) => {
        st = 'done';
        sb.disabled = true;
        sb.textContent = '제출 완료';
        tm.textContent = label;
        hint.textContent = '결과 발표를 기다려 주세요';
      };
      const tick = () => {
        const ms = performance.now() - t0;
        tm.textContent = ms < hideAfter ? (ms / 1000).toFixed(2) : '?.??';
        if (ms >= hideAfter && hint.dataset.hidden !== '1') { hint.dataset.hidden = '1'; hint.textContent = '이제 마음속으로 세세요… 🤫'; }
        raf = requestAnimationFrame(tick);
      };

      sb.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (now() >= endsAt) return;
        if (st === 'ready') {
          st = 'running';
          t0 = performance.now();
          sb.textContent = 'STOP';
          sb.classList.add('red');
          raf = requestAnimationFrame(tick);
        } else if (st === 'running') {
          const ms = Math.round(performance.now() - t0);
          cancelAnimationFrame(raf);
          send({ ms });
          vibrate(80);
          const diff = (ms - target) / 1000;
          sb.classList.remove('red');
          showDone(`${(ms / 1000).toFixed(2)}초`);
          hint.textContent = `${diff >= 0 ? '+' : ''}${diff.toFixed(2)}초 · ${Math.abs(diff) < 0.1 ? '신의 감각! 🎯' : Math.abs(diff) < 0.5 ? '아깝다!' : '다음엔 더 정확하게!'}`;
        }
      });
      sb.addEventListener('contextmenu', (e) => e.preventDefault());

      if (st === 'done') showDone(v.game.mySubmission.label);
      every(300, () => {
        if ((st === 'ready' || st === 'running') && now() >= endsAt) {
          cancelAnimationFrame(raf);
          st = 'over';
          sb.disabled = true;
          sb.classList.remove('red');
          sb.textContent = '시간 종료';
          tm.textContent = '-';
        }
      });
    },
    update(v) {
      $('#sub').textContent = `제출 완료 ${v.game.submittedCount}명`;
    },
  };

  // ----- 다른 색 찾기 -----
  const colorSize = (lv) => (lv <= 2 ? 2 : lv <= 5 ? 3 : lv <= 9 ? 4 : lv <= 14 ? 5 : lv <= 20 ? 6 : 7);
  const colorDelta = (lv) => Math.max(3, 26 - lv * 1.2);

  screens['colorFind-play'] = {
    mount: (v) => `
      ${topbar(v)}
      <div class="row"><b>🎨 <span id="lv">1</span>단계</b><span class="timer" data-ends="${v.game.endsAt}" data-suffix="초"></span></div>
      <div class="color-grid" id="cg"></div>
      <p id="msg" class="muted" style="text-align:center">다른 색 한 칸을 찾아 터치!</p>`,
    bind(v) {
      const endsAt = v.game.endsAt;
      let score = v.game.mySubmission ? v.game.mySubmission.value : 0;
      let odd = -1;
      let locked = false;
      let over = false;
      const cg = $('#cg');
      const msg = $('#msg');

      function build() {
        const lv = score + 1;
        const n = colorSize(lv);
        const h = Math.floor(Math.random() * 360);
        const s = 55 + Math.floor(Math.random() * 25);
        const l = 40 + Math.floor(Math.random() * 20);
        let d = colorDelta(lv) * (Math.random() < 0.5 ? -1 : 1);
        if (l + d > 90 || l + d < 10) d = -d;
        odd = Math.floor(Math.random() * n * n);
        cg.style.gridTemplateColumns = `repeat(${n}, 1fr)`;
        cg.innerHTML = Array.from({ length: n * n }, (_, i) =>
          `<button data-i="${i}" style="background:hsl(${h},${s}%,${i === odd ? l + d : l}%)"></button>`).join('');
        $('#lv').textContent = lv;
      }

      cg.addEventListener('pointerdown', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        e.preventDefault();
        if (locked || over) return;
        if (now() >= endsAt) return end();
        if (Number(b.dataset.i) === odd) {
          score++;
          send({ score });
          vibrate(15);
          build();
        } else {
          locked = true;
          cg.classList.add('locked');
          msg.textContent = '❌ 틀렸어요! 1초 정지';
          vibrate(150);
          later(1000, () => {
            locked = false;
            cg.classList.remove('locked');
            msg.textContent = '다른 색 한 칸을 찾아 터치!';
          });
        }
      });
      cg.addEventListener('contextmenu', (e) => e.preventDefault());

      function end() {
        if (over) return;
        over = true;
        if (score > 0) send({ score });
        cg.classList.add('locked');
        msg.innerHTML = `<b style="color:#fff;font-size:20px">종료! ${score}단계 통과</b><br>결과 집계 중…`;
      }

      build();
      every(200, () => !over && now() >= endsAt && end());
    },
  };

  // ----- 1~25 순서대로 누르기 -----
  screens['schulte-play'] = {
    mount: (v) => `
      ${topbar(v)}
      <div class="row"><b>🔟 다음 숫자: <span id="nx" style="color:var(--accent);font-size:22px">1</span></b><span class="timer" data-ends="${v.game.endsAt}" data-suffix="초"></span></div>
      <p style="text-align:center"><b id="el" style="font-size:22px">0.00</b>초</p>
      <div class="schulte-grid" id="sg"></div>
      <p id="msg" class="muted" style="text-align:center"></p>`,
    bind(v) {
      const { endsAt, size } = v.game;
      const sg = $('#sg');
      const msg = $('#msg');
      let next = 1;
      let over = false;
      let raf = 0;
      cleanups.push(() => cancelAnimationFrame(raf));

      if (v.game.mySubmission) {
        over = true;
        sg.innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center"><h2>완료!</h2><p>${esc(v.game.mySubmission.label)}</p></div>`;
        msg.textContent = '결과 발표를 기다려 주세요';
        return;
      }

      const nums = Array.from({ length: size }, (_, i) => i + 1);
      for (let i = nums.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [nums[i], nums[j]] = [nums[j], nums[i]];
      }
      sg.innerHTML = nums.map((n) => `<button data-n="${n}">${n}</button>`).join('');
      const t0 = performance.now();
      const tick = () => {
        $('#el').textContent = ((performance.now() - t0) / 1000).toFixed(2);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);

      sg.addEventListener('pointerdown', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        e.preventDefault();
        if (over) return;
        if (now() >= endsAt) return timeUp();
        if (Number(b.dataset.n) !== next) {
          b.classList.remove('shake');
          void b.offsetWidth; // 애니메이션 재시작
          b.classList.add('shake');
          vibrate(60);
          return;
        }
        b.classList.add('hit');
        next++;
        vibrate(10);
        if (next > size) {
          const ms = Math.round(performance.now() - t0);
          over = true;
          cancelAnimationFrame(raf);
          send({ ms });
          $('#el').textContent = (ms / 1000).toFixed(2);
          $('#nx').textContent = '✓';
          msg.innerHTML = `<b style="color:#fff;font-size:20px">완료! ${(ms / 1000).toFixed(2)}초</b><br>결과 발표를 기다려 주세요`;
          return;
        }
        $('#nx').textContent = next;
      });
      sg.addEventListener('contextmenu', (e) => e.preventDefault());

      function timeUp() {
        if (over) return;
        over = true;
        cancelAnimationFrame(raf);
        if (next > 1) send({ progress: next - 1 });
        msg.innerHTML = `<b style="color:#fff;font-size:20px">시간 종료! ${next - 1}/${size}</b>`;
      }
      every(200, () => !over && now() >= endsAt && timeUp());
    },
  };

  // ----- 반응속도 -----
  screens['reaction-play'] = {
    mount: (v) => `
      ${topbar(v)}
      <div class="row"><b>⚡ 반응속도 대결</b><span class="timer" data-ends="${v.game.endsAt}" data-suffix="초"></span></div>
      <div class="trial-dots" id="dots"></div>
      <button class="react-zone" id="rz"></button>
      <p id="sub" class="muted" style="text-align:center"></p>`,
    bind(v) {
      const { trials, penalty, endsAt } = v.game;
      const times = [];
      let st = v.game.mySubmission ? 'submitted' : 'ready';
      let t0 = 0;
      let waitTimer = null;
      const rz = $('#rz');
      const show = (cls, html) => { rz.className = `react-zone ${cls}`; rz.innerHTML = html; };
      const dots = () => {
        $('#dots').innerHTML = Array.from({ length: trials }, (_, i) =>
          `<span>${i + 1}회 ${times[i] != null ? times[i] + 'ms' : '-'}</span>`).join('');
      };
      const showSubmitted = (avg) => show('', `<span>제출 완료!</span><span class="ms">${avg}ms</span><span class="muted">평균 · 결과 발표를 기다려 주세요</span>`);

      function startWait() {
        if (now() >= endsAt) return timeUp();
        st = 'wait';
        show('wait', '<span>기다리세요…</span><span class="muted" style="color:#fff">초록색이 되면 터치!</span>');
        waitTimer = later(1500 + Math.random() * 3000, () => {
          st = 'go';
          t0 = performance.now();
          show('go', '<span class="ms">터치!</span>');
          requestAnimationFrame(() => { t0 = performance.now(); });
        });
      }
      function next() {
        dots();
        if (times.length >= trials) {
          st = 'submitted';
          send({ times });
          const avg = Math.round(times.reduce((a, b) => a + b, 0) / trials);
          later(1000, () => showSubmitted(avg));
          return;
        }
        later(1500, startWait);
      }
      function timeUp() {
        st = 'over';
        show('', '<span>시간 종료</span><span class="muted">결과 발표를 기다려 주세요</span>');
      }

      rz.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (st === 'ready') return startWait();
        if (st === 'wait') {
          clearTimeout(waitTimer);
          times.push(penalty);
          st = 'shown';
          vibrate(200);
          show('', `<span>부정출발! 😱</span><span class="ms">+${penalty}ms</span>`);
          return next();
        }
        if (st === 'go') {
          const rt = Math.round(performance.now() - t0);
          times.push(rt);
          st = 'shown';
          show('', `<span class="ms">${rt}ms</span><span>${rt < 250 ? '번개 같아요! ⚡' : rt < 350 ? '좋아요!' : '조금 더 빠르게!'}</span>`);
          return next();
        }
      });
      rz.addEventListener('contextmenu', (e) => e.preventDefault());

      dots();
      if (st === 'submitted') showSubmitted(v.game.mySubmission.value);
      else show('', `<span>여기를 탭해서 시작</span><span class="muted" style="color:#fff">${trials}번 측정합니다</span>`);
      every(300, () => {
        if ((st === 'ready' || st === 'wait') && now() >= endsAt) { clearTimeout(waitTimer); timeUp(); }
      });
    },
    update(v) {
      $('#sub').textContent = `제출 완료 ${v.game.submittedCount}명`;
    },
  };

  // ----- 눈치 숫자게임 -----
  let numPick = null;
  screens['unique-play'] = {
    mount: (v) => `
      ${topbar(v)}
      <div class="row"><b>🔢 눈치 숫자게임</b><span class="timer" data-ends="${v.game.endsAt}" data-suffix="초"></span></div>
      <p class="muted">아무와도 겹치지 않는 <b>가장 작은 숫자</b>를 노리세요!</p>
      <div class="num-grid" id="ng">${Array.from({ length: v.game.max }, (_, i) => `<button data-n="${i + 1}">${i + 1}</button>`).join('')}</div>
      <p id="st" class="muted" style="text-align:center"></p>`,
    bind() {
      numPick = null;
      $app.querySelectorAll('#ng button').forEach((b) => {
        b.onclick = () => {
          if (now() > view.game.endsAt) return;
          numPick = Number(b.dataset.n);
          send({ n: numPick });
          vibrate(30);
          screens['unique-play'].update(view);
        };
      });
    },
    update(v) {
      const pick = numPick || v.game.myPick;
      $app.querySelectorAll('#ng button').forEach((b) => b.classList.toggle('sel', Number(b.dataset.n) === pick));
      $('#st').textContent = `${pick ? `내 선택: ${pick}번 · ` : ''}선택 완료 ${v.game.pickedCount}명`;
    },
  };

  // ----- 룰렛 -----
  let shownSpinId = null;
  screens.roulette = {
    mount: (v) => `
      ${topbar(v)}
      <div class="center" style="flex:0;padding-top:6px"><div class="big-emoji">🎰</div><h2>행운의 룰렛 추첨</h2></div>
      <div class="card"><div class="row"><b>내 응모권</b><span class="ticket" id="rk"></span></div><p class="muted" id="chance" style="margin-top:6px"></p></div>
      <div class="card">
        <p class="muted" id="spinTitle" style="text-align:center;margin-bottom:10px">사회자가 추첨을 준비 중입니다</p>
        <div class="slot" id="slot">❔</div>
      </div>
      <div class="card"><h2 style="margin-bottom:10px">🎁 경품 목록</h2><ul class="prize-list" id="pl"></ul></div>`,
    bind() { shownSpinId = null; },
    update(v) {
      const r = v.roulette;
      $('#rk').textContent = `🎟 ${r.myTickets}장`;
      const won = r.prizes.some((p) => p.isMe);
      $('#chance').textContent = r.eligible
        ? `이번 추첨 당첨 확률 약 ${r.myChance}%`
        : won ? '이미 당첨되셨어요! 🎉 (중복 당첨 제외)' : '추첨 대상이 아니에요';
      $('#pl').innerHTML = r.prizes.length
        ? r.prizes.map((p) => `<li class="${p.isMe ? 'me' : ''}"><span>${esc(p.name)}</span><b>${p.winnerName ? esc(p.winnerName) + (p.isMe ? ' (나!)' : '') : '?'}</b></li>`).join('')
        : '<li><span class="muted">경품 준비 중</span></li>';

      const s = r.spin;
      if (s && s.id !== shownSpinId) {
        shownSpinId = s.id;
        if (s.done || s.endsAt - now() < 800) showFinal(s);
        else animate(s);
      }
    },
  };

  function showFinal(s) {
    $('#spinTitle').textContent = `🎁 ${s.prizeName} 당첨자`;
    const slot = $('#slot');
    slot.textContent = s.winnerName;
    slot.classList.add('win');
  }

  function animate(s) {
    const slot = $('#slot');
    slot.classList.remove('win');
    $('#spinTitle').textContent = `🎁 ${s.prizeName} 추첨 중…`;
    const total = s.endsAt - now();
    const n = s.names.length;
    // 뒤로 갈수록 느려지는 간격
    const w = s.names.map((_, i) => 1 + 14 * Math.pow(i / n, 3));
    const cum = [];
    w.reduce((acc, x, i) => (cum[i] = acc + x), 0);
    s.names.forEach((name, i) => {
      later((total * (cum[i] - w[0])) / (cum[n - 1] - w[0]), () => {
        slot.textContent = name;
        if (i < n - 1) return vibrate(10);
        showFinal(s);
        if (s.isMe) celebrate(s.prizeName);
      });
    });
  }

  function celebrate(prizeName) {
    vibrate([300, 100, 300, 100, 600]);
    const el = document.createElement('div');
    el.className = 'celebrate';
    el.innerHTML = `<div class="big-emoji">🎉</div><h1>축하합니다!</h1><h2>${esc(prizeName)} 당첨!</h2><p class="muted">사회자에게 오세요 · 화면을 탭하면 닫힙니다</p>`;
    el.onclick = () => el.remove();
    document.body.appendChild(el);
  }
})();
