// 게임 4: 눈치 숫자게임 (최소 유일수)
const { rankEntries, resultView } = require('./util');

const PLAY_MS = 20000;
const MAX_NUMBER = 50;

class UniqueNumber {
  static meta = {
    id: 'unique',
    name: '눈치 숫자게임',
    emoji: '🔢',
    howTo: `1~${MAX_NUMBER} 중 숫자 하나를 고르세요. 아무와도 겹치지 않은 숫자 중 가장 작은 숫자를 고른 사람이 1등! 마감 전까지 몇 번이든 바꿀 수 있어요.`,
  };

  constructor(ctx) {
    this.ctx = ctx;
    this.id = UniqueNumber.meta.id;
    this.stage = 'intro';
    this.endsAt = 0;
    this.picks = new Map(); // id → 숫자
    this.histogram = null;
    this.result = null;
  }

  admin(action) {
    if (action === 'start' && this.stage === 'intro') {
      this.stage = 'play';
      this.endsAt = Date.now() + PLAY_MS;
      this.ctx.later(PLAY_MS + 500, () => this.finish());
    } else if (action === 'end' && this.stage === 'play') {
      this.finish();
    }
  }

  input(pid, data) {
    if (this.stage !== 'play') return;
    const n = Number(data.n);
    if (!Number.isInteger(n) || n < 1 || n > MAX_NUMBER) return;
    this.picks.set(pid, n);
    this.ctx.changed();
  }

  finish() {
    if (this.stage === 'done') return;
    const counts = new Array(MAX_NUMBER + 1).fill(0);
    for (const n of this.picks.values()) counts[n]++;
    this.histogram = counts.slice(1);
    const entries = [...this.picks]
      .filter(([, n]) => counts[n] === 1)
      .map(([id, n]) => ({ id, value: n, label: `${n}번 (유일!)` }));
    this.result = { ranked: rankEntries(entries, false), participants: [...this.picks.keys()] };
    this.stage = 'done';
    this.ctx.finish(this.result);
  }

  view(pid) {
    const myPick = this.picks.get(pid) || null;
    const v = { stage: this.stage, endsAt: this.endsAt, max: MAX_NUMBER, myPick, pickedCount: this.picks.size };
    if (this.stage === 'done') {
      v.result = resultView(this.result, pid, this.ctx.nameOf);
      v.histogram = this.histogram;
      v.mySameCount = myPick ? this.histogram[myPick - 1] : 0;
    }
    return v;
  }

  adminView() {
    const actions = [];
    let info = '';
    if (this.stage === 'intro') actions.push({ action: 'start', label: '▶ 숫자 고르기 시작' });
    if (this.stage === 'play') {
      info = `선택 완료 ${this.picks.size}명`;
      actions.push({ action: 'end', label: '마감하고 결과 보기', danger: true });
    }
    return { stage: this.stage, endsAt: this.endsAt, info, actions };
  }
}

module.exports = UniqueNumber;
