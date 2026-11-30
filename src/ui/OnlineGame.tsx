import { useEffect, useMemo, useRef, useState } from 'react';
import type { HandRecord } from '../analysis/review';
import type { Action } from '../engine/game';
import type { TableView } from '../engine/view';
import type { ClientMsg } from '../net/protocol';
import { useOnline } from '../net/useOnline';
import { formatChips } from './format';
import { GameShell, ModalKind } from './GameShell';

/** 온라인 핸드 기록: 내 카드와 쇼다운에서 공개된 카드만 */
function recordFromView(v: TableView): HandRecord {
  return {
    handNumber: v.handNumber,
    heroSeat: v.viewer,
    bigBlind: v.config.bigBlind,
    button: v.button,
    board: [...v.board],
    players: v.players.map((p, i) => ({
      id: p.id,
      name: p.name,
      hole: [...p.hole],
      inHand: p.inHand,
      startStack: v.startStacks[i] ?? 0,
    })),
    history: [...v.history],
    result: v.result!,
    allCardsKnown: false,
  };
}

export const inviteLink = (code: string) => `${location.origin}${location.pathname}?room=${code}`;

export function OnlineGame({ first, onExit }: { first: ClientMsg; onExit: () => void }) {
  const { status, room, view, seat, error, chat, left, send, leave } = useOnline(first);
  const [modal, setModal] = useState<ModalKind>(null);
  const [records, setRecords] = useState<HandRecord[]>([]);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(Date.now());
  const recorded = useRef(0);

  // 오류는 잠깐 토스트로
  useEffect(() => {
    if (!error) return;
    setToast({ id: error.id, text: error.message });
    const t = setTimeout(() => setToast((x) => (x?.id === error.id ? null : x)), 2600);
    return () => clearTimeout(t);
  }, [error]);

  // 핸드가 끝나면 복기용 기록
  useEffect(() => {
    if (view && !view.handInProgress && view.result && view.handNumber > recorded.current) {
      recorded.current = view.handNumber;
      if (view.players[view.viewer].inHand) setRecords((r) => [recordFromView(view), ...r].slice(0, 50));
    }
  }, [view]);

  // 제한 시간 표시용 시계
  useEffect(() => {
    if (!room?.turnDeadline) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [room?.turnDeadline]);

  const onAction = useMemo(() => (a: Action) => send({ t: 'act', action: a }), [send]);

  if (left) {
    return (
      <CenterBox>
        <h2>방에서 나왔습니다</h2>
        <button className="primary" onClick={onExit}>
          처음으로
        </button>
      </CenterBox>
    );
  }
  if (!view || !room || seat === null) {
    return (
      <CenterBox>
        <h2>{status === 'reconnecting' ? '서버에 다시 연결하는 중…' : '서버에 연결하는 중…'}</h2>
        {error && <p className="v-bad">{error.message}</p>}
        <p className="muted">
          온라인은 게임 서버가 필요합니다. <code>npm run server</code> 로 서버를 켠 뒤 그 주소로 접속하세요.
        </p>
        <button className="primary alt" onClick={onExit}>
          처음으로
        </button>
      </CenterBox>
    );
  }

  const me = view.players[seat];
  const isHost = room.hostSeat === seat;
  const humans = room.seats.filter((s) => s.kind === 'human').length;
  const filled = room.seats.filter((s) => s.kind !== 'empty').length;
  const remain = room.turnDeadline ? Math.max(0, Math.ceil((room.turnDeadline - now) / 1000)) : null;
  const actorName = view.handInProgress && view.toAct >= 0 ? view.players[view.toAct].name : '';

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink(room.code));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const lobbyOverlay = !room.started ? (
    <div className="overlay">
      <div className="overlay-box room-lobby">
        <p className="muted">방 코드</p>
        <div className="room-code">{room.code}</div>
        <button className="primary alt" onClick={copyInvite}>
          {copied ? '복사됨 ✓' : '초대 링크 복사'}
        </button>
        <ul className="room-seats">
          {room.seats.map((s) => (
            <li key={s.seat} className={s.kind}>
              <span>{s.kind === 'empty' ? '빈 자리' : s.name}</span>
              <span className="muted">
                {s.kind === 'bot' ? 'BOT' : s.seat === room.hostSeat ? '방장' : s.kind === 'human' ? (s.connected ? '' : '끊김') : ''}
              </span>
              {isHost && s.kind === 'bot' && (
                <button className="mini" onClick={() => send({ t: 'removeBot', seat: s.seat })}>
                  빼기
                </button>
              )}
            </li>
          ))}
        </ul>
        {isHost ? (
          <div className="start-modes">
            <button className="primary alt" disabled={filled >= room.seats.length} onClick={() => send({ t: 'addBot' })}>
              + 봇 추가
            </button>
            <button className="primary" disabled={filled < 2} onClick={() => send({ t: 'start' })}>
              게임 시작 ({filled}명)
            </button>
          </div>
        ) : (
          <p className="muted">방장이 게임을 시작하기를 기다리는 중…</p>
        )}
        <p className="muted small">
          블라인드 {formatChips(room.settings.smallBlind)}/{formatChips(room.settings.bigBlind)} · 시작 칩{' '}
          {formatChips(room.settings.startStack)} · 제한 시간 {room.settings.turnSeconds}초 · 분석 패널{' '}
          {room.settings.analysis ? '허용' : '끔'}
        </p>
      </div>
    </div>
  ) : me.stack === 0 && !(view.handInProgress && me.inHand) ? (
    <div className="overlay">
      <div className="overlay-box">
        <h2>칩이 모두 소진되었습니다</h2>
        <button className="primary" onClick={() => send({ t: 'rebuy' })}>
          리바이 ({formatChips(room.settings.startStack)})
        </button>
      </div>
    </div>
  ) : null;

  return (
    <>
      <GameShell
        view={view}
        onAction={onAction}
        records={records}
        analysisAllowed={room.settings.analysis}
        bannerPrefix={<span className="bb-level">방 {room.code}</span>}
        bannerExtra={
          <>
            {status !== 'open' && <b className="v-bad">재연결 중… </b>}
            {room.started && view.handInProgress && actorName && (
              <>
                {view.toAct === seat ? <b className="v-good">내 차례</b> : <>{actorName} 차례</>}
                {remain !== null && <> · {remain}초</>}
              </>
            )}
            {room.started && !view.handInProgress && filled < 2 && '다른 플레이어를 기다리는 중'}
          </>
        }
        overlay={lobbyOverlay}
        toast={toast}
        statusLabel={`온라인 · 사람 ${humans}명 · #${view.handNumber}`}
        bottomExtra={
          <>
            <button
              onClick={() => {
                leave();
              }}
            >
              ⎋ 나가기
            </button>
            <button onClick={copyInvite}>{copied ? '복사됨 ✓' : '🔗 초대'}</button>
            {isHost && room.started && filled < room.seats.length && (
              <button onClick={() => send({ t: 'addBot' })}>+ 봇</button>
            )}
          </>
        }
        modal={modal}
        setModal={setModal}
        optionsContent={
          <>
            <p>
              방 코드 <b>{room.code}</b> · 방장 {room.seats[room.hostSeat]?.name}
            </p>
            <p className="muted">
              블라인드 {formatChips(room.settings.smallBlind)}/{formatChips(room.settings.bigBlind)} · 시작 칩{' '}
              {formatChips(room.settings.startStack)} · 제한 시간 {room.settings.turnSeconds}초 · 분석 패널{' '}
              {room.settings.analysis ? '허용' : '끔'}
            </p>
            {isHost &&
              room.seats
                .filter((s) => s.kind === 'bot')
                .map((s) => (
                  <label key={s.seat}>
                    {s.name} (BOT)
                    <button className="mini" onClick={() => send({ t: 'removeBot', seat: s.seat })}>
                      빼기
                    </button>
                  </label>
                ))}
          </>
        }
      />
      <ChatBox
        lines={chat}
        text={chatText}
        setText={setChatText}
        onSend={() => {
          send({ t: 'chat', text: chatText });
          setChatText('');
        }}
      />
    </>
  );
}

function ChatBox(props: { lines: { id: number; name: string; text: string }[]; text: string; setText: (s: string) => void; onSend: () => void }) {
  const [open, setOpen] = useState(false);
  const last = props.lines.slice(-4);
  return (
    <div className={`chat ${open ? 'open' : ''}`}>
      {open && (
        <ul className="chat-lines">
          {props.lines.slice(-12).map((l) => (
            <li key={l.id}>
              <b>{l.name}</b> {l.text}
            </li>
          ))}
        </ul>
      )}
      {!open && last.length > 0 && (
        <div className="chat-peek">
          <b>{last[last.length - 1].name}</b> {last[last.length - 1].text}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (props.text.trim()) props.onSend();
        }}
      >
        <button type="button" className="mini" onClick={() => setOpen((v) => !v)}>
          💬
        </button>
        <input
          value={props.text}
          maxLength={120}
          placeholder="채팅"
          onChange={(e) => props.setText(e.target.value)}
          onFocus={() => setOpen(true)}
        />
      </form>
    </div>
  );
}

function CenterBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="center-screen">
      <div className="overlay-box">{children}</div>
    </div>
  );
}
