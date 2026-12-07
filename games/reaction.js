// 반응속도 대결 (각자 폰에서 3회 측정 → 평균)
const SoloChallenge = require('./solo');

const TRIALS = 3;
const PENALTY_MS = 1000; // 부정출발·예측 터치 벌점
const MIN_HUMAN_MS = 100; // 이보다 빠르면 예측 터치로 간주

class Reaction extends SoloChallenge {
  static meta = {
    id: 'reaction',
    name: '반응속도 대결',
    emoji: '⚡',
    howTo: '빨간 화면이 초록으로 바뀌는 순간 터치! 3번 측정한 평균이 빠를수록 높은 순위. 초록 전에 누르면 부정출발(1000ms 벌점).',
  };

  constructor(ctx) {
    super(ctx, {
      playMs: 45000,
      higherIsBetter: false,
      startLabel: '▶ 반응속도 시작',
      extra: { trials: TRIALS, penalty: PENALTY_MS },
      parse(data) {
        if (!Array.isArray(data.times) || data.times.length !== TRIALS) return null;
        const times = data.times.map((t) => {
          const n = Math.round(Number(t));
          return Number.isFinite(n) && n >= MIN_HUMAN_MS && n <= PENALTY_MS ? n : PENALTY_MS;
        });
        const avg = Math.round(times.reduce((a, b) => a + b, 0) / TRIALS);
        return { value: avg, label: `평균 ${avg}ms` };
      },
    });
  }
}

module.exports = Reaction;
