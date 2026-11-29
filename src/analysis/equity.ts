import { Card, handClass } from '../engine/cards';
import { CATEGORY_NAMES_KO, HandCategory, categoryOf, describeHand, evaluate } from '../engine/evaluator';

/**
 * 확률 분석 엔진.
 * 상대 카드는 알 수 없으므로 "상대가 남은 카드 중 아무 두 장이나 같은 확률로 들고 있다"고 가정한다.
 *  - 상대 1명 + 플랍 이후: 가능한 상대 패 × 남은 보드를 전부 대입 (정확한 값)
 *  - 프리플랍 또는 상대 2명 이상: 몬테카를로 시뮬레이션
 */

export interface ComboStat {
  /** 스타팅 핸드 표기 (예: "76s", "KQo", "99") */
  label: string;
  /** 확률 (0~1) */
  prob: number;
}

export interface CategoryStat {
  category: HandCategory;
  name: string;
  prob: number;
  /** 세부 족보별 확률 (예: "K 탑", "Q·8 투페어"), 높은 순 */
  hands: ComboStat[];
}

export interface OutsInfo {
  /** 내 족보를 올려주는 다음 카드 */
  cards: Card[];
  byCategory: { name: string; cards: Card[] }[];
  /** 다음 카드 한 장에서 나올 확률 */
  nextCard: number;
  /** 리버까지 (플랍일 때만) 한 장 이상 나올 확률 */
  byRiver: number | null;
}

export interface AnalysisInput {
  hero: Card[];
  board: Card[];
  /** 남아 있는 상대 수 */
  opponents: number;
  /** 몬테카를로 반복 횟수 */
  iterations?: number;
  /** 테스트용 시드 */
  seed?: number;
}

export interface AnalysisResult {
  win: number;
  tie: number;
  lose: number;
  exact: boolean;
  samples: number;
  opponents: number;
  /** 현재 내 족보 (보드가 깔린 뒤) 또는 스타팅 핸드 표기 */
  heroHand: string;
  /**
   * 지금 이 순간 나를 이기고 있는 상대 패 (플랍 이후만).
   * prob 은 상대 1명 기준, anyOpponent 는 상대 N명 중 한 명이라도 해당할 확률(근사).
   */
  beatingNow: { prob: number; anyOpponent: number; groups: CategoryStat[] } | null;
  /** 리버까지 갔을 때 내가 지는 경우를 상대의 최종 족보별로 나눈 것 (합 = lose) */
  lossByCategory: CategoryStat[];
  /** 나를 이기는 상대 패 상위 목록 (합이 lose 이하) */
  topThreats: ComboStat[];
  outs: OutsInfo | null;
}

const TOP_HANDS_PER_GROUP = 6;
const TOP_THREATS = 12;

function remainingDeck(dead: Card[]): Card[] {
  const used = new Uint8Array(52);
  for (const c of dead) used[c] = 1;
  const out: Card[] = [];
  for (let c = 0; c < 52; c++) if (!used[c]) out.push(c);
  return out;
}

/** 점수 상위 자리(카테고리 + 랭크 2개)만 남긴 키. 세부 족보 설명용 */
const DETAIL_DIV = 16 * 16 * 16;

/** 상대가 나를 이긴 경우 누적: 족보별 / 세부 족보별 / 상대 스타팅 핸드별 */
class LossTally {
  byCat = new Float64Array(9);
  byDetail = new Map<number, number>();
  byHand = new Map<string, number>();

  add(score: number, label: string, w: number) {
    this.byCat[categoryOf(score)] += w;
    const k = Math.floor(score / DETAIL_DIV);
    this.byDetail.set(k, (this.byDetail.get(k) ?? 0) + w);
    this.byHand.set(label, (this.byHand.get(label) ?? 0) + w);
  }

