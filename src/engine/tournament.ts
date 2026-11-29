import type { HoldemGame } from './game';

export interface BlindLevel {
  smallBlind: number;
  bigBlind: number;
  ante: number;
}

const MAN = 10_000;

/** 블라인드 레벨 (시작 칩 10억 = 레벨 1 기준 100BB) */
export const BLIND_LEVELS: BlindLevel[] = [
  [500, 1000, 0],
  [1000, 2000, 0],
  [1500, 3000, 0],
  [2500, 5000, 500],
  [4000, 8000, 1000],
  [6000, 12000, 1500],
  [10000, 20000, 2500],
  [15000, 30000, 4000],
  [25000, 50000, 6000],
  [40000, 80000, 10000],
  [60000, 120000, 15000],
  [100000, 200000, 25000],
].map(([sb, bb, ante]) => ({ smallBlind: sb * MAN, bigBlind: bb * MAN, ante: ante * MAN }));

export interface Elimination {
  seat: number;
  place: number;
  handNumber: number;
}

/**
 * 토너먼트 진행: 레벨업, 탈락/순위 관리. 게임 엔진과 분리된 상태 객체.
 */
export class Tournament {
  level = 0;
  handsThisLevel = 0;
  eliminations: Elimination[] = [];

  constructor(
    readonly handsPerLevel: number,
    readonly totalPlayers: number,
  ) {}

  get blinds(): BlindLevel {
    return BLIND_LEVELS[Math.min(this.level, BLIND_LEVELS.length - 1)];
  }

  get handsToNextLevel(): number {
    return this.handsPerLevel - this.handsThisLevel;
  }

  isEliminated(seat: number) {
    return this.eliminations.some((e) => e.seat === seat);
  }

  /** 핸드 시작 전에 호출: 필요하면 레벨업하고 블라인드 적용. 레벨업했으면 true */
  beforeHand(game: HoldemGame): boolean {
    let leveled = false;
    if (this.handsThisLevel >= this.handsPerLevel && this.level < BLIND_LEVELS.length - 1) {
      this.level++;
      this.handsThisLevel = 0;
      leveled = true;
    }
    const b = this.blinds;
    game.setBlinds(b.smallBlind, b.bigBlind, b.ante);
    return leveled;
  }

  /**
   * 핸드 종료 후 호출: 칩이 0 이 된 플레이어를 탈락 처리하고 새로 탈락한 기록을 반환.
   * 같은 핸드에 여러 명이 탈락하면 핸드 시작 스택이 컸던 쪽이 더 높은 순위.
   */
  afterHand(game: HoldemGame): Elimination[] {
    this.handsThisLevel++;
    const busted = game.players
      .filter((p) => p.stack === 0 && !this.isEliminated(p.id))
      .sort((a, b) => game.startStacks[a.id] - game.startStacks[b.id]);
    const out: Elimination[] = [];
    let remaining = this.totalPlayers - this.eliminations.length;
    for (const p of busted) {
      const e = { seat: p.id, place: remaining, handNumber: game.handNumber };
      remaining--;
      this.eliminations.push(e);
      out.push(e);
    }
    return out;
  }

  get remaining(): number {
    return this.totalPlayers - this.eliminations.length;
  }

  get finished(): boolean {
    return this.remaining <= 1;
  }

  /** 최종/현재 순위표 (1위부터). 남은 사람은 칩 순 */
  standings(game: HoldemGame): { seat: number; place: number; stack: number; out: boolean }[] {
    const alive = game.players
      .filter((p) => !this.isEliminated(p.id))
      .sort((a, b) => b.stack - a.stack)
      .map((p, i) => ({ seat: p.id, place: i + 1, stack: p.stack, out: false }));
    const out = [...this.eliminations]
      .sort((a, b) => a.place - b.place)
      .map((e) => ({ seat: e.seat, place: e.place, stack: 0, out: true }));
    return [...alive, ...out];
  }
}
