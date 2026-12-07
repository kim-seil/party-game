// 사회자 진행판
(() => {
  const socket = io();
  const PW_KEY = 'partyAdminPw';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ss = {
    get() { try { return sessionStorage.getItem(PW_KEY); } catch (e) { return null; } },
    set(v) { try { sessionStorage.setItem(PW_KEY, v); } catch (e) { /* 무시 */ } },
  };
  // 내용이 바뀔 때만 다시 그려서 누르는 도중 버튼이 사라지지 않게 한다
  const setHtml = (el, html) => { if (el._h !== html) { el.innerHTML = html; el._h = html; } };

  let offset = 0;
  let st = null;
  let prizesLoaded = false;
  const now = () => Date.now() + offset;

  $('url').textContent = location.origin + '/';

  function login(pw) {
    socket.emit('admin:login', pw, (res) => {
      if (res && res.ok) {
        ss.set(pw);
        $('login').classList.add('hidden');
        $('main').classList.remove('hidden');
      } else {
        $('lerr').textContent = '비밀번호가 올바르지 않습니다.';
      }
    });
  }
  $('lf').onsubmit = (e) => { e.preventDefault(); login($('pw').value); };

  socket.on('connect', () => {
    $('conn').classList.add('hidden');
    const pw = ss.get();
    if (pw) login(pw);
  });
  socket.on('disconnect', () => $('conn').classList.remove('hidden'));
  socket.on('admin:state', (s) => {
    offset = s.serverNow - Date.now();
    st = s;
    render();
  });

  setInterval(() => {
    document.querySelectorAll('[data-ends]').forEach((el) => {
      const left = Math.max(0, Number(el.dataset.ends) - now());
      el.textContent = left > 0 ? `⏱ ${Math.ceil(left / 1000)}초` : '';
    });
  }, 200);

  const PHASE = { lobby: '대기실', game: '게임 진행 중', roulette: '룰렛 추첨' };
  const STAGE = { intro: '설명 화면', countdown: '카운트다운', pick: '선택 중', reveal: '결과 공개', play: '진행 중', done: '결과 발표' };

  // ---------- 진행 컨트롤 ----------
  const control = $('control');
  control.innerHTML = '<div id="ctlHead"></div><div id="ctlInfo"></div><div class="actions" id="ctlActions"></div>';

  function renderControl(s) {
    const g = s.game;
    if (s.phase === 'game' && g) {
      setHtml($('ctlHead'), `
        <div class="row"><h2>${g.emoji} ${esc(g.name)}</h2><b data-ends="${g.endsAt}"></b></div>
        <p class="muted">단계: ${STAGE[g.stage] || g.stage}</p>`);
      setHtml($('ctlInfo'), g.info ? `<div class="info">${esc(g.info)}</div>` : g.stage === 'done' ? '<div class="info">✅ 결과가 모든 폰에 표시되고 있습니다. TOP3에게 경품을 전달하세요!</div>' : '');
      const btns = g.actions.map((a) => `<button class="btn ${a.danger ? 'danger sm' : 'green'}" data-action="${a.action}">${esc(a.label)}</button>`);
      btns.push('<button class="btn sm ghost" data-lobby="1">⬅ 대기실로 (게임 닫기)</button>');
      setHtml($('ctlActions'), btns.join(''));
      return;
    }
    setHtml($('ctlHead'), `<h2>다음 진행</h2><p class="muted">게임을 열면 모든 폰에 설명 화면이 뜨고, [시작]을 누르면 게임이 시작됩니다.</p>`);
    setHtml($('ctlInfo'), s.games.map((x, i) => `
      <div class="game-row">
        <span>${i + 1}.</span><span class="nm">${x.emoji} ${esc(x.name)} ${x.done ? '✅' : ''}</span>
        <button class="btn sm ${x.done ? 'ghost' : ''}" data-open="${x.id}" data-done="${x.done ? 1 : ''}">${x.done ? '다시하기' : '열기'}</button>
      </div>`).join(''));
    const btns = [];
    if (s.phase !== 'roulette') btns.push('<button class="btn" data-roulette="1">🎰 룰렛 추첨 화면 열기</button>');
    if (s.phase !== 'lobby') btns.push('<button class="btn sm ghost" data-lobby="1">⬅ 대기실로</button>');
    setHtml($('ctlActions'), btns.join(''));
  }

  control.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !st) return;
    if (b.dataset.action) {
      if (b.dataset.action === 'end' && !confirm('지금 종료하고 현재까지 결과로 순위를 낼까요?')) return;
      socket.emit('admin:gameAction', b.dataset.action);
    } else if (b.dataset.open) {
      if (b.dataset.done && !confirm('이미 진행한 게임입니다. 다시 하면 이전 결과(응모권)가 새 결과로 바뀝니다. 계속할까요?')) return;
      socket.emit('admin:openGame', b.dataset.open);
    } else if (b.dataset.lobby) {
      const g = st.game;
      if (g && g.stage !== 'intro' && g.stage !== 'done' && !confirm('게임이 진행 중입니다. 결과 없이 닫을까요?')) return;
      socket.emit('admin:toLobby');
    } else if (b.dataset.roulette) {
      socket.emit('admin:openRoulette');
    }
  });

  // ---------- 룰렛 ----------
  function renderRoulette(s) {
    const r = s.roulette;
    if (!prizesLoaded) {
      $('prizes').value = r.prizes.map((p) => p.name).join('\n');
      prizesLoaded = true;
    }
    $('excl').checked = r.excludeWinners;
    const canDraw = s.phase === 'roulette' && !r.spinning;
    const hint = s.phase !== 'roulette' ? '<li class="muted">↑ [룰렛 추첨 화면 열기]를 누른 뒤 추첨하세요.</li>' : '';
    setHtml($('prizeList'), hint + r.prizes.map((p, i) => `
      <li>
        <span class="nm">${i + 1}. ${esc(p.name)}</span>
        ${p.winnerName
          ? `<b>🎉 ${esc(p.winnerName)}</b><button class="x" data-clear="${i}" title="당첨 취소">↺</button>`
          : `<button class="btn sm" data-draw="${i}" ${canDraw ? '' : 'disabled'}>추첨</button>`}
      </li>`).join('') + (r.prizes.length ? '' : '<li class="muted">경품을 입력하고 저장하세요.</li>'));
  }

  $('savePrizes').onclick = () => {
    socket.emit('admin:setPrizes', $('prizes').value.split('\n'));
    $('savePrizes').textContent = '저장됨 ✓';
    setTimeout(() => { $('savePrizes').textContent = '경품 목록 저장'; }, 1500);
  };
  $('excl').onchange = () => socket.emit('admin:setExclude', $('excl').checked);
  $('prizeList').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.draw) {
      socket.emit('admin:draw', Number(b.dataset.draw), (res) => {
        if (res === 'empty') alert('추첨 대상자가 없습니다.');
      });
    } else if (b.dataset.clear && confirm('당첨을 취소하고 다시 추첨할 수 있게 할까요? (불참·양보 시)')) {
      socket.emit('admin:clearWinner', Number(b.dataset.clear));
    }
  });

  // ---------- 참가자 ----------
  function renderPlayers(s) {
    $('pcount').textContent = s.players.length;
    $('cnt').textContent = s.players.filter((p) => p.online).length;
    setHtml($('players'), s.players.map((p) => `
      <li>
        <span class="dot ${p.online ? 'on' : ''}"></span>
        <span class="nm">${esc(p.name)} <span class="muted">${esc(p.dept)}</span></span>
        <b>${p.points}점</b>
        <button class="x" data-kick="${p.id}" data-name="${esc(p.name)}" title="강퇴">✕</button>
      </li>`).join('') || '<li class="muted">아직 입장한 사람이 없어요.</li>');
  }
  $('players').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-kick]');
    if (b && confirm(`'${b.dataset.name}' 님을 퇴장시킬까요?`)) socket.emit('admin:kick', b.dataset.kick);
  });

  $('reset').onclick = () => {
    if (!confirm('정말 전체 초기화할까요? 참가자·점수·당첨 기록이 모두 삭제됩니다.')) return;
    if (prompt('확인을 위해 "초기화"를 입력하세요') !== '초기화') return;
    socket.emit('admin:resetAll');
  };

  function render() {
    $('phase').textContent = PHASE[st.phase] || st.phase;
    renderControl(st);
    renderRoulette(st);
    renderPlayers(st);
  }
})();
