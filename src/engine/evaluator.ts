import { Card, rankLabel } from './cards';

/**
 * 족보 평가기.
 * 점수 = category * 16^5 + 5개의 랭크(각 4비트). 높을수록 강함.
 * 5~7장 어느 개수든 평가 가능 (최고 5장 조합 기준).
 */
export enum HandCategory {
  HighCard = 0,
  OnePair = 1,
  TwoPair = 2,
  Trips = 3,
  Straight = 4,
  Flush = 5,
  FullHouse = 6,
  Quads = 7,
  StraightFlush = 8,
}

export const CATEGORY_NAMES_KO = [
  '하이카드',
  '원페어',
  '투페어',
  '트리플',
  '스트레이트',
  '플러시',
  '풀하우스',
  '포카드',
  '스트레이트 플러시',
];

const SHIFT = 1 << 20; // 16^5

export const categoryOf = (score: number): HandCategory => Math.floor(score / SHIFT);

function pack(cat: number, r: number[]): number {
  let s = cat;
  for (let i = 0; i < 5; i++) s = s * 16 + (r[i] ?? 0);
  return s;
}

/** 5연속 비트의 최상위 랭크. A-2-3-4-5(휠)은 3('5')을 반환. 없으면 -1 */
function straightHigh(mask: number): number {
  // 비트 0 = A(로우), 비트 1..13 = 2..A
  const m = (mask << 1) | ((mask >> 12) & 1);
  for (let hi = 13; hi >= 4; hi--) {
    if (((m >> (hi - 4)) & 31) === 31) return hi - 1;
  }
  return -1;
}

function topBits(mask: number, n: number): number[] {
  const out: number[] = [];
  for (let r = 12; r >= 0 && out.length < n; r--) if (mask & (1 << r)) out.push(r);
  return out;
}

const counts = new Int8Array(13);
const suitMasks = new Int32Array(4);
const suitCounts = new Int8Array(4);

export function evaluate(cards: ArrayLike<Card>, n: number = cards.length): number {
  counts.fill(0);
  suitMasks.fill(0);
  suitCounts.fill(0);
  let rankMask = 0;
  for (let i = 0; i < n; i++) {
    const c = cards[i];
    const r = c >> 2;
    const s = c & 3;
    counts[r]++;
    suitMasks[s] |= 1 << r;
    suitCounts[s]++;
    rankMask |= 1 << r;
  }

  // 플러시 / 스트레이트 플러시
  for (let s = 0; s < 4; s++) {
    if (suitCounts[s] >= 5) {
      const sh = straightHigh(suitMasks[s]);
      if (sh >= 0) return pack(HandCategory.StraightFlush, [sh]);
      return pack(HandCategory.Flush, topBits(suitMasks[s], 5));
    }
  }

  let quad = -1;
  const trips: number[] = [];
  const pairs: number[] = [];
  for (let r = 12; r >= 0; r--) {
    const c = counts[r];
    if (c === 4) quad = r;
    else if (c === 3) trips.push(r);
    else if (c === 2) pairs.push(r);
  }

  if (quad >= 0) {
    return pack(HandCategory.Quads, [quad, topBits(rankMask & ~(1 << quad), 1)[0]]);
  }
  if (trips.length > 0 && (trips.length > 1 || pairs.length > 0)) {
    const t = trips[0];
    const p = trips.length > 1 ? Math.max(trips[1], pairs[0] ?? -1) : pairs[0];
    return pack(HandCategory.FullHouse, [t, p]);
  }
  const sh = straightHigh(rankMask);
  if (sh >= 0) return pack(HandCategory.Straight, [sh]);
  if (trips.length > 0) {
    return pack(HandCategory.Trips, [trips[0], ...topBits(rankMask & ~(1 << trips[0]), 2)]);
  }
  if (pairs.length >= 2) {
    const [p1, p2] = pairs;
    return pack(HandCategory.TwoPair, [p1, p2, topBits(rankMask & ~(1 << p1) & ~(1 << p2), 1)[0]]);
  }
  if (pairs.length === 1) {
    return pack(HandCategory.OnePair, [pairs[0], ...topBits(rankMask & ~(1 << pairs[0]), 3)]);
  }
  return pack(HandCategory.HighCard, topBits(rankMask, 5));
}

function ranksOf(score: number): number[] {
  const r: number[] = [];
  let s = score;
  for (let i = 0; i < 5; i++) {
    r.unshift(s % 16);
    s = Math.floor(s / 16);
  }
  return r;
}

/** 사람이 읽는 족보 설명: "A 탑", "K 원페어", "Q·5 투페어" ... */
export function describeHand(score: number): string {
  const cat = categoryOf(score);
  const r = ranksOf(score).map(rankLabel);
  switch (cat) {
    case HandCategory.HighCard:
      return `${r[0]} 탑`;
    case HandCategory.OnePair:
      return `${r[0]} 원페어`;
    case HandCategory.TwoPair:
      return `${r[0]}·${r[1]} 투페어`;
    case HandCategory.Trips:
      return `${r[0]} 트리플`;
    case HandCategory.Straight:
      return `${r[0]} 스트레이트`;
    case HandCategory.Flush:
      return `${r[0]} 플러시`;
    case HandCategory.FullHouse:
      return `${r[0]} 풀하우스`;
    case HandCategory.Quads:
      return `${r[0]} 포카드`;
    case HandCategory.StraightFlush:
      return r[0] === 'A' ? '로열 스트레이트 플러시' : `${r[0]} 스트레이트 플러시`;
  }
}

