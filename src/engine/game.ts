import { Card, createRng, fullDeck, shuffle } from './cards';
import { describeHand, evaluate } from './evaluator';

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';

export interface PlayerState {
  id: number;
  name: string;
  isHuman: boolean;
  stack: number;
  hole: Card[];
  /** 이번 핸드에 카드를 받았는지 */
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  /** 이번 스트리트에 낸 금액 */
  streetBet: number;
  /** 이번 핸드 전체에 낸 금액 (앤티 포함) */
  totalBet: number;
  /** 마지막 액션 표시 (UI 용) */
  lastAction: string | null;
}

export type Action =
  | { type: 'fold' }
  | { type: 'check' }
  | { type: 'call' }
  /** 베팅/레이즈: 이번 스트리트 총 베팅액을 `to` 로 만든다. 스택보다 크면 올인으로 처리 */
  | { type: 'raise'; to: number; label?: string };

export type ActionKind = 'fold' | 'check' | 'call' | 'bet' | 'raise';

/** 핸드 중 한 번의 액션 기록 (범위 추정, 복기에 사용) */
export interface ActionRecord {
  seat: number;
  street: Exclude<Street, 'showdown'>;
  kind: ActionKind;
  /** 화면 표시용 라벨 (따당, 하프, 올인 ...) */
  label: string;
  /** 액션 직전 콜해야 했던 금액 */
  toCall: number;
  /** 액션 직전 테이블 총액 */
  potBefore: number;
  /** 이번 액션으로 낸 금액 */
  paid: number;
  /** 액션 후 이번 스트리트 총 베팅액 */
  streetBetAfter: number;
  /** 이번 스트리트에서 이 액션 전에 나온 벳/레이즈 횟수 */
  raisesBefore: number;
  allIn: boolean;
}

export interface LegalActions {
  canCheck: boolean;
  canCall: boolean;
  /** 콜에 필요한 금액 (스택보다 크면 스택 = 올인 콜) */
  callAmount: number;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
}

export interface Pot {
  amount: number;
  eligible: number[];
}

export interface PotResult {
  amount: number;
  winners: number[];
  /** 승자 id → 받은 금액 */
  shares: Record<number, number>;
}

export interface HandResult {
  showdown: boolean;
  pots: PotResult[];
  /** 플레이어 id → 순이익(받은 금액 - 낸 금액) */
  net: Record<number, number>;
  /** 쇼다운 시 플레이어 id → 족보 설명 */
  handDesc: Record<number, string>;
}

export interface GameConfig {
  smallBlind: number;
  bigBlind: number;
  ante?: number;
  seed?: number;
}

export interface SeatInit {
  name: string;
  stack: number;
  isHuman?: boolean;
}

export class HoldemGame {
  readonly players: PlayerState[];
  readonly config: Required<GameConfig>;
  board: Card[] = [];
  street: Street = 'showdown';
  button = -1;
  sbSeat = -1;
  bbSeat = -1;
  /** 현재 액션할 좌석. 핸드 진행 중이 아니면 -1 */
  toAct = -1;
  currentBet = 0;
  lastRaiseSize = 0;
  handNumber = 0;
  result: HandResult | null = null;
  log: string[] = [];
  history: ActionRecord[] = [];
  /** 핸드 시작 시점의 스택 (블라인드 전) */
  startStacks: number[] = [];
  private raisesThisStreet = 0;

  private deck: Card[] = [];
  private rng: () => number;
  /** 마지막 베팅 변경 이후 액션한 좌석 */
  private acted = new Set<number>();
  /** 마지막 "완전한" 레이즈 이후 액션한 좌석 (이들은 짧은 올인에 다시 레이즈할 수 없음) */
  private actedSinceFullRaise = new Set<number>();

  constructor(seats: SeatInit[], config: GameConfig) {
    if (seats.length < 2 || seats.length > 10) throw new Error('좌석은 2~10명');
    this.config = { ante: 0, seed: Math.floor(Math.random() * 2 ** 31), ...config };
    this.rng = createRng(this.config.seed);
    this.players = seats.map((s, id) => ({
      id,
      name: s.name,
      isHuman: !!s.isHuman,
      stack: s.stack,
      hole: [],
      inHand: false,
      folded: false,
      allIn: false,
      streetBet: 0,
      totalBet: 0,
      lastAction: null,
    }));
  }

  // ───────────────────────── 조회 ─────────────────────────

  get handInProgress(): boolean {
    return this.street !== 'showdown';
  }

  /** 테이블에 걸린 총액 (현재 스트리트 베팅 포함) */
  get totalPot(): number {
    return this.players.reduce((s, p) => s + p.totalBet, 0);
  }

