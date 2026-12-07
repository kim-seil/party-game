// 게임 공통 유틸: 순위 계산, 포인트 환산, 결과 화면 데이터

// 순위별 포인트 (1등 10 / 2등 7 / 3등 5 / 4~10등 3 / 그 외 참여 1)
function pointsForRank(rank) {
  if (rank === 1) return 10;
  if (rank === 2) return 7;
  if (rank === 3) return 5;
  if (rank <= 10) return 3;
  return 1;
}

// list: [{ id, value, label }] → 공동 순위(1,2,2,4…)를 매겨 정렬된 배열 반환
function rankEntries(list, higherIsBetter) {
  const better = (a, b) => (higherIsBetter ? a.value > b.value : a.value < b.value);
  const sorted = [...list].sort((a, b) => (higherIsBetter ? b.value - a.value : a.value - b.value));
  return sorted.map((e) => ({ ...e, rank: 1 + sorted.filter((x) => better(x, e)).length }));
}

// 게임 종료 화면용: TOP 10 + 내 결과
function resultView(result, pid, nameOf) {
  if (!result) return null;
  const top = result.ranked.slice(0, 10).map((r) => ({
    rank: r.rank,
    name: nameOf(r.id),
    label: r.label,
    isMe: r.id === pid,
  }));
  const mine = result.ranked.find((r) => r.id === pid);
  const played = mine || result.participants.includes(pid);
  return {
    top,
    myRank: mine ? mine.rank : null,
    myLabel: mine ? mine.label : null,
    myPoints: mine ? pointsForRank(mine.rank) : played ? 1 : 0,
    rankedCount: result.ranked.length,
  };
}

module.exports = { pointsForRank, rankEntries, resultView };
