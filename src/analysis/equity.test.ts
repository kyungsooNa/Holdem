import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { analyze, computeOuts } from './equity';

const c = parseCards;

describe('확률 분석', () => {
  it('리버: 넛이면 100%', () => {
    const r = analyze({ hero: c('As Ks'), board: c('Qs Js Ts 2d 3c'), opponents: 1 });
    expect(r.exact).toBe(true);
    expect(r.win).toBe(1);
    expect(r.beatingNow!.prob).toBe(0);
  });

  it('턴: 정확 계산 합계 = 1', () => {
    const r = analyze({ hero: c('Ah Kh'), board: c('Ks 7h 2c 9d'), opponents: 1 });
    expect(r.win + r.tie + r.lose).toBeCloseTo(1, 10);
    const lossSum = r.lossByCategory.reduce((s, g) => s + g.prob, 0);
    expect(lossSum).toBeCloseTo(r.lose, 10);
  });

  it('플랍 정확 계산: 셋 vs 랜덤 핸드', () => {
    const t = performance.now();
    const r = analyze({ hero: c('7s 7d'), board: c('7h Kc 2d'), opponents: 1 });
    const ms = performance.now() - t;
    expect(r.win).toBeGreaterThan(0.9);
    expect(r.samples).toBe(1081 * 990);
    // 지금 나를 이기는 패: KK (K 셋)
    const labels = r.beatingNow!.groups.flatMap((g) => g.hands.map((h) => h.label));
    expect(labels).toContain('K 트리플');
    expect(r.topThreats.map((t) => t.label)).toContain('KK');
    console.log(`flop exact: ${ms.toFixed(0)}ms`);
  });

  it('프리플랍 AA vs KK 류: AA vs 랜덤 ≈ 85%', () => {
    const r = analyze({ hero: c('As Ad'), board: [], opponents: 1, iterations: 40000, seed: 1 });
    expect(r.exact).toBe(false);
    expect(r.win + r.tie / 2).toBeGreaterThan(0.83);
    expect(r.win + r.tie / 2).toBeLessThan(0.87);
  });

  it('72o vs 랜덤 ≈ 35%', () => {
    const r = analyze({ hero: c('7c 2d'), board: [], opponents: 1, iterations: 40000, seed: 2 });
    expect(r.win + r.tie / 2).toBeGreaterThan(0.33);
    expect(r.win + r.tie / 2).toBeLessThan(0.37);
  });

  it('상대가 많을수록 승률 감소', () => {
    const one = analyze({ hero: c('Ah Kd'), board: [], opponents: 1, iterations: 20000, seed: 3 });
    const five = analyze({ hero: c('Ah Kd'), board: [], opponents: 5, iterations: 20000, seed: 3 });
    expect(five.win).toBeLessThan(one.win);
  });

  it('아웃츠: 플러시 드로우 9장', () => {
    const o = computeOuts(c('Ah Kh'), c('2h 7h Qc'))!;
    const flush = o.byCategory.find((g) => g.name === '플러시')!;
    expect(flush.cards.length).toBe(9);
    // A, K 페어 6장 + 플러시 9장
    expect(o.cards.length).toBe(15);
    expect(o.byRiver).toBeCloseTo(1 - (32 * 31) / (47 * 46), 10);
  });

  it('아웃츠: 보드만으로 만들어지는 족보는 제외', () => {
    // 보드에 Q가 붙어 페어가 되는 건 내 개선이 아님
    const o = computeOuts(c('Ah 3d'), c('Qs 8c 5h'))!;
    expect(o.cards.some((card) => card >> 2 === 10)).toBe(false);
  });
});
