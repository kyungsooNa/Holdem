import type { Card } from './cards';
import type { ActionRecord, HandResult, HoldemGame, LegalActions, Street } from './game';

/**
 * 한 플레이어 시점에서 본 테이블 상태 (직렬화 가능).
 * 로컬 게임과 온라인 게임이 같은 화면 코드를 쓰도록 하는 경계.
 * 다른 사람의 카드는 쇼다운 때만 공개된다.
 */
export interface PlayerView {
  id: number;
  name: string;
  stack: number;
  /** 보이는 카드 (내 카드 또는 쇼다운 공개) */
  hole: Card[];
  /** 들고 있는 카드 수 (뒷면 표시용) */
  holeCount: number;
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  streetBet: number;
  totalBet: number;
  lastAction: string | null;
  /** 빈 자리 (온라인) */
  empty?: boolean;
  isBot?: boolean;
  /** 접속 중인지 (온라인) */
  connected?: boolean;
}

export type Presets = ReturnType<HoldemGame['koreanPresets']>;

export interface TableView {
  viewer: number;
  players: PlayerView[];
  board: Card[];
  street: Street;
  handInProgress: boolean;
  handNumber: number;
  button: number;
  sbSeat: number;
  bbSeat: number;
  toAct: number;
  currentBet: number;
  totalPot: number;
  config: { smallBlind: number; bigBlind: number; ante: number };
  result: HandResult | null;
  history: ActionRecord[];
  startStacks: number[];
  /** viewer 차례일 때만 */
  legal: LegalActions | null;
  presets: Presets | null;
}

export interface ViewOptions {
  /** 모든 카드 공개 (디버그/관전용) */
  revealAll?: boolean;
  /** 빈 자리 판별 */
  isEmpty?: (seat: number) => boolean;
  meta?: (seat: number) => { isBot?: boolean; connected?: boolean };
}

export function toView(game: HoldemGame, viewer: number, opts: ViewOptions = {}): TableView {
  const showdown = !!game.result?.showdown;
  const myTurn = game.handInProgress && game.toAct === viewer;
  return {
    viewer,
    players: game.players.map((p) => {
      const visible = opts.revealAll || p.id === viewer || (showdown && p.inHand && !p.folded);
      return {
        id: p.id,
        name: p.name,
        stack: p.stack,
        hole: visible ? [...p.hole] : [],
        holeCount: p.inHand ? p.hole.length : 0,
        inHand: p.inHand,
        folded: p.folded,
        allIn: p.allIn,
        streetBet: p.streetBet,
        totalBet: p.totalBet,
        lastAction: p.lastAction,
        empty: opts.isEmpty?.(p.id) || undefined,
        ...opts.meta?.(p.id),
      };
    }),
    board: [...game.board],
    street: game.street,
    handInProgress: game.handInProgress,
    handNumber: game.handNumber,
    button: game.button,
    sbSeat: game.sbSeat,
    bbSeat: game.bbSeat,
    toAct: game.toAct,
    currentBet: game.currentBet,
    totalPot: game.totalPot,
    config: { smallBlind: game.config.smallBlind, bigBlind: game.config.bigBlind, ante: game.config.ante },
    result: game.result,
    history: [...game.history],
    startStacks: [...game.startStacks],
    legal: myTurn ? game.legalActions(viewer) : null,
    presets: myTurn ? game.koreanPresets(viewer) : null,
  };
}

export const liveSeats = (v: TableView) => v.players.filter((p) => p.inHand && !p.folded);
