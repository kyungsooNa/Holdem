import { Card, handClass, rankOf, suitOf } from '../engine/cards';
import { evaluate } from '../engine/evaluator';
import type { ActionRecord } from '../engine/game';
import { starsForClass } from '../engine/pocketGrade';

/**
 * 상대 범위(가능한 패) 추정.
 * 각 상대의 1326가지 패 조합마다 가중치(0~1)를 두고, 그 상대가 한 액션마다 가중치를 곱해 좁힌다.
 * 예) 프리플랍 3벳 → 상위 ~9% 핸드는 1, 나머지는 크게 낮춤 (블러프 가능성은 남김)
 */

/** 52×52 대칭 가중치 테이블. weights[a*52+b] */
export type RangeWeights = Float32Array;

export const comboIndex = (a: Card, b: Card) => a * 52 + b;

export function uniformRange(): RangeWeights {
  return new Float32Array(52 * 52).fill(1);
}

// ───────────── 프리플랍 핸드 순위 ─────────────

/** Chen 공식 점수 (스타팅 핸드 강도 근사) */
export function chenScore(cls: string): number {
  const R = '23456789TJQKA';
  const r1 = R.indexOf(cls[0]);
  const r2 = R.indexOf(cls[1]);
  const pts = (r: number) => (r === 12 ? 10 : r === 11 ? 8 : r === 10 ? 7 : r === 9 ? 6 : (r + 2) / 2);
  if (r1 === r2) return Math.max(5, pts(r1) * 2);
  let s = pts(r1);
  if (cls[2] === 's') s += 2;
  const gap = r1 - r2 - 1;
  s -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (gap <= 1 && r1 < 10) s += 1;
  return Math.ceil(s);
}

/** 클래스 → 상위 몇 % (0 = 최강). 포켓 등급(별) 우선, 같은 등급 안에서는 Chen 점수 */
const PREFLOP_PERCENTILE: Map<string, number> = (() => {
  const R = '23456789TJQKA';
  const classes: { cls: string; combos: number; key: number }[] = [];
  for (let i = 12; i >= 0; i--)
    for (let j = i; j >= 0; j--) {
      if (i === j) classes.push({ cls: R[i] + R[j], combos: 6, key: 0 });
      else {
        classes.push({ cls: R[i] + R[j] + 's', combos: 4, key: 0 });
        classes.push({ cls: R[i] + R[j] + 'o', combos: 12, key: 0 });
      }
    }
  for (const c of classes) c.key = starsForClass(c.cls) * 100 + chenScore(c.cls);
  classes.sort((a, b) => b.key - a.key);
  const m = new Map<string, number>();
  let acc = 0;
  for (const c of classes) {
    m.set(c.cls, (acc + c.combos / 2) / 1326);
    acc += c.combos;
  }
  return m;
})();

export const preflopPercentile = (a: Card, b: Card) => PREFLOP_PERCENTILE.get(handClass(a, b))!;

// ───────────── 포스트플랍 강도 ─────────────

/** 플러시 드로우 또는 양방향 스트레이트 드로우 (내 카드가 최소 한 장 관여) */
function hasDraw(a: Card, b: Card, board: Card[]): boolean {
  if (board.length >= 5) return false;
  const suitCount = [0, 0, 0, 0];
  for (const c of board) suitCount[suitOf(c)]++;
  for (const s of [suitOf(a), suitOf(b)]) {
    const n = suitCount[s] + (suitOf(a) === s ? 1 : 0) + (suitOf(b) === s && a !== b ? 1 : 0);
    if (n === 4) return true;
  }
  let mask = 0;
  for (const c of [a, b, ...board]) mask |= 1 << rankOf(c);
  const hole = (1 << rankOf(a)) | (1 << rankOf(b));
  for (let lo = 0; lo <= 9; lo++) {
    const w = 0b1111 << lo;
    if ((mask & w) === w && (hole & w) !== 0 && lo >= 1 && lo <= 8) return true;
  }
  return false;
}

/** 보드 기준 각 조합의 강도 순위 (0 = 최강) */
function postflopPercentiles(board: Card[], dead: Set<Card>): Map<number, number> {
  const items: { idx: number; score: number }[] = [];
  const buf = [0, 0, ...board];
  for (let a = 0; a < 52; a++) {
    if (dead.has(a)) continue;
    for (let b = a + 1; b < 52; b++) {
      if (dead.has(b)) continue;
      buf[0] = a;
      buf[1] = b;
      items.push({ idx: comboIndex(a, b), score: evaluate(buf) });
    }
  }
  items.sort((x, y) => y.score - x.score);
  const out = new Map<number, number>();
  let i = 0;
  while (i < items.length) {
    let j = i;
    while (j < items.length && items[j].score === items[i].score) j++;
    const p = (i + j) / 2 / items.length;
    for (let k = i; k < j; k++) out.set(items[k].idx, p);
    i = j;
  }
  return out;
}

// ───────────── 액션 → 가중치 ─────────────

interface Shape {
  /** 이 순위(상위 %) 안쪽은 가중치 1 */
  top: number;
  /** 바깥쪽 최저 가중치 (블러프/실수 여지) */
  floor: number;
  /** 드로우 패의 최저 가중치 (포스트플랍) */
  draw?: number;
}

