import { describe, expect, it } from 'vitest';
import { HoldemGame, PlayerState } from './game';

const seats = (...stacks: number[]) => stacks.map((s, i) => ({ name: `P${i}`, stack: s }));

describe('게임 진행', () => {
  it('3인: 블라인드와 액션 순서', () => {
    const g = new HoldemGame(seats(1000, 1000, 1000), { smallBlind: 5, bigBlind: 10, seed: 1 });
    g.startHand();
    expect(g.button).toBe(0);
    expect(g.sbSeat).toBe(1);
    expect(g.bbSeat).toBe(2);
    expect(g.toAct).toBe(0); // UTG = 버튼 (3인)
    expect(g.players.every((p) => p.hole.length === 2)).toBe(true);
    g.act({ type: 'call' });
    g.act({ type: 'call' });
    expect(g.toAct).toBe(2); // BB 옵션
    g.act({ type: 'check' });
    expect(g.street).toBe('flop');
    expect(g.board.length).toBe(3);
    expect(g.toAct).toBe(1); // 버튼 다음
  });

  it('헤즈업: 버튼이 SB, 프리플랍 먼저 / 포스트플랍 나중', () => {
    const g = new HoldemGame(seats(1000, 1000), { smallBlind: 5, bigBlind: 10, seed: 2 });
    g.startHand();
    expect(g.sbSeat).toBe(g.button);
    expect(g.toAct).toBe(g.button);
    g.act({ type: 'call' });
    g.act({ type: 'check' });
    expect(g.street).toBe('flop');
    expect(g.toAct).toBe(g.bbSeat);
  });

  it('모두 폴드하면 마지막 사람이 팟 획득', () => {
    const g = new HoldemGame(seats(1000, 1000, 1000), { smallBlind: 5, bigBlind: 10, seed: 3 });
    g.startHand();
    g.act({ type: 'fold' });
    g.act({ type: 'fold' });
    expect(g.handInProgress).toBe(false);
    expect(g.players[2].stack).toBe(1005);
    expect(g.result!.showdown).toBe(false);
  });

  it('최소 레이즈', () => {
    const g = new HoldemGame(seats(1000, 1000, 1000), { smallBlind: 5, bigBlind: 10, seed: 4 });
    g.startHand();
    expect(g.legalActions().minRaiseTo).toBe(20);
    g.act({ type: 'raise', to: 50 }); // +40
    expect(g.legalActions().minRaiseTo).toBe(90);
    g.act({ type: 'raise', to: 10 }); // 최소로 보정
    expect(g.currentBet).toBe(90);
  });

  it('짧은 올인 레이즈는 이미 액션한 사람에게 레이즈를 다시 열지 않음', () => {
    const g = new HoldemGame(seats(1000, 1000, 125), { smallBlind: 5, bigBlind: 10, seed: 5 });
    g.startHand(); // 버튼 0, SB 1, BB 2
    g.act({ type: 'raise', to: 100 }); // P0 레이즈 (+90)
    g.act({ type: 'call' }); // P1 콜
    g.act({ type: 'raise', to: 125 }); // P2 올인 (+25, 미완성 레이즈)
    expect(g.toAct).toBe(0);
    expect(g.legalActions().canRaise).toBe(false);
    expect(g.legalActions().callAmount).toBe(25);
  });

  it('사이드팟 계산', () => {
    const mk = (id: number, totalBet: number, folded = false): PlayerState => ({
      id, name: '', isHuman: false, stack: 0, hole: [], inHand: true, folded, allIn: false,
      streetBet: 0, totalBet, lastAction: null,
    });
    const pots = HoldemGame.buildPots([mk(0, 100), mk(1, 300), mk(2, 300), mk(3, 200, true)]);
    expect(pots).toEqual([
      { amount: 400, eligible: [0, 1, 2] },
      { amount: 500, eligible: [1, 2] },
    ]);
  });

  it('무작위 플레이 1000핸드: 칩 총량 보존, 예외 없음', () => {
    const g = new HoldemGame(seats(500, 800, 1200, 300, 1000, 50), { smallBlind: 5, bigBlind: 10, ante: 1, seed: 6 });
    const total = 500 + 800 + 1200 + 300 + 1000 + 50;
    let r = 12345;
    const rand = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let h = 0; h < 1000; h++) {
      if (!g.startHand()) {
        for (const p of g.players) if (p.stack === 0) p.stack = 500;
        g.startHand();
      }
      let guard = 0;
      while (g.handInProgress) {
        if (++guard > 200) throw new Error('무한 루프');
        const la = g.legalActions();
        const x = rand();
        if (la.canRaise && x < 0.2) g.act({ type: 'raise', to: la.minRaiseTo + Math.floor(rand() * (la.maxRaiseTo - la.minRaiseTo + 1)) });
        else if (la.canCheck) g.act({ type: 'check' });
        else if (x < 0.75) g.act({ type: 'call' });
        else g.act({ type: 'fold' });
      }
      const chips = g.players.reduce((s, p) => s + p.stack, 0);
      const rebuys = chips - total;
      expect(rebuys % 500).toBe(0);
      expect(g.players.every((p) => p.stack >= 0)).toBe(true);
      const net = Object.values(g.result!.net).reduce((s, v) => s + v, 0);
      expect(net).toBe(0);
    }
  });

  it('한국식 프리셋', () => {
    const g = new HoldemGame(seats(100000, 100000, 100000), { smallBlind: 1000, bigBlind: 2000, seed: 7 });
    g.startHand();
    const k = g.koreanPresets();
    expect(k.bbing).toBe(4000);
    expect(k.ddadang).toBe(4000);
    // 팟 3000 + 콜 2000 = 5000 → 하프 = 2000 + 2500
    expect(k.half).toBe(4500);
    expect(k.full).toBe(7000);
    expect(k.allin).toBe(100000);
  });
});
