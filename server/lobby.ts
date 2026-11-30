import { randomBytes } from 'node:crypto';
import { BOTS } from '../src/bot/names';
import { decideBotAction } from '../src/bot/bot';
import { Action, HoldemGame } from '../src/engine/game';
import { toView } from '../src/engine/view';
import {
  ChatLine,
  ClientMsg,
  DEFAULT_SETTINGS,
  MAX_NAME,
  ROOM_CODE_CHARS,
  RoomInfo,
  RoomSettings,
  ServerMsg,
} from '../src/net/protocol';

/** 접속 하나 (WebSocket 등). 테스트에서는 가짜 객체를 넣는다 */
export interface Conn {
  send(msg: ServerMsg): void;
  room?: Room;
  seat?: number;
}

export interface LobbyOptions {
  botDelayMs?: number;
  nextHandDelayMs?: number;
  /** 연결이 끊긴 사람의 차례를 자동 처리하기까지 (ms) */
  disconnectGraceMs?: number;
  /** 사람이 모두 나간 방을 지우기까지 (ms) */
  emptyRoomTtlMs?: number;
}

interface Seat {
  kind: 'empty' | 'human' | 'bot';
  name: string;
  token: string | null;
  conn: Conn | null;
  botIndex: number;
  /** 핸드가 끝나면 자리를 비움 */
  leaving: boolean;
}

const emptySeat = (): Seat => ({ kind: 'empty', name: '', token: null, conn: null, botIndex: -1, leaving: false });

const cleanName = (s: unknown) =>
  String(s ?? '')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .slice(0, MAX_NAME);

function clampSettings(s: Partial<RoomSettings> = {}): RoomSettings {
  const num = (v: unknown, d: number, lo: number, hi: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
  };
  const bb = num(s.bigBlind, DEFAULT_SETTINGS.bigBlind, 2, 1e13);
  return {
    bigBlind: bb,
    smallBlind: num(s.smallBlind, Math.floor(bb / 2), 1, bb),
    startStack: num(s.startStack, DEFAULT_SETTINGS.startStack, bb * 10, 1e15),
    maxSeats: num(s.maxSeats, DEFAULT_SETTINGS.maxSeats, 2, 7),
    analysis: s.analysis === undefined ? DEFAULT_SETTINGS.analysis : !!s.analysis,
    turnSeconds: num(s.turnSeconds, DEFAULT_SETTINGS.turnSeconds, 5, 120),
  };
}

export class Room {
  readonly game: HoldemGame;
  readonly seats: Seat[];
  hostSeat = 0;
  started = false;
  turnDeadline: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chatSeq = 0;
  lastActive = Date.now();

  constructor(
    readonly code: string,
    readonly settings: RoomSettings,
    private readonly opts: Required<LobbyOptions>,
  ) {
    this.seats = Array.from({ length: settings.maxSeats }, emptySeat);
    this.game = new HoldemGame(
      this.seats.map(() => ({ name: '', stack: 0 })),
      { smallBlind: settings.smallBlind, bigBlind: settings.bigBlind },
    );
  }

  get humans() {
    return this.seats.filter((s) => s.kind === 'human');
  }

  info(): RoomInfo {
    return {
      code: this.code,
      hostSeat: this.hostSeat,
      settings: this.settings,
      started: this.started,
      turnDeadline: this.turnDeadline,
      seats: this.seats.map((s, seat) => ({
        seat,
        name: s.name,
        kind: s.kind,
        connected: s.kind === 'bot' || (s.kind === 'human' && !!s.conn),
      })),
    };
  }

  broadcast() {
    const room = this.info();
    this.seats.forEach((s, seat) => {
      if (s.kind !== 'human' || !s.conn) return;
      const view = toView(this.game, seat, {
        isEmpty: (i) => this.seats[i].kind === 'empty',
        meta: (i) => ({
          isBot: this.seats[i].kind === 'bot' || undefined,
          connected: this.seats[i].kind === 'human' ? !!this.seats[i].conn : undefined,
        }),
      });
      s.conn.send({ t: 'state', room, view });
    });
  }

  private sendChat(line: ChatLine) {
    for (const s of this.humans) s.conn?.send({ t: 'chat', line });
  }

  /** 새 사람 또는 재접속. 성공 시 좌석 번호 */
  join(conn: Conn, name: string, token?: string): { seat: number; token: string } | string {
    if (token) {
      const seat = this.seats.findIndex((s) => s.kind === 'human' && s.token === token);
      if (seat >= 0) {
        const s = this.seats[seat];
        if (s.conn && s.conn !== conn) s.conn.send({ t: 'left' });
        s.conn = conn;
        s.leaving = false;
        return { seat, token };
      }
    }
    const seat = this.seats.findIndex((s) => s.kind === 'empty');
    if (seat < 0) return '방이 가득 찼습니다';
    const t = randomBytes(12).toString('hex');
    this.seats[seat] = { kind: 'human', name: name || `플레이어${seat + 1}`, token: t, conn, botIndex: -1, leaving: false };
    const p = this.game.players[seat];
    p.name = this.seats[seat].name;
    p.stack = this.settings.startStack;
    if (this.humans.length === 1) this.hostSeat = seat;
    return { seat, token: t };
  }

