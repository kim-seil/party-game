// 개인 도전형 게임 공통: 제한 시간 안에 각자 플레이하고 결과를 제출
const { rankEntries, resultView } = require('./util');

class SoloChallenge {
  // opts: {
  //   countdownMs  0이면 바로 시작, 아니면 3·2·1 후 모두 동시 시작
  //   playMs       플레이 시간
  //   graceMs      종료 후 마지막 제출 대기
  //   higherIsBetter
  //   allowUpdate  진행 중 점수 갱신 허용 (false면 1회 제출, 전원 제출 시 자동 종료)
  //   parse(data, prev, game) → { value, label } | null   (검증 + 점수 계산)
  //   extra        클라이언트에 함께 보낼 설정값
  //   startLabel   사회자 시작 버튼 문구
  // }
  constructor(ctx, opts) {
    this.ctx = ctx;
    this.opts = { countdownMs: 0, graceMs: 1000, allowUpdate: false, extra: {}, ...opts };
    this.id = this.constructor.meta.id;
    this.stage = 'intro';
    this.endsAt = 0;
    this.startAt = 0;
    this.expected = 0;
    this.submissions = new Map(); // id → { value, label }
    this.result = null;
  }

  admin(action) {
    const { countdownMs, playMs, graceMs } = this.opts;
    if (action === 'start' && this.stage === 'intro') {
      const begin = () => {
        this.stage = 'play';
        this.startAt = Date.now();
        this.endsAt = this.startAt + playMs;
        this.expected = this.ctx.online().length;
        this.ctx.later(playMs + graceMs, () => this.finish());
      };
      if (countdownMs) {
        this.stage = 'countdown';
        this.endsAt = Date.now() + countdownMs;
        this.ctx.later(countdownMs, begin);
      } else {
        begin();
      }
    } else if (action === 'end' && (this.stage === 'play' || this.stage === 'countdown')) {
      this.finish();
    }
  }

  input(pid, data) {
    if (this.stage !== 'play') return;
    const prev = this.submissions.get(pid) || null;
    if (prev && !this.opts.allowUpdate) return;
    const r = this.opts.parse(data, prev, this);
    if (!r) return;
    this.submissions.set(pid, r);
    this.ctx.changed();
    if (!this.opts.allowUpdate && this.submissions.size >= this.expected) this.ctx.later(1500, () => this.finish());
  }

  finish() {
    if (this.stage === 'done') return;
    const entries = [...this.submissions].map(([id, s]) => ({ id, value: s.value, label: s.label }));
    this.result = { ranked: rankEntries(entries, this.opts.higherIsBetter), participants: [...this.submissions.keys()] };
    this.stage = 'done';
    this.ctx.finish(this.result);
  }

  view(pid) {
    const v = {
      stage: this.stage,
      endsAt: this.endsAt,
      mySubmission: this.submissions.get(pid) || null,
      submittedCount: this.submissions.size,
      ...this.opts.extra,
    };
    if (this.stage === 'done') v.result = resultView(this.result, pid, this.ctx.nameOf);
    return v;
  }

  adminView() {
    const actions = [];
    let info = '';
    if (this.stage === 'intro') actions.push({ action: 'start', label: this.opts.startLabel || '▶ 시작' });
    if (this.stage === 'play') {
      info = this.opts.allowUpdate
        ? `참여 ${this.submissions.size}명`
        : `제출 ${this.submissions.size}/${this.expected}명 (접속자 모두 제출하면 자동 종료)`;
    }
    if (this.stage === 'play' || this.stage === 'countdown') actions.push({ action: 'end', label: '마감하고 결과 보기', danger: true });
    return { stage: this.stage, endsAt: this.endsAt, info, actions };
  }
}

module.exports = SoloChallenge;