  categories(total: number): CategoryStat[] {
    const details: Map<string, number>[] = Array.from({ length: 9 }, () => new Map());
    for (const [k, w] of this.byDetail) {
      const score = k * DETAIL_DIV;
      const m = details[categoryOf(score)];
      const d = describeHand(score);
      m.set(d, (m.get(d) ?? 0) + w);
    }
    const out: CategoryStat[] = [];
    for (let cat = 8; cat >= 0; cat--) {
      if (this.byCat[cat] <= 0) continue;
      out.push({
        category: cat,
        name: CATEGORY_NAMES_KO[cat],
        prob: this.byCat[cat] / total,
        hands: topN(details[cat], total, TOP_HANDS_PER_GROUP),
      });
    }
    return out.sort((a, b) => b.prob - a.prob);
  }
}

function topN(m: Map<string, number>, total: number, n: number): ComboStat[] {
  return [...m.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([label, w]) => ({ label, prob: w / total }));
}

export function computeOuts(hero: Card[], board: Card[]): OutsInfo | null {
  if (board.length < 3 || board.length > 4) return null;
  const deck = remainingDeck([...hero, ...board]);
  const curCat = categoryOf(evaluate([...hero, ...board]));
  const cards: Card[] = [];
  const groups = new Map<number, Card[]>();
  for (const c of deck) {
    const newCat = categoryOf(evaluate([...hero, ...board, c]));
    const boardCat = categoryOf(evaluate([...board, c]));
    // 내 족보가 올라가고, 그게 보드만으로 만들어지는 족보보다 높아야 진짜 아웃츠
    if (newCat > curCat && newCat > boardCat) {
      cards.push(c);
      if (!groups.has(newCat)) groups.set(newCat, []);
      groups.get(newCat)!.push(c);
    }
  }
  const n = deck.length;
  const k = cards.length;
  return {
    cards,
    byCategory: [...groups.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([cat, cs]) => ({ name: CATEGORY_NAMES_KO[cat], cards: cs })),
    nextCard: k / n,
    byRiver: board.length === 3 ? 1 - ((n - k) * (n - k - 1)) / (n * (n - 1)) : null,
  };
}

/** 지금 보드 기준으로 나를 이기고 있는 상대 패 (상대 1명 기준) */
function beatingNow(hero: Card[], board: Card[], opponents: number): AnalysisResult['beatingNow'] {
  if (board.length < 3) return null;
  const deck = remainingDeck([...hero, ...board]);
  const heroScore = evaluate([...hero, ...board]);
  const tally = new LossTally();
  let total = 0;
  let beat = 0;
  const buf = [...board, 0, 0];
  const bl = board.length;
  for (let i = 0; i < deck.length; i++) {
    for (let j = i + 1; j < deck.length; j++) {
      total++;
      buf[bl] = deck[i];
      buf[bl + 1] = deck[j];
      const s = evaluate(buf, bl + 2);
      if (s > heroScore) {
        beat++;
        tally.add(s, handClass(deck[i], deck[j]), 1);
      }
    }
  }
  const p = beat / total;
  return { prob: p, anyOpponent: 1 - Math.pow(1 - p, opponents), groups: tally.categories(total) };
}

/** 상대 1명, 보드 3장 이상: 정확한 전수 계산 */
function exactHeadsUp(hero: Card[], board: Card[]) {
  const deck = remainingDeck([...hero, ...board]);
  const need = 5 - board.length;
  const heroBuf = [...hero, ...board, 0, 0];
  const oppBuf = [0, 0, ...board, 0, 0];
  const bl = board.length;
  const tally = new LossTally();
  let win = 0;
  let tie = 0;
  let total = 0;
  const n = deck.length;
  const rest: Card[] = new Array(n);

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      oppBuf[0] = deck[i];
      oppBuf[1] = deck[j];
      const label = handClass(deck[i], deck[j]);
      let m = 0;
      for (let k = 0; k < n; k++) if (k !== i && k !== j) rest[m++] = deck[k];

      const score = () => {
        const h = evaluate(heroBuf, 2 + bl + need);
        const o = evaluate(oppBuf, 2 + bl + need);
        total++;
        if (h > o) win++;
        else if (h === o) tie++;
        else tally.add(o, label, 1);
      };

      if (need === 0) score();
      else if (need === 1) {
        for (let a = 0; a < m; a++) {
          heroBuf[2 + bl] = oppBuf[2 + bl] = rest[a];
          score();
        }
      } else {
        for (let a = 0; a < m; a++) {
          heroBuf[2 + bl] = oppBuf[2 + bl] = rest[a];
          for (let b = a + 1; b < m; b++) {
            heroBuf[3 + bl] = oppBuf[3 + bl] = rest[b];
            score();
          }
        }
      }
    }
  }
  return { win: win / total, tie: tie / total, lose: (total - win - tie) / total, total, tally };
}

