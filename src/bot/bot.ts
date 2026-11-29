import { quickEquity } from '../analysis/equity';
import { estimateRanges } from '../analysis/range';
import { Action, HoldemGame } from '../engine/game';

/**
 * 간단한 봇: 몬테카를로 승률과 팟 오즈를 비교해 결정.
 * aggression 이 높을수록 레이즈/블러프를 자주 한다.
 */
export interface BotStyle {
  aggression: number; // 0~1
  looseness: number; // 0~1, 높을수록 콜 기준이 낮음
}

export const DEFAULT_STYLE: BotStyle = { aggression: 0.5, looseness: 0.5 };

export function decideBotAction(game: HoldemGame, style: BotStyle = DEFAULT_STYLE, rand = Math.random): Action {
  const seat = game.toAct;
  const me = game.players[seat];
  const legal = game.legalActions(seat);
  const oppSeats = game.live.filter((p) => p.id !== seat).map((p) => p.id);
  const opponents = oppSeats.length;
  // 상대 액션으로 범위를 좁혀서 승률 계산 (봇도 같은 정보만 사용: 자기 카드 + 보드 + 액션 기록)
  const ranges = estimateRanges(game.history, game.board, oppSeats, game.config.bigBlind, me.hole).map((r) => r.weights);
  const equity = quickEquity(me.hole, game.board, opponents, 400, ranges);
  const toCall = legal.callAmount;
  const potAfterCall = game.totalPot + toCall;
  const potOdds = toCall > 0 ? toCall / potAfterCall : 0;
  // 상대가 많을수록 기준 승률이 낮아지므로 "공정 지분" 대비로 평가
  const fair = 1 / (opponents + 1);
  const strength = equity / fair; // 1 = 평균
  const presets = game.koreanPresets(seat);

  const raiseWith = (to: number | null, label: string): Action | null =>
    to !== null && legal.canRaise ? { type: 'raise', to, label } : null;

  // 강한 패: 밸류 레이즈
  if (strength > 1.6 - style.aggression * 0.3 && legal.canRaise && rand() < 0.55 + style.aggression * 0.3) {
    const r = rand();
    const a =
      strength > 2.2 && r < 0.15
        ? raiseWith(presets.allin, '올인')
        : r < 0.5
          ? raiseWith(presets.half, '하프')
          : raiseWith(presets.ddadang ?? presets.quarter, presets.ddadang ? '따당' : '쿼터');
    if (a) return a;
  }

  // 가끔 블러프
  if (toCall === 0 && legal.canRaise && rand() < style.aggression * 0.12) {
    const a = raiseWith(presets.quarter, '쿼터');
    if (a) return a;
  }

  if (toCall === 0) return { type: 'check' };

  const margin = 0.05 - style.looseness * 0.08;
  if (equity > potOdds + margin) return { type: 'call' };
  return { type: 'fold' };
}
