import { describe, expect, it } from 'vitest';
import { HoldemGame } from './game';
import { BLIND_LEVELS, Tournament } from './tournament';

describe('토너먼트', () => {
  it('N핸드마다 레벨업, 블라인드 적용', () => {
    const g = new HoldemGame(
      [
        { name: 'A', stack: 1e9 },
        { name: 'B', stack: 1e9 },
      ],
      { smallBlind: 1, bigBlind: 2, seed: 1 },
    );
    const t = new Tournament(2, 2);
    for (let h = 0; h < 5; h++) {
      t.beforeHand(g);
      g.startHand();
      g.act({ type: 'fold' });
      t.afterHand(g);
    }
    // 핸드 1,2: 레벨0 / 3,4: 레벨1 / 5: 레벨2
    expect(t.level).toBe(2);
    expect(g.config.bigBlind).toBe(BLIND_LEVELS[2].bigBlind);
  });

  it('끝까지 진행하면 순위가 1~N 으로 매겨진다', () => {
    const g = new HoldemGame(
      [1, 2, 3, 4].map((i) => ({ name: `P${i}`, stack: 1e9 })),
      { smallBlind: 1, bigBlind: 2, seed: 9 },
    );
    const t = new Tournament(3, 4);
    let guard = 0;
    while (!t.finished && guard++ < 5000) {
      t.beforeHand(g);
      if (!g.startHand()) break;
      while (g.handInProgress) {
        const la = g.legalActions();
        // 모두 올인 콜 위주로 빨리 끝내기
        if (la.canRaise) g.act({ type: 'raise', to: la.maxRaiseTo });
        else if (la.canCall) g.act({ type: 'call' });
        else g.act({ type: 'check' });
      }
      t.afterHand(g);
    }
    expect(t.finished).toBe(true);
    const places = t.standings(g).map((s) => s.place).sort();
    expect(places).toEqual([1, 2, 3, 4]);
    const winner = t.standings(g)[0];
    expect(winner.stack).toBe(4e9);
  });
});
