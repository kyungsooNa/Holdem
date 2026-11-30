import { quickEquity } from './equity';
import { estimateRanges } from './range';
import { Card } from '../engine/cards';
import { evaluate } from '../engine/evaluator';
import type { ActionRecord, HandResult } from '../engine/game';

/** 끝난 핸드 기록 (복기용) */
export interface HandRecord {
  handNumber: number;
  heroSeat: number;
  bigBlind: number;
  button: number;
  board: Card[];
  players: { id: number; name: string; hole: Card[]; inHand: boolean; startStack: number }[];
  history: ActionRecord[];
  result: HandResult;
  /** 모든 플레이어의 카드를 아는지 (로컬 게임). 온라인은 쇼다운 공개 카드만 */
  allCardsKnown?: boolean;
}

export type Verdict = 'good' | 'bad' | 'neutral';

export interface DecisionReview {
  index: number;
  street: ActionRecord['street'];
  action: ActionRecord;
  board: Card[];
  opponents: number;
  toCall: number;
  pot: number;
  /** 콜에 필요한 최소 승률 */
  potOdds: number;
  /** 그 시점 정보(내 패 + 상대 액션)로 추정한 승률 */
  estimated: number;
  /** 상대 실제 패를 알았을 때의 승률 (결과론). 상대 카드를 모르면 null */
  actual: number | null;
  verdict: Verdict;
  note: string;
}

export const boardAtStreet = (board: Card[], street: ActionRecord['street']) =>
  street === 'preflop' ? [] : board.slice(0, street === 'flop' ? 3 : street === 'turn' ? 4 : 5);

/** 상대 패를 모두 알 때의 승률 (무승부 절반). 남은 보드가 2장 이하면 전수, 아니면 샘플링 */
export function equityVsKnown(hero: Card[], opps: Card[][], board: Card[], samples = 4000): number {
  const used = new Set<Card>([...hero, ...board, ...opps.flat()]);
  const rest: Card[] = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) rest.push(c);
  const need = 5 - board.length;
  let score = 0;
  let n = 0;
  const run = (extra: Card[]) => {
    const full = [...board, ...extra];
    const h = evaluate([...hero, ...full]);
    let best = -1;
    for (const o of opps) best = Math.max(best, evaluate([...o, ...full]));
    score += h > best ? 1 : h === best ? 0.5 : 0;
    n++;
  };
  if (need === 0) run([]);
  else if (need === 1) for (const a of rest) run([a]);
  else if (need === 2) for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) run([rest[i], rest[j]]);
  else {
    for (let s = 0; s < samples; s++) {
      const pick: Card[] = [];
      const pool = rest.slice();
      for (let k = 0; k < need; k++) {
        const j = k + Math.floor(Math.random() * (pool.length - k));
        [pool[k], pool[j]] = [pool[j], pool[k]];
        pick.push(pool[k]);
      }
      run(pick);
    }
  }
  return n ? score / n : 0;
}

function judge(a: ActionRecord, eq: number, potOdds: number, opponents: number): { verdict: Verdict; note: string } {
  const fair = 1 / (opponents + 1);
  const facing = a.toCall > 0;
  if (facing) {
    if (a.kind === 'fold') {
      if (eq > potOdds + 0.08) return { verdict: 'bad', note: `승률이 필요 승률(${p(potOdds)})보다 높아서 콜이 유리했습니다` };
      if (eq < potOdds - 0.03) return { verdict: 'good', note: '필요 승률보다 낮아서 다이가 맞습니다' };
      return { verdict: 'neutral', note: '콜과 다이가 비슷한 상황이었습니다' };
    }
    if (a.kind === 'call') {
      if (eq < potOdds - 0.08) return { verdict: 'bad', note: `필요 승률(${p(potOdds)})보다 승률이 낮은 콜이었습니다` };
      if (eq > Math.max(0.6, fair * 1.8)) return { verdict: 'neutral', note: '콜은 이득이지만 레이즈로 더 받아낼 수도 있었습니다' };
      return { verdict: 'good', note: '팟 오즈에 맞는 콜입니다' };
    }
    // raise
    if (eq > Math.max(0.5, fair * 1.4)) return { verdict: 'good', note: '강한 패로 밸류 레이즈' };
    if (eq < potOdds) return { verdict: 'bad', note: '승률이 낮은 상태의 레이즈 (블러프라면 위험 부담 큼)' };
    return { verdict: 'neutral', note: '애매한 레이즈' };
  }
  if (a.kind === 'check') {
    if (eq > Math.max(0.65, fair * 1.8)) return { verdict: 'neutral', note: '강한 패 — 벳해서 팟을 키울 기회였습니다' };
    return { verdict: 'good', note: '무난한 체크' };
  }
  if (a.kind === 'fold') return { verdict: 'bad', note: '체크할 수 있는데 다이했습니다' };
  // bet
  if (eq > Math.max(0.5, fair * 1.4)) return { verdict: 'good', note: '유리한 상황의 밸류 벳' };
  if (eq < fair * 0.7) return { verdict: 'neutral', note: '약한 패의 블러프 벳' };
  return { verdict: 'neutral', note: '중간 강도의 벳' };
}

const p = (x: number) => `${Math.round(x * 100)}%`;

/** 내(hero) 모든 결정에 대한 복기 */
export function reviewHand(rec: HandRecord, samples = 3000): DecisionReview[] {
  const hero = rec.players[rec.heroSeat];
  const out: DecisionReview[] = [];
  const folded = new Set<number>();
  rec.history.forEach((a, index) => {
    if (a.seat === rec.heroSeat) {
      const board = boardAtStreet(rec.board, a.street);
      const opps = rec.players.filter((pl) => pl.inHand && pl.id !== rec.heroSeat && !folded.has(pl.id));
      const ranges = estimateRanges(
        rec.history.slice(0, index),
        board,
        opps.map((o) => o.id),
        rec.bigBlind,
        hero.hole,
      ).map((r) => r.weights);
      const estimated = quickEquity(hero.hole, board, opps.length, samples, ranges);
      const known = opps.every((o) => o.hole.length === 2);
      const actual = known ? equityVsKnown(hero.hole, opps.map((o) => o.hole), board, samples) : null;
      const potOdds = a.toCall > 0 ? a.toCall / (a.potBefore + a.toCall) : 0;
      out.push({
        index,
        street: a.street,
        action: a,
        board,
        opponents: opps.length,
        toCall: a.toCall,
        pot: a.potBefore,
        potOdds,
        estimated,
        actual,
        ...judge(a, estimated, potOdds, opps.length),
      });
    }
    if (a.kind === 'fold') folded.add(a.seat);
  });
  return out;
}