  /** 이전 스트리트까지 모인 팟 (테이블 중앙 표시용) */
  get collectedPot(): number {
    return this.players.reduce((s, p) => s + p.totalBet - p.streetBet, 0);
  }

  /** 아직 핸드에 남아 있는 (폴드하지 않은) 플레이어 */
  get live(): PlayerState[] {
    return this.players.filter((p) => p.inHand && !p.folded);
  }

  private nextSeat(from: number, pred: (p: PlayerState) => boolean): number {
    const n = this.players.length;
    for (let i = 1; i <= n; i++) {
      const s = (from + i) % n;
      if (pred(this.players[s])) return s;
    }
    return -1;
  }

  private canActPlayer = (p: PlayerState) => p.inHand && !p.folded && !p.allIn;

  legalActions(seat = this.toAct): LegalActions {
    const p = this.players[seat];
    const toCall = Math.max(0, this.currentBet - p.streetBet);
    const maxRaiseTo = p.streetBet + p.stack;
    const othersCanAct = this.players.some((o) => o.id !== seat && this.canActPlayer(o));
    const minRaiseTo = Math.min(this.currentBet + this.lastRaiseSize, maxRaiseTo);
    const canRaise = maxRaiseTo > this.currentBet && !this.actedSinceFullRaise.has(seat) && othersCanAct;
    return {
      canCheck: toCall === 0,
      canCall: toCall > 0,
      callAmount: Math.min(toCall, p.stack),
      canRaise,
      minRaiseTo,
      maxRaiseTo,
    };
  }

  /** 블라인드/앤티 변경 (다음 핸드부터 적용). 토너먼트 레벨업에 사용 */
  setBlinds(smallBlind: number, bigBlind: number, ante = 0) {
    if (this.handInProgress) throw new Error('핸드 진행 중에는 블라인드를 바꿀 수 없음');
    this.config.smallBlind = smallBlind;
    this.config.bigBlind = bigBlind;
    this.config.ante = ante;
  }

  // ───────────────────────── 핸드 시작 ─────────────────────────

  /** 칩이 있는 플레이어가 2명 이상이면 새 핸드를 시작하고 true */
  startHand(): boolean {
    const funded = this.players.filter((p) => p.stack > 0);
    if (funded.length < 2) return false;

    this.handNumber++;
    this.result = null;
    this.board = [];
    this.log = [];
    this.history = [];
    this.raisesThisStreet = 0;
    this.startStacks = this.players.map((p) => p.stack);
    for (const p of this.players) {
      p.hole = [];
      p.inHand = p.stack > 0;
      p.folded = false;
      p.allIn = false;
      p.streetBet = 0;
      p.totalBet = 0;
      p.lastAction = null;
    }

    const inHand = (p: PlayerState) => p.inHand;
    this.button = this.nextSeat(this.button < 0 ? -1 : this.button, inHand);
    const headsUp = funded.length === 2;
    this.sbSeat = headsUp ? this.button : this.nextSeat(this.button, inHand);
    this.bbSeat = this.nextSeat(this.sbSeat, inHand);

    this.deck = shuffle(fullDeck(), this.rng);
    // 버튼 왼쪽부터 한 장씩 두 바퀴
    for (let round = 0; round < 2; round++) {
      let s = this.sbSeat;
      for (let k = 0; k < funded.length; k++) {
        this.players[s].hole.push(this.deck.pop()!);
        s = this.nextSeat(s, inHand);
      }
    }

    const { ante, smallBlind, bigBlind } = this.config;
    if (ante > 0) {
      for (const p of this.players) if (p.inHand) this.commit(p, Math.min(ante, p.stack), false);
    }
    this.street = 'preflop';
    this.commit(this.players[this.sbSeat], Math.min(smallBlind, this.players[this.sbSeat].stack), true);
    this.players[this.sbSeat].lastAction = 'SB';
    this.commit(this.players[this.bbSeat], Math.min(bigBlind, this.players[this.bbSeat].stack), true);
    this.players[this.bbSeat].lastAction = 'BB';
    this.currentBet = bigBlind;
    this.lastRaiseSize = bigBlind;
    this.acted.clear();
    this.actedSinceFullRaise.clear();
    this.log.push(`#${this.handNumber} 핸드 시작`);

    this.afterAction(this.bbSeat);
    return true;
  }