/** 몬테카를로: 상대 N명 패와 남은 보드를 무작위로 뽑아 반복 */
function monteCarlo(hero: Card[], board: Card[], opponents: number, iterations: number, rng: () => number) {
  const deck = remainingDeck([...hero, ...board]);
  const need = 5 - board.length;
  const draw = need + opponents * 2;
  const heroBuf = [...hero, ...board, 0, 0, 0, 0, 0].slice(0, 7);
  const oppBuf = new Array<Card>(7);
  const tally = new LossTally();
  let win = 0;
  let tie = 0;
  const bl = board.length;

  for (let it = 0; it < iterations; it++) {
    // 앞쪽 draw 장만 부분 셔플
    for (let i = 0; i < draw; i++) {
      const j = i + Math.floor(rng() * (deck.length - i));
      const t = deck[i];
      deck[i] = deck[j];
      deck[j] = t;
    }
    for (let i = 0; i < need; i++) heroBuf[2 + bl + i] = deck[i];
    const h = evaluate(heroBuf, 7);
    let best = -1;
    let bestIdx = -1;
    for (let o = 0; o < opponents; o++) {
      oppBuf[0] = deck[need + o * 2];
      oppBuf[1] = deck[need + o * 2 + 1];
      for (let i = 0; i < 5; i++) oppBuf[2 + i] = heroBuf[2 + i];
      const s = evaluate(oppBuf, 7);
      if (s > best) {
        best = s;
        bestIdx = o;
      }
    }
    if (h > best) win++;
    else if (h === best) tie++;
    else {
      const a = deck[need + bestIdx * 2];
      const b = deck[need + bestIdx * 2 + 1];
      tally.add(best, handClass(a, b), 1);
    }
  }
  const lose = (iterations - win - tie) / iterations;
  return { win: win / iterations, tie: tie / iterations, lose, total: iterations, tally };
}

export function analyze(input: AnalysisInput): AnalysisResult {
  const { hero, board } = input;
  const opponents = Math.max(1, input.opponents);
  const exact = opponents === 1 && board.length >= 3;
  let rngSeed = input.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rng = () => {
    rngSeed = (rngSeed + 0x6d2b79f5) >>> 0;
    let t = rngSeed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = exact
    ? exactHeadsUp(hero, board)
    : monteCarlo(hero, board, opponents, input.iterations ?? 20000, rng);

  return {
    win: r.win,
    tie: r.tie,
    lose: r.lose,
    exact,
    samples: r.total,
    opponents,
    heroHand: board.length >= 3 ? describeHand(evaluate([...hero, ...board])) : handClass(hero[0], hero[1]),
    beatingNow: beatingNow(hero, board, opponents),
    lossByCategory: r.tally.categories(r.total),
    topThreats: topN(r.tally.byHand, r.total, TOP_THREATS),
    outs: computeOuts(hero, board),
  };
}

/** 봇용 빠른 승률 (무승부는 절반으로) */
export function quickEquity(hero: Card[], board: Card[], opponents: number, iterations = 500): number {
  const r = monteCarlo(hero, board, Math.max(1, opponents), iterations, Math.random);
  return r.win + r.tie / 2;
}
