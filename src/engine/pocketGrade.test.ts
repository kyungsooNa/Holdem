import { describe, expect, it } from 'vitest';
import { parseCards } from './cards';
import { POCKET_GRADES, pocketStars, topPercent } from './pocketGrade';

const stars = (s: string) => {
  const [a, b] = parseCards(s);
  return pocketStars(a, b);
};

describe('포켓 등급', () => {
  it('표기 해석', () => {
    expect(stars('As Ad')).toBe(5);
    expect(stars('As Ks')).toBe(5);
    expect(stars('As Kd')).toBe(4.5); // AK (오프)
    expect(stars('Ks As')).toBe(5); // 순서 무관
    expect(stars('Th Ts')).toBe(4.5);
    expect(stars('8h 7h')).toBe(2);
    expect(stars('8h 7d')).toBe(1); // 87 오프는 표에 없음
    expect(stars('7c 2d')).toBe(1);
  });

  it('표에 중복 없음', () => {
    const all = POCKET_GRADES.flatMap((g) => g.hands);
    expect(new Set(all).size).toBe(all.length);
  });

  it('상위 % 는 등급이 낮을수록 커짐', () => {
    expect(topPercent(5)).toBeCloseTo((6 * 4 + 4) / 1326, 10);
    expect(topPercent(4)).toBeLessThan(topPercent(3));
    expect(topPercent(1)).toBe(1);
  });
});
