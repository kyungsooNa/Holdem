import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { HoldemGame } from '../engine/game';
import { equityVsKnown, HandRecord, reviewHand } from './review';

const c = parseCards;

describe('복기', () => {
  it('상대 패를 알 때 승률: 리버 확정', () => {
    expect(equityVsKnown(c('As Ah'), [c('Ks Kh')], c('2c 7d 9s Jh 3c'))).toBe(1);
    expect(equityVsKnown(c('As Ah'), [c('Ks Kh')], c('2c 7d 9s Jh Kc'))).toBe(0);
  });

  it('턴 전수 계산: AA vs KK, K 1장 남음', () => {
    // 남은 44장 중 K 2장 → 2/44 패배
    expect(equityVsKnown(c('As Ah'), [c('Ks Kh')], c('2c 7d 9s 3h'))).toBeCloseTo(42 / 44, 10);
  });

  it('실제 게임 기록으로 내 결정마다 복기 생성', () => {
    const g = new HoldemGame(
      [
        { name: '나', stack: 1000, isHuman: true },
        { name: 'B', stack: 1000 },
        { name: 'C', stack: 1000 },
      ],
      { smallBlind: 5, bigBlind: 10, seed: 11 },
    );
    g.startHand();
    while (g.handInProgress) {
      const la = g.legalActions();
      g.act(la.canCheck ? { type: 'check' } : { type: 'call' });
    }
    const rec: HandRecord = {
      handNumber: 1,
      heroSeat: 0,
      bigBlind: 10,
      button: g.button,
      board: g.board,
      players: g.players.map((p) => ({ id: p.id, name: p.name, hole: p.hole, inHand: p.inHand, startStack: 1000 })),
      history: g.history,
      result: g.result!,
    };
    const reviews = reviewHand(rec, 500);
    const heroActions = g.history.filter((a) => a.seat === 0).length;
    expect(reviews.length).toBe(heroActions);
    for (const r of reviews) {
      expect(r.estimated).toBeGreaterThanOrEqual(0);
      expect(r.estimated).toBeLessThanOrEqual(1);
      expect(r.note.length).toBeGreaterThan(0);
    }
  });
});
