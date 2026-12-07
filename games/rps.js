// 사회자와 가위바위보 서바이벌
const crypto = require('crypto');
const { rankEntries, resultView } = require('./util');

const PICK_MS = 7000;
const HANDS = ['rock', 'paper', 'scissors'];
const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' }; // key가 value를 이김
const HAND_LABEL = { rock: '✊ 바위', paper: '✋ 보', scissors: '✌ 가위' };

class Rps {
  static meta = {
    id: 'rps',
    name: '사회자와 가위바위보',
    emoji: '✊',
    howTo: '사회자와 가위바위보! 7초 안에 하나를 고르세요. 지거나 비기거나 안 내면 탈락! 끝까지 살아남으면 승리. (생존자 전원이 지면 모두 부활)',
  };

  constructor(ctx) {
    this.ctx = ctx;
    this.id = Rps.meta.id;
    this.stage = 'intro';
    this.round = 0;
    this.endsAt = 0;
    this.hostHand = null;
    this.survived = new Map(); // 참가자 id → 생존 라운드 수
    this.aliveSet = null; // 첫 라운드 시작 시 확정
    this.played = new Set();
    this.picks = new Map();
    this.lastReveal = null;
    this.result = null;
  }

  admin(action) {
    if (HANDS.includes(action) || action === 'random') {
      if (this.stage !== 'intro' && this.stage !== 'reveal') return;
      if (this.stage === 'reveal' && this.isLast()) return;
      this.startRound(action === 'random' ? HANDS[crypto.randomInt(3)] : action);
    } else if (action === 'finish' && this.stage === 'reveal') {
      this.finish();
    } else if (action === 'end' && (this.stage === 'pick' || this.stage === 'reveal')) {
      this.finish();
    }
  }

  isLast() {
    return this.aliveSet != null && this.aliveSet.size <= 1;
  }

  startRound(hostHand) {
    if (!this.aliveSet) {
      const ids = this.ctx.participants().map((p) => p.id);
      this.survived = new Map(ids.map((id) => [id, 0]));
      this.aliveSet = new Set(ids);
    }
    this.round++;
    this.hostHand = hostHand;
    this.stage = 'pick';
    this.picks = new Map();
    this.endsAt = Date.now() + PICK_MS;
    const round = this.round;
    this.ctx.later(PICK_MS + 300, () => {
      if (this.stage === 'pick' && this.round === round) this.reveal();
    });
  }

  input(pid, data) {
    if (this.stage !== 'pick' || !this.aliveSet.has(pid) || !HANDS.includes(data.hand)) return;
    this.picks.set(pid, data.hand);
    this.played.add(pid);
    this.ctx.changed();
  }

  reveal() {
    const alive = [...this.aliveSet];
    const winners = alive.filter((id) => BEATS[this.picks.get(id)] === this.hostHand);
    const revived = winners.length === 0;
    if (!revived) this.aliveSet = new Set(winners);
    for (const id of this.aliveSet) this.survived.set(id, this.survived.get(id) + 1);

    const counts = { rock: 0, paper: 0, scissors: 0 };
    for (const h of this.picks.values()) counts[h]++;
    this.lastReveal = {
      hostHand: this.hostHand,
      counts,
      revived,
      eliminated: new Set(revived ? [] : alive.filter((id) => !this.aliveSet.has(id))),
    };
    this.stage = 'reveal';
    this.ctx.changed();
  }

  finish() {
    if (this.stage === 'done') return;
    const entries = [...this.played].map((id) => {
      const v = this.survived.get(id) || 0;
      const alive = this.aliveSet.has(id);
      return { id, value: v + (alive ? 0.5 : 0), label: alive ? `최종 생존 (${v}라운드)` : `${v}라운드 생존` };
    });
    this.result = { ranked: rankEntries(entries, true), participants: [...this.played] };
    this.stage = 'done';
    this.ctx.finish(this.result);
  }

  view(pid) {
    const v = { stage: this.stage, endsAt: this.endsAt, round: this.round };
    if (this.stage === 'pick' || this.stage === 'reveal') {
      v.participant = this.survived.has(pid);
      v.isAlive = this.aliveSet.has(pid);
      v.myPick = this.picks.get(pid) || null;
      v.aliveCount = this.aliveSet.size;
      v.pickedCount = this.picks.size;
    }
    if (this.stage === 'reveal') {
      const { eliminated, ...rest } = this.lastReveal;
      v.reveal = { ...rest, justEliminated: eliminated.has(pid), isLast: this.isLast() };
    }
    if (this.stage === 'done') v.result = resultView(this.result, pid, this.ctx.nameOf);
    return v;
  }

  adminView() {
    const handActions = [
      { action: 'rock', label: '✊ 바위 내고 시작' },
      { action: 'paper', label: '✋ 보 내고 시작' },
      { action: 'scissors', label: '✌ 가위 내고 시작' },
      { action: 'random', label: '🎲 랜덤으로 시작' },
    ];
    const actions = [];
    let info = '';
    if (this.stage === 'intro') {
      actions.push(...handActions);
      info = '사회자 손을 먼저 고르면 라운드가 시작됩니다 (참가자에게는 비밀).\n7초 뒤 자동 공개 — "안 내면 진다, 가위바위보!"를 외쳐 주세요.';
    } else if (this.stage === 'pick') {
      info = `${this.round}라운드 · 사회자: ${HAND_LABEL[this.hostHand]} · 생존 ${this.aliveSet.size}명 · 선택 ${this.picks.size}명`;
    } else if (this.stage === 'reveal') {
      const r = this.lastReveal;
      info = `${this.round}라운드 결과 · 사회자 ${HAND_LABEL[r.hostHand]} · 남은 생존자 ${this.aliveSet.size}명${r.revived ? ' (전원 패배 → 부활)' : ''}`;
      if (this.isLast()) actions.push({ action: 'finish', label: '🏆 최종 결과 보기' });
      else actions.push(...handActions);
    }
    if (this.stage === 'pick' || this.stage === 'reveal') actions.push({ action: 'end', label: '즉시 종료', danger: true });
    return { stage: this.stage, endsAt: this.endsAt, info, actions };
  }
}

module.exports = Rps;
