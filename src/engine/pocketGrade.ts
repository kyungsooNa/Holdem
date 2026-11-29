import { Card, handClass } from './cards';

/**
 * 프리플랍 포켓(스타팅 핸드) 등급. 별 1~5개, 0.5 단위.
 * 표기: s = 같은 무늬, 접미사 없음 = 다른 무늬, T = 10
 */
export const POCKET_GRADES: { stars: number; hands: string[] }[] = [
  { stars: 5, hands: 'AA KK QQ JJ AKs'.split(' ') },
  { stars: 4.5, hands: 'TT AQs AJs AK KQs'.split(' ') },
  { stars: 4, hands: 'ATs KJs AQ 99 QJs KTs'.split(' ') },
  { stars: 3.5, hands: '88 QTs A9s AJ JTs KQ A8s AT'.split(' ') },
  {
    stars: 3,
    hands: 'K9s A7s KJ A5s Q9s T9s 77 J9s A6s QJ A4s KT QT A3s K8s JT A2s Q8s'.split(' '),
  },
  { stars: 2.5, hands: 'T8s K7s 98s 66 J8s A9 K6s K5s A8'.split(' ') },
  { stars: 2, hands: '87s 97s K4s Q7s T7s K9 J7s T9 55 Q6s Q9 K3s J9 A7 Q5s A5 K2s'.split(' ') },
  { stars: 1.5, hands: 'Q4s A6 T6s J6s A4 J5s K8 Q3s 44 T8 A3 J8 Q8 K7 A2 K6'.split(' ') },
];

const GRADE_MAP = new Map<string, number>();
for (const g of POCKET_GRADES) for (const h of g.hands) GRADE_MAP.set(h, g.stars);

/** "AKo" → "AK" (등급표 표기) */
export const gradeLabel = (cls: string): string => (cls.endsWith('o') ? cls.slice(0, 2) : cls);

/** 클래스 표기("AKs", "AKo", "77")의 별 개수. 표에 없으면 1 */
export const starsForClass = (cls: string): number => GRADE_MAP.get(gradeLabel(cls)) ?? 1;

export const pocketStars = (a: Card, b: Card): number => starsForClass(handClass(a, b));

/** 클래스별 조합 수: 페어 6, 수딧 4, 오프수트 12 */
const combosOf = (label: string) => (label.length === 2 ? (label[0] === label[1] ? 6 : 12) : 4);

/**
 * 해당 별 개수 이상인 핸드가 전체 1326 조합 중 차지하는 비율 (= "상위 몇 %").
 */
export function topPercent(stars: number): number {
  let n = 0;
  for (const g of POCKET_GRADES) if (g.stars >= stars) for (const h of g.hands) n += combosOf(h);
  return stars <= 1 ? 1 : n / 1326;
}
