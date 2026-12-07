// 다른 색 찾기 (모두 동시에 30초, 통과한 단계 수로 경쟁)
const SoloChallenge = require('./solo');

const PLAY_MS = 30000;
const MAX_LEVELS_PER_SEC = 4; // 사람이 불가능한 속도는 잘라냄
const MAX_SCORE = 100;

class ColorFind extends SoloChallenge {
  static meta = {
    id: 'colorFind',
    name: '다른 색 찾기',
    emoji: '🎨',
    howTo: '여러 칸 중 색이 살짝 다른 한 칸을 찾아 터치! 단계가 오를수록 칸이 많아지고 색 차이가 줄어요. 틀리면 1초 동안 못 눌러요. 30초 동안 가장 많은 단계를 통과하면 승리.',
  };

  constructor(ctx) {
    super(ctx, {
      countdownMs: 3000,
      playMs: PLAY_MS,
      graceMs: 1500,
      higherIsBetter: true,
      allowUpdate: true,
      startLabel: '▶ 다른 색 찾기 시작',
      parse(data, prev, game) {
        const score = Math.floor(Number(data.score));
        if (!Number.isFinite(score) || score <= 0) return null;
        const elapsedSec = Math.min(Date.now() - game.startAt, PLAY_MS) / 1000;
        const capped = Math.min(score, Math.ceil(elapsedSec * MAX_LEVELS_PER_SEC) + 2, MAX_SCORE);
        const best = Math.max(prev ? prev.value : 0, capped);
        return { value: best, label: `${best}단계` };
      },
    });
  }
}

module.exports = ColorFind;
