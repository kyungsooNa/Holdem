import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { HandRecord } from '../analysis/review';
import { decideBotAction } from '../bot/bot';
import { BOTS } from '../bot/names';
import { Action, HoldemGame } from '../engine/game';
import { Tournament } from '../engine/tournament';
import { toView } from '../engine/view';
import { formatChips } from './format';
import { GameShell, ModalKind } from './GameShell';

const CASH_SB = 10_000_000;
const CASH_BB = 20_000_000;
export const START_STACK = 1_000_000_000;
const HERO = 0;


export const SPEEDS = { 느림: 1400, 보통: 800, 빠름: 350 } as const;
export type Speed = keyof typeof SPEEDS;
export type LocalMode = 'cash' | 'tournament';
const MODE_KO: Record<LocalMode, string> = { cash: '캐시 게임', tournament: '토너먼트' };

/** 끝난 핸드를 복기용으로 기록 (로컬은 모든 카드를 알고 있음) */
export function recordHand(g: HoldemGame, heroSeat: number): HandRecord {
  return {
    handNumber: g.handNumber,
    heroSeat,
    bigBlind: g.config.bigBlind,
    button: g.button,
    board: [...g.board],
    players: g.players.map((p, i) => ({
      id: p.id,
      name: p.name,
      hole: [...p.hole],
      inHand: p.inHand,
      startStack: g.startStacks[i],
    })),
    history: [...g.history],
    result: g.result!,
    allCardsKnown: true,
  };
}

function createGame(count: number) {
  return new HoldemGame(
    [
      { name: '나', stack: START_STACK, isHuman: true },
      ...BOTS.slice(0, count - 1).map((b) => ({ name: b.name, stack: START_STACK })),
    ],
    { smallBlind: CASH_SB, bigBlind: CASH_BB },
  );
}

interface Props {
  initialMode: LocalMode;
  initialCount: number;
  onExit: () => void;
}