const FALLOFF = 0.12;

function weightFor(p: number, shape: Shape, draw: boolean): number {
  let w = p <= shape.top ? 1 : Math.max(shape.floor, 1 - (p - shape.top) / FALLOFF);
  if (draw && shape.draw !== undefined) w = Math.max(w, shape.draw);
  return w;
}

function preflopShape(r: ActionRecord, bigBlind: number): Shape | null {
  if (r.kind === 'fold' || r.kind === 'check') return null;
  if (r.allIn && r.kind !== 'call') return { top: 0.08, floor: 0.08 };
  if (r.kind === 'call') {
    if (r.toCall <= bigBlind) return { top: 0.55, floor: 0.2 }; // 림프
    if (r.raisesBefore >= 2) return { top: 0.07, floor: 0.05 };
    return { top: 0.28, floor: 0.12 };
  }
  // bet / raise
  if (r.raisesBefore === 0) return { top: 0.22, floor: 0.1 }; // 오픈 레이즈
  if (r.raisesBefore === 1) return { top: 0.09, floor: 0.06 }; // 3벳
  return { top: 0.04, floor: 0.04 }; // 4벳 이상
}

function postflopShape(r: ActionRecord): Shape | null {
  if (r.kind === 'fold') return null;
  if (r.kind === 'check') return { top: 0, floor: 0.75 }; // 강한 패는 슬로플레이일 수도
  const potFrac = r.potBefore > 0 ? r.paid / r.potBefore : 1;
  if (r.kind === 'call') return { top: potFrac > 0.8 ? 0.45 : 0.6, floor: 0.25, draw: 1 };
  if (r.allIn) return { top: 0.15, floor: 0.12, draw: 0.5 };
  if (r.kind === 'raise') return { top: 0.2, floor: 0.15, draw: 0.6 };
  return { top: potFrac > 0.8 ? 0.3 : 0.4, floor: 0.2, draw: 0.8 }; // bet
}

/** 스트리트 시점의 보드 */
const boardAt = (board: Card[], street: ActionRecord['street']) =>
  street === 'preflop' ? [] : board.slice(0, street === 'flop' ? 3 : street === 'turn' ? 4 : 5);

export interface RangeSummary {
  seat: number;
  weights: RangeWeights;
  /** 남은 범위 폭 (전체 대비 유효 조합 비율) */
  width: number;
  /** 범위에 반영된 액션 라벨 */
  actions: string[];
}

/**
 * 액션 기록으로 각 상대의 범위를 추정.
 * @param board 지금까지 깔린 보드 (기록된 액션 시점 이후 카드는 사용하지 않음)
 * @param dead  내가 아는 카드 (내 패) — 이 카드가 들어간 조합은 0
 */
export function estimateRanges(
  history: ActionRecord[],
  board: Card[],
  seats: number[],
  bigBlind: number,
  dead: Card[],
): RangeSummary[] {
  const deadSet = new Set([...dead, ...board]);
  const pctCache = new Map<string, Map<number, number>>();
  const drawCache = new Map<string, Map<number, boolean>>();

  return seats.map((seat) => {
    const w = uniformRange();
    const actions: string[] = [];
    for (const r of history) {
      if (r.seat !== seat) continue;
      const b = boardAt(board, r.street);
      const shape = r.street === 'preflop' ? preflopShape(r, bigBlind) : postflopShape(r);
      if (!shape) continue;
      actions.push(`${STREET_KO[r.street]} ${r.label}`);
      const key = b.join(',');
      let pct = pctCache.get(key);
      if (r.street !== 'preflop' && !pct) {
        pct = postflopPercentiles(b, new Set([...dead, ...b]));
        pctCache.set(key, pct);
      }
      let draws = drawCache.get(key);
      if (!draws) drawCache.set(key, (draws = new Map()));
      for (let a = 0; a < 52; a++) {
        for (let c = a + 1; c < 52; c++) {
          const idx = comboIndex(a, c);
          const p = r.street === 'preflop' ? preflopPercentile(a, c) : pct!.get(idx);
          if (p === undefined) continue;
          let d = false;
          if (shape.draw !== undefined) {
            d = draws.get(idx) ?? hasDraw(a, c, b);
            draws.set(idx, d);
          }
          w[idx] *= weightFor(p, shape, d);
        }
      }
    }
    // 대칭 채우기 + 죽은 카드 제거
    let sum = 0;
    let n = 0;
    for (let a = 0; a < 52; a++)
      for (let c = a + 1; c < 52; c++) {
        let v = w[comboIndex(a, c)];
        if (deadSet.has(a) || deadSet.has(c)) v = 0;
        else {
          sum += v;
          n++;
        }
        w[comboIndex(a, c)] = v;
        w[comboIndex(c, a)] = v;
      }
    return { seat, weights: w, width: n ? sum / n : 0, actions };
  });
}

const STREET_KO: Record<ActionRecord['street'], string> = { preflop: '프리플랍', flop: '플랍', turn: '턴', river: '리버' };
