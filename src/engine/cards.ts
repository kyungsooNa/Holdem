/**
 * 카드 표현: 0..51 정수.
 *   rank = card >> 2  (0 = '2', 12 = 'A')
 *   suit = card & 3   (0 = ♠, 1 = ♥, 2 = ♦, 3 = ♣)
 */
export type Card = number;

export const RANK_CHARS = '23456789TJQKA';
export const SUIT_CHARS = 'shdc';
export const SUIT_SYMBOLS = ['♠', '♥', '♦', '♣'];

export const rankOf = (c: Card): number => c >> 2;
export const suitOf = (c: Card): number => c & 3;
export const makeCard = (rank: number, suit: number): Card => (rank << 2) | suit;

/** 화면 표시용 랭크 (T → 10) */
export const rankLabel = (rank: number): string => (rank === 8 ? '10' : RANK_CHARS[rank]);

/** "As", "Th", "2c" 형식 파싱 */
export function parseCard(s: string): Card {
  const r = RANK_CHARS.indexOf(s[0].toUpperCase());
  const su = SUIT_CHARS.indexOf(s[1].toLowerCase());
  if (r < 0 || su < 0) throw new Error(`잘못된 카드: ${s}`);
  return makeCard(r, su);
}

export const parseCards = (s: string): Card[] =>
  s.trim() === '' ? [] : s.trim().split(/\s+/).map(parseCard);

export const cardToString = (c: Card): string => RANK_CHARS[rankOf(c)] + SUIT_CHARS[suitOf(c)];

export const fullDeck = (): Card[] => Array.from({ length: 52 }, (_, i) => i);

/** 시드 기반 난수 (mulberry32). 테스트 재현용 */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates 셔플 (제자리) */
export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** 스타팅 핸드 표기: "AKs", "AKo", "77" */
export function handClass(a: Card, b: Card): string {
  let r1 = rankOf(a);
  let r2 = rankOf(b);
  if (r1 < r2) [r1, r2] = [r2, r1];
  if (r1 === r2) return RANK_CHARS[r1] + RANK_CHARS[r2];
  return RANK_CHARS[r1] + RANK_CHARS[r2] + (suitOf(a) === suitOf(b) ? 's' : 'o');
}