/** 봇과 하는 로컬 게임 (캐시/토너먼트) */
export function LocalGame({ initialMode, initialCount, onExit }: Props) {
  const [count, setCount] = useState(initialCount);
  const [mode, setMode] = useState<LocalMode>(initialMode);
  const [handsPerLevel, setHandsPerLevel] = useState(8);
  const [speed, setSpeed] = useState<Speed>('보통');
  const [modal, setModal] = useState<ModalKind>(null);
  const [records, setRecords] = useState<HandRecord[]>([]);
  const [version, bump] = useReducer((x: number) => x + 1, 0);
  const gameRef = useRef<HoldemGame>(createGame(initialCount));
  const tourRef = useRef<Tournament | null>(initialMode === 'tournament' ? new Tournament(8, initialCount) : null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);

  const game = gameRef.current;
  const tour = tourRef.current;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const view = useMemo(() => toView(game, HERO), [game, version]);

  const showToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToast({ id, text });
    setTimeout(() => setToast((t) => (t?.id === id ? null : t)), 2600);
  }, []);

  const act = useCallback(
    (a: Action) => {
      const g = gameRef.current;
      if (!g.handInProgress) return;
      g.act(a);
      if (!g.handInProgress && g.result) {
        if (g.players[HERO].inHand) setRecords((prev) => [recordHand(g, HERO), ...prev].slice(0, 50));
        const t = tourRef.current;
        if (t) {
          const out = t.afterHand(g);
          if (out.length) {
            const names = out.map((e) => `${g.players[e.seat].name} ${e.place}위`).join(', ');
            setTimeout(() => showToast(`탈락: ${names}`), 1200);
          }
        }
      }
      bump();
    },
    [showToast],
  );

  const startNext = useCallback(() => {
    const g = gameRef.current;
    const t = tourRef.current;
    if (t) {
      if (t.finished || t.isEliminated(HERO)) return bump();
      if (t.beforeHand(g)) {
        const b = t.blinds;
        showToast(
          `레벨 ${t.level + 1} · 블라인드 ${formatChips(b.smallBlind)}/${formatChips(b.bigBlind)}${b.ante ? ` · 앤티 ${formatChips(b.ante)}` : ''}`,
        );
      }
    } else {
      for (const p of g.players) if (!p.isHuman && p.stack === 0) p.stack = START_STACK;
    }
    if (g.players[HERO].stack === 0) return bump();
    g.startHand();
    bump();
  }, [showToast]);

  // 게임 루프: 봇 액션, 다음 핸드
  useEffect(() => {
    const g = gameRef.current;
    if (!g.handInProgress) {
      if (g.players[HERO].stack === 0 || tourRef.current?.finished) return;
      const t = setTimeout(startNext, g.handNumber === 0 ? 300 : 3500);
      return () => clearTimeout(t);
    }
    const seat = g.toAct;
    if (seat === HERO) return;
    const style = BOTS[seat - 1]?.style;
    const t = setTimeout(() => act(decideBotAction(g, style)), SPEEDS[speed]);
    return () => clearTimeout(t);
  }, [version, speed, act, startNext]);

  const restart = (n: number, m: LocalMode = mode, hpl = handsPerLevel) => {
    gameRef.current = createGame(n);
    tourRef.current = m === 'tournament' ? new Tournament(hpl, n) : null;
    setMode(m);
    setHandsPerLevel(hpl);
    setCount(n);
    setRecords([]);
    setToast(null);
    bump();
  };

  const hero = game.players[HERO];
  const heroBusted = !game.handInProgress && hero.stack === 0 && !tour;
  const tourOver = !!tour && !game.handInProgress && (tour.finished || tour.isEliminated(HERO));

  const overlay = tourOver ? (
    <div className="overlay">
      <div className="overlay-box tour-result">
        <h2>{tour!.isEliminated(HERO) ? `${tour!.eliminations.find((e) => e.seat === HERO)!.place}위로 탈락` : '🏆 우승!'}</h2>
        <p className="muted">
          {game.handNumber}핸드 · 레벨 {tour!.level + 1}
        </p>
        <ol className="standings">
          {tour!.standings(game).map((st) => (
            <li key={st.seat} className={st.seat === HERO ? 'me' : ''}>
              <span className="st-place">{st.place}위</span>
              <span>{game.players[st.seat].name}</span>
              <span className="st-stack">{st.out ? '탈락' : formatChips(st.stack)}</span>
            </li>
          ))}
        </ol>
        <div className="start-modes">
          <button className="primary" onClick={() => restart(count, 'tournament')}>
            새 토너먼트
          </button>
          <button className="primary alt" onClick={() => setModal('review')}>
            복기 보기
          </button>
        </div>
      </div>
    </div>
  ) : heroBusted ? (
    <div className="overlay">
      <div className="overlay-box">
        <h2>칩이 모두 소진되었습니다</h2>
        <button
          className="primary"
          onClick={() => {
            hero.stack = START_STACK;
            startNext();
          }}
        >
          리바이 ({formatChips(START_STACK)})
        </button>
      </div>
    </div>
  ) : null;

  return (
    <GameShell
      view={view}
      onAction={act}
      records={records}
      bannerPrefix={tour && <span className="bb-level">Lv.{tour.level + 1}</span>}
      bannerExtra={
        tour && (
          <>
            남은 인원 <b>{tour.remaining}</b>/{tour.totalPlayers} · 다음 레벨까지 <b>{Math.max(0, tour.handsToNextLevel)}</b>핸드
          </>
        )
      }
      overlay={overlay}
      toast={toast}
      statusLabel={`${MODE_KO[mode]} · #${game.handNumber}`}
      onNewGame={() => restart(count)}
      bottomExtra={<button onClick={onExit}>⌂ 처음으로</button>}
      eliminatedPlace={(seat) => tour?.eliminations.find((e) => e.seat === seat)?.place}
      modal={modal}
      setModal={setModal}
      optionsContent={
        <>
          <label>
            모드
            <select value={mode} onChange={(e) => restart(count, e.target.value as LocalMode)}>
              <option value="cash">캐시 게임</option>
              <option value="tournament">토너먼트</option>
            </select>
          </label>
          <label>
            토너먼트 레벨 간격
            <select
              value={handsPerLevel}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (mode === 'tournament') restart(count, mode, v);
                else setHandsPerLevel(v);
              }}
            >
              {[5, 8, 12, 20].map((n) => (
                <option key={n} value={n}>
                  {n}핸드마다
                </option>
              ))}
            </select>
          </label>
          <label>
            인원 (나 포함)
            <select value={count} onChange={(e) => restart(Number(e.target.value))}>
              {[2, 3, 4, 5, 6, 7].map((n) => (
                <option key={n} value={n}>
                  {n}명
                </option>
              ))}
            </select>
          </label>
          <label>
            봇 속도
            <select value={speed} onChange={(e) => setSpeed(e.target.value as Speed)}>
              {Object.keys(SPEEDS).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <p className="muted">인원이나 모드를 바꾸면 새 게임이 시작됩니다.</p>
        </>
      }
    />
  );
}
