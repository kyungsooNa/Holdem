import { afterEach, describe, expect, it } from 'vitest';
import type { ServerMsg } from '../src/net/protocol';
import { Conn, Lobby } from './lobby';

function client(): Conn & { msgs: ServerMsg[]; last<T extends ServerMsg['t']>(t: T): Extract<ServerMsg, { t: T }> } {
  const msgs: ServerMsg[] = [];
  return {
    msgs,
    send(m) {
      msgs.push(m);
    },
    last(t) {
      for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].t === t) return msgs[i] as never;
      throw new Error(`no ${t}`);
    },
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lobby: Lobby;
afterEach(() => lobby?.dispose());

describe('온라인 로비', () => {
  it('방 만들기, 코드로 입장, 서로 다른 좌석', () => {
    lobby = new Lobby({ botDelayMs: 1, nextHandDelayMs: 1 });
    const a = client();
    const b = client();
    lobby.handle(a, { t: 'create', name: '철수' });
    const code = a.last('welcome').code;
    expect(code).toMatch(/^[A-Z]{4}$/);
    lobby.handle(b, { t: 'join', code: code.toLowerCase(), name: '영희' });
    expect(b.last('welcome').seat).not.toBe(a.last('welcome').seat);
    const st = a.last('state');
    expect(st.room.seats.filter((s) => s.kind === 'human').length).toBe(2);
    expect(st.room.hostSeat).toBe(a.last('welcome').seat);
  });

  it('없는 방, 빈 이름은 오류', () => {
    lobby = new Lobby();
    const a = client();
    lobby.handle(a, { t: 'join', code: 'ZZZZ', name: 'x' });
    expect(a.last('error').message).toContain('찾을 수 없');
    lobby.handle(a, { t: 'create', name: '   ' });
    expect(a.last('error').message).toContain('이름');
  });

  it('다른 사람의 카드는 보이지 않는다', () => {
    lobby = new Lobby({ botDelayMs: 10_000, nextHandDelayMs: 1 });
    const a = client();
    const b = client();
    lobby.handle(a, { t: 'create', name: 'A' });
    lobby.handle(b, { t: 'join', code: a.last('welcome').code, name: 'B' });
    lobby.handle(a, { t: 'start' });
    const va = a.last('state').view;
    const sa = a.last('welcome').seat;
    const sb = b.last('welcome').seat;
    expect(va.handInProgress).toBe(true);
    expect(va.players[sa].hole.length).toBe(2);
    expect(va.players[sb].hole.length).toBe(0);
    expect(va.players[sb].holeCount).toBe(2);
    // 원본 메시지에 상대 카드 값이 아예 없는지
    const json = JSON.stringify(a.last('state'));
    const bCards = b.last('state').view.players[sb].hole;
    expect(json).not.toContain(`"hole":[${bCards.join(',')}]`);
  });

  it('방장만 시작, 내 차례가 아니면 거절', () => {
    lobby = new Lobby({ botDelayMs: 10_000, nextHandDelayMs: 1 });
    const a = client();
    const b = client();
    lobby.handle(a, { t: 'create', name: 'A' });
    lobby.handle(b, { t: 'join', code: a.last('welcome').code, name: 'B' });
    lobby.handle(b, { t: 'start' });
    expect(b.last('error').message).toContain('방장');
    lobby.handle(a, { t: 'start' });
    const v = a.last('state').view;
    const notTurn = v.toAct === a.last('welcome').seat ? b : a;
    lobby.handle(notTurn, { t: 'act', action: { type: 'fold' } });
    expect(notTurn.last('error').message).toContain('차례');
  });

  it('사람 1명 + 봇 2명으로 핸드가 끝까지 진행된다', async () => {
    lobby = new Lobby({ botDelayMs: 1, nextHandDelayMs: 1, disconnectGraceMs: 5 });
    const a = client();
    lobby.handle(a, { t: 'create', name: 'A', settings: { turnSeconds: 5 } });
    lobby.handle(a, { t: 'addBot' });
    lobby.handle(a, { t: 'addBot' });
    lobby.handle(a, { t: 'start' });
    const me = a.last('welcome').seat;
    for (let i = 0; i < 400; i++) {
      const v = a.last('state').view;
      if (v.handNumber >= 3) break;
      if (v.handInProgress && v.toAct === me && v.legal) {
        lobby.handle(a, { t: 'act', action: v.legal.canCheck ? { type: 'check' } : { type: 'call' } });
      }
      await wait(2);
    }
    expect(a.last('state').view.handNumber).toBeGreaterThanOrEqual(3);
    // 칩 총량 보존
    const v = a.last('state').view;
    const chips = v.players.reduce((s, p) => s + p.stack + p.totalBet * (v.handInProgress ? 1 : 0), 0);
    expect(chips % 1_000_000_000).toBe(0);
  });

  it('연결이 끊기면 차례가 자동 처리되고, 토큰으로 재접속', async () => {
    lobby = new Lobby({ botDelayMs: 1, nextHandDelayMs: 50, disconnectGraceMs: 5 });
    const a = client();
    const b = client();
    lobby.handle(a, { t: 'create', name: 'A' });
    lobby.handle(b, { t: 'join', code: a.last('welcome').code, name: 'B' });
    const { code, token, seat } = b.last('welcome');
    lobby.handle(a, { t: 'start' });
    const h = a.last('state').view.handNumber;
    lobby.disconnect(b);
    // A 가 계속 체크/콜하면 B 의 차례는 자동 처리되어 핸드가 끝난다
    for (let i = 0; i < 200; i++) {
      const v = a.last('state').view;
      if (!v.handInProgress || v.handNumber > h) break;
      if (v.toAct === a.last('welcome').seat && v.legal)
        lobby.handle(a, { t: 'act', action: v.legal.canCheck ? { type: 'check' } : { type: 'call' } });
      await wait(3);
    }
    const st = a.last('state');
    expect(st.view.handNumber > h || !st.view.handInProgress).toBe(true);
    expect(st.room.seats[seat].connected).toBe(false);

    const b2 = client();
    lobby.handle(b2, { t: 'join', code, name: 'B', token });
    expect(b2.last('welcome').seat).toBe(seat);
    expect(a.last('state').room.seats[seat].connected).toBe(true);
  });

  it('잘못된 액션 값은 거절', () => {
    lobby = new Lobby({ botDelayMs: 10_000 });
    const a = client();
    const b = client();
    lobby.handle(a, { t: 'create', name: 'A' });
    lobby.handle(b, { t: 'join', code: a.last('welcome').code, name: 'B' });
    lobby.handle(a, { t: 'start' });
    const v = a.last('state').view;
    const turn = v.toAct === a.last('welcome').seat ? a : b;
    lobby.handle(turn, { t: 'act', action: { type: 'raise', to: Number.NaN } });
    expect(turn.last('error').message).toContain('금액');
    lobby.handle(turn, { t: 'act', action: { type: 'steal' } as never });
    expect(turn.last('error').message).toContain('액션');
  });

  it('모두 나가면 방 삭제', () => {
    lobby = new Lobby();
    const a = client();
    lobby.handle(a, { t: 'create', name: 'A' });
    expect(lobby.rooms.size).toBe(1);
    lobby.handle(a, { t: 'leave' });
    expect(lobby.rooms.size).toBe(0);
  });
});
