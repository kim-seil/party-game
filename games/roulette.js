// 최종 이벤트: 응모권 가중치 룰렛 추첨
const crypto = require('crypto');

const SPIN_MS = 6000;
const ANIMATION_NAMES = 40;

class Roulette {
  // store: 영구 저장되는 { prizes: [{ name, winnerId }], excludeWinners }
  // deps: { players(), ticketsOf(id), nameOf(id), changed(), save() }
  constructor(store, deps) {
    this.store = store;
    this.deps = deps;
    this.spin = null;
    this.spinSeq = 0;
  }

  setPrizes(lines) {
    const old = this.store.prizes;
    this.store.prizes = lines
      .map((s) => String(s).trim().slice(0, 40))
      .filter(Boolean)
      .map((name, i) => ({ name, winnerId: old[i] && old[i].name === name ? old[i].winnerId : null }));
    this.deps.save();
    this.deps.changed();
  }

  setExclude(on) {
    this.store.excludeWinners = !!on;
    this.deps.save();
    this.deps.changed();
  }

  winners() {
    return new Set(this.store.prizes.map((p) => p.winnerId).filter(Boolean));
  }

  pool() {
    const won = this.store.excludeWinners ? this.winners() : new Set();
    return this.deps
      .players()
      .filter((p) => !won.has(p.id))
      .map((p) => ({ id: p.id, t: this.deps.ticketsOf(p.id) }));
  }

  draw(index) {
    if (this.spin && !this.spin.done) return 'spinning';
    const prize = this.store.prizes[index];
    if (!prize || prize.winnerId) return 'invalid';
    const pool = this.pool();
    const total = pool.reduce((s, p) => s + p.t, 0);
    if (!total) return 'empty';

    let r = crypto.randomInt(total);
    let winner = pool[pool.length - 1];
    for (const p of pool) {
      if (r < p.t) { winner = p; break; }
      r -= p.t;
    }

    const names = [];
    for (let i = 0; i < ANIMATION_NAMES - 1; i++) names.push(this.deps.nameOf(pool[crypto.randomInt(pool.length)].id));
    names.push(this.deps.nameOf(winner.id));

    const now = Date.now();
    this.spin = { id: ++this.spinSeq, prizeIndex: index, winnerId: winner.id, names, startedAt: now, endsAt: now + SPIN_MS, done: false };
    const spin = this.spin;
    setTimeout(() => {
      spin.done = true;
      prize.winnerId = winner.id;
      this.deps.save();
      this.deps.changed();
    }, SPIN_MS);
    this.deps.changed();
    return 'ok';
  }

  clearWinner(index) {
    const prize = this.store.prizes[index];
    if (!prize || (this.spin && !this.spin.done)) return;
    prize.winnerId = null;
    this.deps.save();
    this.deps.changed();
  }

  view(pid) {
    const pool = this.pool();
    const total = pool.reduce((s, p) => s + p.t, 0);
    const me = pool.find((p) => p.id === pid);
    const s = this.spin;
    return {
      prizes: this.store.prizes.map((p) => ({
        name: p.name,
        winnerName: p.winnerId ? this.deps.nameOf(p.winnerId) : null,
        isMe: p.winnerId === pid,
      })),
      myTickets: this.deps.ticketsOf(pid),
      eligible: !!me,
      myChance: me && total ? Math.round((me.t / total) * 1000) / 10 : 0,
      spin: s && {
        id: s.id,
        prizeName: this.store.prizes[s.prizeIndex] ? this.store.prizes[s.prizeIndex].name : '',
        names: s.names,
        winnerName: this.deps.nameOf(s.winnerId),
        isMe: s.winnerId === pid,
        endsAt: s.endsAt,
        done: s.done,
      },
    };
  }

  adminView() {
    return {
      prizes: this.store.prizes.map((p) => ({ name: p.name, winnerName: p.winnerId ? this.deps.nameOf(p.winnerId) : null })),
      excludeWinners: this.store.excludeWinners,
      spinning: !!(this.spin && !this.spin.done),
      poolSize: this.pool().length,
    };
  }
}

module.exports = Roulette;
