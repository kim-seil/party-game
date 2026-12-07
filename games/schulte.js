// 1~25 순서대로 누르기 (모두 동시에 시작, 완료 시간 경쟁)
const SoloChallenge = require('./solo');

const PLAY_MS = 60000;
const SIZE = 25;
const MIN_HUMAN_MS = 3000;
const UNFINISHED_BASE = 1e7; // 미완료자는 완료자보다 뒤, 진행도가 높을수록 앞

class Schulte extends SoloChallenge {
  static meta = {
    id: 'schulte',
    name: '1~25 순서대로 누르기',
    emoji: '🔟',
    howTo: '뒤섞인 숫자 1부터 25까지를 순서대로 빠르게 터치! 가장 빨리 끝낸 사람이 승리. 제한 시간 60초, 못 끝내면 누른 개수로 순위가 정해져요.',
  };

  constructor(ctx) {
    super(ctx, {
      countdownMs: 3000,
      playMs: PLAY_MS,
      graceMs: 1500,
      higherIsBetter: false,
      startLabel: '▶ 1~25 시작',
      extra: { size: SIZE },
      parse(data) {
        if (data.ms != null) {
          const ms = Math.round(Number(data.ms));
          if (!Number.isFinite(ms) || ms < MIN_HUMAN_MS || ms > PLAY_MS + 3000) return null;
          return { value: ms, label: `${(ms / 1000).toFixed(2)}초` };
        }
        const progress = Math.floor(Number(data.progress));
        if (!Number.isFinite(progress) || progress <= 0 || progress >= SIZE) return null;
        return { value: UNFINISHED_BASE + (SIZE - progress), label: `${progress}/${SIZE} (시간 초과)` };
      },
    });
  }
}

module.exports = Schulte;
