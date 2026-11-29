import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import type { ActionRecord } from '../engine/game';
import { analyze } from './equity';
import { chenScore, comboIndex, estimateRanges, preflopPercentile, uniformRange } from './range';

const c = parseCards;
const rec = (r: Partial<ActionRecord>): ActionRecord => ({
  seat: 1,
  street: 'preflop',
  kind: 'call',
  label: '',
  toCall: 0,
  potBefore: 30,
  paid: 0,
  streetBetAfter: 0,
  raisesBefore: 0,
  allIn: false,
  ...r,
});

/** 특정 핸드 클래스들만 1, 나머지 0 인 범위 */
function onlyHands(...specs: string[]) {
  const w = uniformRange().fill(0);
  for (const s of specs) {
    const [a, b] = c(s);
    w[comboIndex(a, b)] = 1;
    w[comboIndex(b, a)] = 1;
  }
  return w;
}

describe('프리플랍 순위', () => {
  it('Chen 점수', () => {
    expect(chenScore('AA')).toBe(20);
    expect(chenScore('KK')).toBe(16);
    expect(chenScore('AKs')).toBe(12);
    expect(chenScore('22')).toBe(5);
  });

  it('AA 가 최상위, 72o 가 최하위권', () => {
    const [a, b] = c('As Ah');
    const [x, y] = c('7c 2d');
    expect(preflopPercentile(a, b)).toBeLessThan(0.01);
    expect(preflopPercentile(x, y)).toBeGreaterThan(0.9);
  });
});

describe('범위 추정', () => {
  it('레이즈한 상대가 림프한 상대보다 범위가 좁다', () => {
    const history = [
      rec({ seat: 1, kind: 'call', toCall: 20 }),
      rec({ seat: 2, kind: 'raise', toCall: 20, raisesBefore: 0 }),
    ];
    const [limp, raise] = estimateRanges(history, [], [1, 2], 20, c('Ah Kd'));
    expect(raise.width).toBeLessThan(limp.width);
    expect(limp.width).toBeLessThan(1);
  });

  it('3벳은 오픈 레이즈보다 좁다', () => {
    const [open] = estimateRanges([rec({ kind: 'raise', raisesBefore: 0 })], [], [1], 20, []);
    const [three] = estimateRanges([rec({ kind: 'raise', raisesBefore: 1 })], [], [1], 20, []);
    expect(three.width).toBeLessThan(open.width);
  });

  it('내 카드가 들어간 조합은 0', () => {
    const [r] = estimateRanges([], [], [1], 20, c('As Kd'));
    const [a, k] = c('As Kd');
    const [q] = c('Qc');
    expect(r.weights[comboIndex(a, q)]).toBe(0);
    expect(r.weights[comboIndex(k, q)]).toBe(0);
  });

  it('포스트플랍 벳: 강한 패 가중치가 약한 패보다 높다', () => {
    const board = c('Kh 7c 2d');
    const [r] = estimateRanges([rec({ street: 'flop', kind: 'bet', potBefore: 100, paid: 70 })], board, [1], 20, []);
    const [k1, k2] = c('Ks Kd');
    const [x, y] = c('4s 3h');
    expect(r.weights[comboIndex(k1, k2)]).toBe(1);
    expect(r.weights[comboIndex(x, y)]).toBeLessThan(0.5);
  });
});

describe('범위 반영 승률', () => {
  it('정확 계산: 상대 범위가 KK 한 조합이면 그 상대와의 승률과 같다', () => {
    const hero = c('Ah Ad');
    const board = c('2c 7s 9d');
    const range = onlyHands('Kh Kd');
    const r = analyze({ hero, board, opponents: 1, ranges: [range] });
    expect(r.rangeAware).toBe(true);
    // AA vs KK, 플랍 279: K 두 장 남음 → 지는 경우 = 턴/리버에 K (러너러너 등 포함) ~ 8.4%
    expect(r.lose).toBeGreaterThan(0.07);
    expect(r.lose).toBeLessThan(0.1);
    expect(r.beatingNow!.prob).toBe(0);
  });

  it('몬테카를로: 상대가 AA 만 들고 있으면 KK 승률이 크게 떨어진다', () => {
    const hero = c('Ks Kc');
    const vsAll = analyze({ hero, board: [], opponents: 1, iterations: 20000, seed: 1 });
    const vsAA = analyze({ hero, board: [], opponents: 1, iterations: 20000, seed: 1, ranges: [onlyHands('Ah Ad', 'As Ad', 'Ah As')] });
    expect(vsAll.win).toBeGreaterThan(0.8);
    expect(vsAA.win).toBeGreaterThan(0.15);
    expect(vsAA.win).toBeLessThan(0.23);
  });
});
