import { describe, expect, it } from 'vitest';
import { parseCards } from './cards';
import { HandCategory, categoryOf, describeHand, evaluate } from './evaluator';

const ev = (s: string) => evaluate(parseCards(s));
const cat = (s: string) => categoryOf(ev(s));

describe('족보 판정', () => {
  it('카테고리 판정', () => {
    expect(cat('As Ks Qs Js Ts 2c 3d')).toBe(HandCategory.StraightFlush);
    expect(cat('9h 9d 9s 9c 2d 3d 4h')).toBe(HandCategory.Quads);
    expect(cat('9h 9d 9s 2c 2d 3d 4h')).toBe(HandCategory.FullHouse);
    expect(cat('9h 9d 9s 2c 2d 2h 4h')).toBe(HandCategory.FullHouse);
    expect(cat('2h 7h 9h Jh Kh As Ad')).toBe(HandCategory.Flush);
    expect(cat('5c 6d 7h 8s 9c Kd Kh')).toBe(HandCategory.Straight);
    expect(cat('Ac 2d 3h 4s 5c Kd Qh')).toBe(HandCategory.Straight);
    expect(cat('Qc Qd Qh 4s 5c Kd 2h')).toBe(HandCategory.Trips);
    expect(cat('Qc Qd 4h 4s 5c Kd 2h')).toBe(HandCategory.TwoPair);
    expect(cat('Qc Qd 4h 7s 5c Kd 2h')).toBe(HandCategory.OnePair);
    expect(cat('Qc 9d 4h 7s 5c Kd 2h')).toBe(HandCategory.HighCard);
  });

  it('휠(A-5)은 6 스트레이트보다 약함', () => {
    expect(ev('Ac 2d 3h 4s 5c')).toBeLessThan(ev('2d 3h 4s 5c 6d'));
  });

  it('휠 스트레이트 플러시', () => {
    expect(describeHand(ev('Ah 2h 3h 4h 5h Kd Qc'))).toBe('5 스트레이트 플러시');
  });

  it('키커 비교', () => {
    expect(ev('Ac Ad Kh 7s 5c 3d 2h')).toBeGreaterThan(ev('Ac Ad Qh 7s 5c 3d 2h'));
    // 6번째 카드는 영향 없음
    expect(ev('Ac Ad Kh 7s 5c 3d 2h')).toBe(ev('Ah As Kd 7c 5d 3c 2s'));
  });

  it('투페어 3개 중 상위 2개 + 최고 키커', () => {
    expect(ev('Kc Kd 7h 7s 2c 2d 3h')).toBe(ev('Kh Ks 7c 7d 3s')); // 2페어는 버리고 3 키커
    expect(describeHand(ev('Kc Kd 7h 7s 2c 2d 3h'))).toBe('K·7 투페어');
  });

  it('트리플 두 개 = 풀하우스', () => {
    expect(describeHand(ev('9h 9d 9s 2c 2d 2h 4h'))).toBe('9 풀하우스');
  });

  it('6장 플러시는 상위 5장', () => {
    expect(ev('2h 4h 6h 8h Th Qh Ac')).toBeGreaterThan(ev('2h 4h 6h 8h Th 9h Ac'));
  });

  it('로열', () => {
    expect(describeHand(ev('As Ks Qs Js Ts'))).toBe('로열 스트레이트 플러시');
  });

  it('5장 전수 분포 (2,598,960)', () => {
    const counts = new Array(9).fill(0);
    const buf = [0, 0, 0, 0, 0];
    for (let a = 0; a < 52; a++)
      for (let b = a + 1; b < 52; b++)
        for (let c = b + 1; c < 52; c++)
          for (let d = c + 1; d < 52; d++)
            for (let e = d + 1; e < 52; e++) {
              buf[0] = a; buf[1] = b; buf[2] = c; buf[3] = d; buf[4] = e;
              counts[categoryOf(evaluate(buf))]++;
            }
    expect(counts).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]);
  });
});