  addBot(): string | null {
    const seat = this.seats.findIndex((s) => s.kind === 'empty');
    if (seat < 0) return '빈 자리가 없습니다';
    const used = new Set(this.seats.filter((s) => s.kind === 'bot').map((s) => s.botIndex));
    const botIndex = BOTS.findIndex((_, i) => !used.has(i));
    const b = BOTS[botIndex >= 0 ? botIndex : 0];
    this.seats[seat] = { kind: 'bot', name: b.name, token: null, conn: null, botIndex: Math.max(0, botIndex), leaving: false };
    this.game.players[seat].name = b.name;
    this.game.players[seat].stack = this.settings.startStack;
    return null;
  }

  /** 자리 비우기: 핸드 중이고 카드를 들고 있으면 핸드 끝날 때 비움 */
  vacate(seat: number) {
    const s = this.seats[seat];
    const p = this.game.players[seat];
    if (this.game.handInProgress && p.inHand && !p.folded) {
      s.leaving = true;
      s.conn = null;
      this.schedule();
      return;
    }
    this.clearSeat(seat);
  }

  private clearSeat(seat: number) {
    this.seats[seat] = emptySeat();
    const p = this.game.players[seat];
    p.name = '';
    p.stack = 0;
    if (seat === this.hostSeat) {
      const next = this.seats.findIndex((s) => s.kind === 'human');
      if (next >= 0) this.hostSeat = next;
    }
  }

  handle(conn: Conn, msg: ClientMsg): string | null {
    const seat = conn.seat!;
    this.lastActive = Date.now();
    switch (msg.t) {
      case 'start':
        if (seat !== this.hostSeat) return '방장만 시작할 수 있습니다';
        if (this.funded().length < 2) return '2명 이상 필요합니다 (봇 추가 가능)';
        this.started = true;
        this.nextHand();
        return null;
      case 'addBot':
        if (seat !== this.hostSeat) return '방장만 봇을 추가할 수 있습니다';
        return this.addBot() ?? (this.afterChange(), null);
      case 'removeBot': {
        if (seat !== this.hostSeat) return '방장만 봇을 뺄 수 있습니다';
        const s = this.seats[msg.seat];
        if (!s || s.kind !== 'bot') return '봇 자리가 아닙니다';
        this.vacate(msg.seat);
        this.afterChange();
        return null;
      }
      case 'act': {
        if (!this.game.handInProgress || this.game.toAct !== seat) return '지금은 내 차례가 아닙니다';
        try {
          this.game.act(sanitizeAction(msg.action));
        } catch (e) {
          return (e as Error).message;
        }
        this.afterChange();
        return null;
      }
      case 'rebuy': {
        const p = this.game.players[seat];
        if (p.stack > 0) return '칩이 남아 있으면 리바이할 수 없습니다';
        if (this.game.handInProgress && p.inHand) return '핸드가 끝난 뒤에 리바이하세요';
        p.stack = this.settings.startStack;
        this.afterChange();
        return null;
      }
      case 'chat': {
        const text = String(msg.text ?? '').trim().slice(0, 120);
        if (!text) return null;
        this.sendChat({ id: ++this.chatSeq, seat, name: this.seats[seat].name, text });
        return null;
      }
      default:
        return '알 수 없는 요청';
    }
  }

  funded() {
    return this.game.players.filter((p, i) => this.seats[i].kind !== 'empty' && p.stack > 0);
  }

  /** 상태가 바뀐 뒤: 방송하고 다음 타이머 예약 */
  afterChange() {
    this.schedule();
    this.broadcast();
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.turnDeadline = null;
  }

  private schedule() {
    this.clearTimer();
    const g = this.game;
    if (!this.started) return;
    if (!g.handInProgress) {
      this.timer = setTimeout(() => this.nextHand(), g.handNumber === 0 ? 0 : this.opts.nextHandDelayMs);
      return;
    }
    const seat = g.toAct;
    const s = this.seats[seat];
    if (s.kind === 'bot') {
      this.timer = setTimeout(() => {
        this.autoAct(seat, decideBotAction(g, BOTS[s.botIndex]?.style));
      }, this.opts.botDelayMs);
      return;
    }
    const away = s.kind !== 'human' || !s.conn || s.leaving;
    const ms = away ? this.opts.disconnectGraceMs : this.settings.turnSeconds * 1000;
    this.turnDeadline = Date.now() + ms;
    this.timer = setTimeout(() => {
      // 시간 초과: 체크할 수 있으면 체크, 아니면 다이
      const legal = g.legalActions(seat);
      this.autoAct(seat, legal.canCheck ? { type: 'check' } : { type: 'fold' });
    }, ms);
  }