  /** 칩을 팟에 넣는다. streetPart=false 이면 앤티 (스트리트 베팅에 포함 안 됨) */
  private commit(p: PlayerState, amount: number, streetPart: boolean) {
    const a = Math.min(amount, p.stack);
    p.stack -= a;
    p.totalBet += a;
    if (streetPart) p.streetBet += a;
    if (p.stack === 0) p.allIn = true;
  }

  // ───────────────────────── 액션 ─────────────────────────

  act(action: Action): void {
    if (!this.handInProgress || this.toAct < 0) throw new Error('지금은 액션할 수 없음');
    const seat = this.toAct;
    const p = this.players[seat];
    const legal = this.legalActions(seat);
    const before = { toCall: Math.max(0, this.currentBet - p.streetBet), pot: this.totalPot, stack: p.stack };
    let kind: ActionKind = action.type === 'raise' ? (this.currentBet === 0 ? 'bet' : 'raise') : action.type;

    switch (action.type) {
      case 'fold':
        p.folded = true;
        p.lastAction = '다이';
        break;
      case 'check':
        if (!legal.canCheck) throw new Error('체크 불가');
        p.lastAction = '체크';
        break;
      case 'call': {
        if (!legal.canCall) throw new Error('콜할 금액 없음');
        this.commit(p, legal.callAmount, true);
        p.lastAction = p.allIn ? '올인' : '콜';
        break;
      }
      case 'raise': {
        if (!legal.canRaise) throw new Error('레이즈 불가');
        const to = Math.max(legal.minRaiseTo, Math.min(action.to, legal.maxRaiseTo));
        const raiseBy = to - this.currentBet;
        this.commit(p, to - p.streetBet, true);
        if (raiseBy >= this.lastRaiseSize) {
          // 완전한 레이즈: 모두에게 레이즈 권한이 다시 열림
          this.lastRaiseSize = raiseBy;
          this.actedSinceFullRaise.clear();
        }
        this.currentBet = to;
        this.acted.clear();
        p.lastAction = p.allIn ? '올인' : action.label ?? (raiseBy === to ? '벳' : '레이즈');
        break;
      }
    }
    this.history.push({
      seat,
      street: this.street as ActionRecord['street'],
      kind,
      label: p.lastAction ?? '',
      toCall: before.toCall,
      potBefore: before.pot,
      paid: before.stack - p.stack,
      streetBetAfter: p.streetBet,
      raisesBefore: this.raisesThisStreet,
      allIn: p.allIn,
    });
    if (kind === 'bet' || kind === 'raise') this.raisesThisStreet++;
    this.acted.add(seat);
    this.actedSinceFullRaise.add(seat);
    this.log.push(`${p.name}: ${p.lastAction}${p.lastAction === '다이' || p.lastAction === '체크' ? '' : ` (${p.streetBet})`}`);
    this.afterAction(seat);
  }

  private needsToAct(p: PlayerState): boolean {
    return this.canActPlayer(p) && (!this.acted.has(p.id) || p.streetBet < this.currentBet);
  }

  /** fromSeat 다음 좌석부터 액션할 사람을 찾고, 없으면 다음 스트리트로 */
  private afterAction(fromSeat: number) {
    // 한 명만 남으면 즉시 종료
    if (this.live.length === 1) {
      this.finish(false);
      return;
    }
    const next = this.nextSeat(fromSeat, (p) => this.needsToAct(p));
    if (next >= 0) {
      this.toAct = next;
      return;
    }
    this.advanceStreet();
  }

  private advanceStreet() {
    for (const p of this.players) p.streetBet = 0;
    this.currentBet = 0;
    this.raisesThisStreet = 0;
    this.lastRaiseSize = this.config.bigBlind;
    this.acted.clear();
    this.actedSinceFullRaise.clear();

    const canAct = this.players.filter(this.canActPlayer).length;
    const dealNext = () => {
      this.deck.pop(); // 번 카드
      if (this.street === 'preflop') {
        this.board.push(this.deck.pop()!, this.deck.pop()!, this.deck.pop()!);
        this.street = 'flop';
      } else if (this.street === 'flop') {
        this.board.push(this.deck.pop()!);
        this.street = 'turn';
      } else if (this.street === 'turn') {
        this.board.push(this.deck.pop()!);
        this.street = 'river';
      } else {
        return false;
      }
      return true;
    };

    if (this.street === 'river') {
      this.finish(true);
      return;
    }
    if (canAct <= 1) {
      // 더 이상 베팅이 없으므로 리버까지 깔고 쇼다운
      while (dealNext());
      this.finish(true);
      return;
    }
    dealNext();
    for (const p of this.players) if (p.inHand && !p.folded && !p.allIn) p.lastAction = null;
    this.toAct = this.nextSeat(this.button, this.canActPlayer);
  }

