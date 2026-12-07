// 10초 멈추기 (숫자가 사라진 뒤 감으로 10.00초에 정지)
const SoloChallenge = require('./solo');

const TARGET_MS = 10000;
const HIDE_AFTER_MS = 3000;

class Stop10 extends SoloChallenge {
  static meta = {
    id: 'stop10',
    name: '10초 멈추기',
    emoji: '⏱',
    howTo: '[시작]을 누르면 시간이 흐르고, 3초 뒤 숫자가 사라져요. 마음속으로 세다가 딱 10.00초에 [STOP]! 10초에 가장 가까운 사람이 승리. 기회는 한 번!',
  };

  constructor(ctx) {
    super(ctx, {
      playMs: 40000,
      higherIsBetter: false,
      startLabel: '▶ 10초 멈추기 시작',
      extra: { target: TARGET_MS, hideAfter: HIDE_AFTER_MS },
      parse(data) {
        const ms = Math.round(Number(data.ms));
        if (!Number.isFinite(ms) || ms < 1000 || ms > 60000) return null;
        const diff = ms - TARGET_MS;
        const sign = diff >= 0 ? '+' : '-';
        return { value: Math.abs(diff), label: `${(ms / 1000).toFixed(2)}초 (${sign}${(Math.abs(diff) / 1000).toFixed(2)})` };
      },
    });
  }
}

module.exports = Stop10;