  private autoAct(seat: number, a: Action) {
    const g = this.game;
    if (!g.handInProgress || g.toAct !== seat) return;
    try {
      g.act(a);
    } catch {
      g.act(g.legalActions(seat).canCheck ? { type: 'check' } : { type: 'fold' });
    }
    this.afterChange();
  }

  nextHand() {
    this.clearTimer();
    const g = this.game;
    if (g.handInProgress) return;
    // 떠난 사람 정리, 봇 자동 리바이
    this.seats.forEach((s, i) => {
      if (s.leaving || (s.kind === 'human' && !s.conn && g.players[i].stack === 0)) this.clearSeat(i);
      else if (s.kind === 'bot' && g.players[i].stack === 0) g.players[i].stack = this.settings.startStack;
    });
    if (this.funded().length >= 2) g.startHand();
    this.afterChange();
  }

  dispose() {
    this.clearTimer();
  }
}

function sanitizeAction(a: Action): Action {
  switch (a?.type) {
    case 'fold':
    case 'check':
    case 'call':
      return { type: a.type };
    case 'raise': {
      const to = Number(a.to);
      if (!Number.isFinite(to)) throw new Error('잘못된 금액');
      const label = typeof a.label === 'string' ? a.label.slice(0, 6) : undefined;
      return { type: 'raise', to: Math.round(to), label };
    }
    default:
      throw new Error('잘못된 액션');
  }
}

export class Lobby {
  readonly rooms = new Map<string, Room>();
  private readonly opts: Required<LobbyOptions>;
  private sweeper: ReturnType<typeof setInterval> | null = null;

  constructor(opts: LobbyOptions = {}) {
    this.opts = {
      botDelayMs: 900,
      nextHandDelayMs: 4000,
      disconnectGraceMs: 5000,
      emptyRoomTtlMs: 10 * 60 * 1000,
      ...opts,
    };
  }

  /** 오래 빈 방 정리 (서버에서만 켬) */
  startSweeper(everyMs = 60_000) {
    this.sweeper = setInterval(() => {
      const now = Date.now();
      for (const [code, room] of this.rooms) {
        const anyone = room.humans.some((s) => s.conn);
        if (!anyone && now - room.lastActive > this.opts.emptyRoomTtlMs) {
          room.dispose();
          this.rooms.delete(code);
        }
      }
    }, everyMs);
  }

  private newCode(): string {
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
      if (!this.rooms.has(c)) return c;
    }
  }

  handle(conn: Conn, raw: unknown) {
    const msg = raw as ClientMsg;
    const fail = (message: string) => conn.send({ t: 'error', message });
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return fail('잘못된 메시지');

    if (msg.t === 'create' || msg.t === 'join') {
      if (conn.room) this.leave(conn);
      const name = cleanName(msg.name);
      if (!name) return fail('이름을 입력하세요');
      let room: Room | undefined;
      if (msg.t === 'create') {
        room = new Room(this.newCode(), clampSettings(msg.settings), this.opts);
        this.rooms.set(room.code, room);
      } else {
        room = this.rooms.get(String(msg.code ?? '').toUpperCase().trim());
        if (!room) return fail('방을 찾을 수 없습니다');
      }
      const r = room.join(conn, name, msg.t === 'join' ? msg.token : undefined);
      if (typeof r === 'string') return fail(r);
      conn.room = room;
      conn.seat = r.seat;
      conn.send({ t: 'welcome', code: room.code, seat: r.seat, token: r.token });
      room.afterChange();
      return;
    }

    if (!conn.room || conn.seat === undefined) return fail('먼저 방에 들어가세요');
    if (msg.t === 'leave') {
      this.leave(conn);
      conn.send({ t: 'left' });
      return;
    }
    const err = conn.room.handle(conn, msg);
    if (err) fail(err);
  }

  /** 명시적으로 나가기 */
  leave(conn: Conn) {
    const room = conn.room;
    if (!room || conn.seat === undefined) return;
    room.vacate(conn.seat);
    conn.room = undefined;
    conn.seat = undefined;
    this.cleanup(room);
  }

  /** 연결 끊김: 자리는 유지 (재접속 가능) */
  disconnect(conn: Conn) {
    const room = conn.room;
    if (!room || conn.seat === undefined) return;
    const s = room.seats[conn.seat];
    if (s.conn === conn) s.conn = null;
    room.lastActive = Date.now();
    room.afterChange();
  }

  private cleanup(room: Room) {
    if (room.humans.length === 0) {
      room.dispose();
      this.rooms.delete(room.code);
    } else room.afterChange();
  }

  dispose() {
    if (this.sweeper) clearInterval(this.sweeper);
    for (const r of this.rooms.values()) r.dispose();
  }
}