  // ───────────────────────── 정산 ─────────────────────────

  /** 각 플레이어의 기여액으로 메인팟/사이드팟 계산 */
  static buildPots(players: PlayerState[]): Pot[] {
    const contenders = players.filter((p) => p.inHand && !p.folded);
    const levels = [...new Set(contenders.map((p) => p.totalBet))].sort((a, b) => a - b);
    const pots: Pot[] = [];
    let prev = 0;
    for (const level of levels) {
      let amount = 0;
      for (const p of players) amount += Math.min(p.totalBet, level) - Math.min(p.totalBet, prev);
      const eligible = contenders.filter((p) => p.totalBet >= level).map((p) => p.id);
      if (amount > 0) pots.push({ amount, eligible });
      prev = level;
    }
    // 폴드한 사람이 최고 레벨보다 더 낸 금액은 마지막 팟에 합산
    const extra = players.reduce((s, p) => s + Math.max(0, p.totalBet - prev), 0);
    if (extra > 0 && pots.length > 0) pots[pots.length - 1].amount += extra;
    return pots;
  }

  private finish(showdown: boolean) {
    const pots = HoldemGame.buildPots(this.players);
    const scores = new Map<number, number>();
    const handDesc: Record<number, string> = {};
    if (showdown) {
      for (const p of this.live) {
        const sc = evaluate([...p.hole, ...this.board]);
        scores.set(p.id, sc);
        handDesc[p.id] = describeHand(sc);
      }
    }
    const won: Record<number, number> = {};
    const potResults: PotResult[] = [];
    for (const pot of pots) {
      let winners: number[];
      if (pot.eligible.length === 1 || !showdown) {
        winners = showdown ? pot.eligible : [this.live[0].id];
      } else {
        const best = Math.max(...pot.eligible.map((id) => scores.get(id)!));
        winners = pot.eligible.filter((id) => scores.get(id) === best);
      }
      // 나머지 칩은 버튼 왼쪽에서 가까운 승자부터
      winners.sort((a, b) => this.distFromButton(a) - this.distFromButton(b));
      const share = Math.floor(pot.amount / winners.length);
      let rem = pot.amount - share * winners.length;
      const shares: Record<number, number> = {};
      for (const id of winners) {
        const amt = share + (rem > 0 ? 1 : 0);
        if (rem > 0) rem--;
        shares[id] = amt;
        won[id] = (won[id] ?? 0) + amt;
        this.players[id].stack += amt;
      }
      potResults.push({ amount: pot.amount, winners, shares });
    }
    const net: Record<number, number> = {};
    for (const p of this.players) if (p.inHand) net[p.id] = (won[p.id] ?? 0) - p.totalBet;

    this.result = { showdown, pots: potResults, net, handDesc };
    this.street = 'showdown';
    this.toAct = -1;
    for (const [id, amt] of Object.entries(won)) {
      const p = this.players[Number(id)];
      this.log.push(`${p.name} 승리 +${amt}${handDesc[p.id] ? ` (${handDesc[p.id]})` : ''}`);
    }
  }

  private distFromButton(seat: number): number {
    const n = this.players.length;
    return (seat - this.button - 1 + n) % n;
  }

  // ───────────────────────── 한국식 베팅 버튼 ─────────────────────────

  /**
   * 한국식 베팅 프리셋. 각 값은 raise `to` 금액, 사용할 수 없으면 null.
   *  - 삥: 최소 베팅/레이즈
   *  - 따당: 앞 사람 베팅의 2배
   *  - 쿼터/하프/풀: 콜한 뒤의 팟 기준 1/4, 1/2, 1배 만큼 레이즈
   */
  koreanPresets(seat = this.toAct): Record<'bbing' | 'ddadang' | 'quarter' | 'half' | 'full' | 'allin', number | null> {
    const legal = this.legalActions(seat);
    const none = { bbing: null, ddadang: null, quarter: null, half: null, full: null, allin: null };
    if (!legal.canRaise) return none;
    const p = this.players[seat];
    const toCall = this.currentBet - p.streetBet;
    const potAfterCall = this.totalPot + toCall;
    const fit = (to: number) => Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, Math.round(to)));
    return {
      bbing: legal.minRaiseTo,
      ddadang: this.currentBet > 0 ? fit(this.currentBet * 2) : null,
      quarter: fit(this.currentBet + potAfterCall / 4),
      half: fit(this.currentBet + potAfterCall / 2),
      full: fit(this.currentBet + potAfterCall),
      allin: legal.maxRaiseTo,
    };
  }
}
