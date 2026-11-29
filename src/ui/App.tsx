import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { BotStyle, decideBotAction } from '../bot/bot';
import { describeHand, evaluate } from '../engine/evaluator';
import { handClass } from '../engine/cards';
import { Action, HoldemGame } from '../engine/game';
import { gradeLabel, pocketStars, topPercent } from '../engine/pocketGrade';
import { Tournament } from '../engine/tournament';
import { ActionPanel, Reservation } from './ActionPanel';
import { AnalysisPanel } from './AnalysisPanel';
import { CardView } from './CardView';
import { formatChips, pct } from './format';
import { GradeTable } from './GradeTable';
import { BetChip, Pos, Seat } from './Seat';
import { Stars } from './Stars';
import { useAnalysis } from './useAnalysis';
import { ReviewModal } from './ReviewModal';
import type { HandRecord } from '../analysis/review';
import { isMuted, setMuted, sfx, unlockAudio } from './sound';

const CASH_SB = 10_000_000;
const CASH_BB = 20_000_000;
const START_STACK = 1_000_000_000;
const HERO = 0;

const BOTS: { name: string; style: BotStyle }[] = [
  { name: '블러퍼', style: { aggression: 0.85, looseness: 0.6 } },
  { name: '타이트', style: { aggression: 0.3, looseness: 0.1 } },
  { name: '콜스테이션', style: { aggression: 0.15, looseness: 0.95 } },
  { name: '올인러', style: { aggression: 0.95, looseness: 0.4 } },
  { name: '조용한늑대', style: { aggression: 0.55, looseness: 0.35 } },
  { name: '포커왕', style: { aggression: 0.6, looseness: 0.5 } },
];

// 좌석 위치 (스테이지 기준 %)
const P = {
  hero: { x: 33, y: 85 },
  bl: { x: 13, y: 68 },
  l: { x: 8, y: 37 },
  tl: { x: 25, y: 13 },
  tc: { x: 50, y: 9 },
  tr: { x: 75, y: 13 },
  r: { x: 92, y: 37 },
  br: { x: 88, y: 68 },
};
const LAYOUTS: Record<number, Pos[]> = {
  2: [P.hero, P.tc],
  3: [P.hero, P.tl, P.tr],
  4: [P.hero, P.l, P.tc, P.r],
  5: [P.hero, P.bl, P.tl, P.tr, P.r],
  6: [P.hero, P.bl, P.l, P.tl, P.tr, P.r],
  7: [P.hero, P.bl, P.l, P.tl, P.tr, P.r, P.br],
};
const CENTER = { x: 50, y: 46 };
const POT_POS = { x: 50, y: 28 };

interface Flight {
  id: number;
  from: Pos;
  to: Pos;
  amount: number;
  delay: number;
}
let flightSeq = 0;
const toward = (p: Pos, t: number): Pos => ({ x: p.x + (CENTER.x - p.x) * t, y: p.y + (CENTER.y - p.y) * t });

function createGame(count: number) {
  return new HoldemGame(
    [
      { name: '나', stack: START_STACK, isHuman: true },
      ...BOTS.slice(0, count - 1).map((b) => ({ name: b.name, stack: START_STACK })),
    ],
    { smallBlind: CASH_SB, bigBlind: CASH_BB },
  );
}

const SPEEDS = { 느림: 1400, 보통: 800, 빠름: 350 } as const;
type Speed = keyof typeof SPEEDS;
type Mode = 'cash' | 'tournament';
const MODE_KO: Record<Mode, string> = { cash: '캐시 게임', tournament: '토너먼트' };

export function App() {
  const [count, setCount] = useState(6);
  const gameRef = useRef<HoldemGame>(createGame(6));
  const game = gameRef.current;
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const [panelOpen, setPanelOpen] = useState(true);
  const [reservation, setReservation] = useState<Reservation>(null);
  const [speed, setSpeed] = useState<Speed>('보통');
  const [modal, setModal] = useState<'options' | 'help' | 'grades' | 'review' | null>(null);
  const [records, setRecords] = useState<HandRecord[]>([]);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [muted, setMutedState] = useState(isMuted());
  const [started, setStarted] = useState(false);
  const [mode, setMode] = useState<Mode>('cash');
  const [handsPerLevel, setHandsPerLevel] = useState(8);
  const tourRef = useRef<Tournament | null>(null);
  const tour = tourRef.current;
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const showToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToast({ id, text });
    setTimeout(() => setToast((t) => (t?.id === id ? null : t)), 2600);
  }, []);

  const hero = game.players[HERO];
  const heroActive = game.handInProgress && hero.inHand && !hero.folded;
  const [useRanges, setUseRanges] = useState(true);
  const oppSeats = game.live.filter((p) => p.id !== HERO).map((p) => p.id);
  const { result, loading, ranges } = useAnalysis({
    hero: heroActive ? hero.hole : null,
    board: game.board,
    opponents: oppSeats,
    history: game.history,
    bigBlind: game.config.bigBlind,
    useRanges,
    enabled: panelOpen,
  });

  const act = useCallback((a: Action) => {
    const g = gameRef.current;
    if (!g.handInProgress) return;
    const prevStreet = g.street;
    g.act(a);

    // 칩 애니메이션: 스트리트가 끝나면 베팅 칩이 팟으로, 핸드가 끝나면 팟이 승자에게
    const lay = LAYOUTS[g.players.length];
    const newFlights: Flight[] = [];
    if (g.street !== prevStreet || !g.handInProgress) {
      const bets = new Map<number, number>();
      // 스트리트가 넘어가며 streetBet 이 0 으로 초기화되므로 기록에서 이번 스트리트 베팅액을 복원
      for (const h of g.history) if (h.street === prevStreet) bets.set(h.seat, h.streetBetAfter);
      if (prevStreet === 'preflop') {
        for (const sb of [g.sbSeat, g.bbSeat]) if (!bets.has(sb)) bets.set(sb, Math.min(g.players[sb].totalBet, sb === g.bbSeat ? g.config.bigBlind : g.config.smallBlind));
      }
      for (const [s, amt] of bets)
        if (amt > 0) newFlights.push({ id: ++flightSeq, from: toward(lay[s], 0.42), to: POT_POS, amount: amt, delay: 0 });
    }
    if (!g.handInProgress && g.result) {
      const won = new Map<number, number>();
      for (const pot of g.result.pots) for (const [id, amt] of Object.entries(pot.shares)) won.set(Number(id), (won.get(Number(id)) ?? 0) + amt);
      for (const [s, amt] of won) newFlights.push({ id: ++flightSeq, from: POT_POS, to: lay[s], amount: amt, delay: 0.55 });
    }
    if (newFlights.length) {
      setFlights((f) => [...f, ...newFlights]);
      const ids = new Set(newFlights.map((f) => f.id));
      setTimeout(() => setFlights((f) => f.filter((x) => !ids.has(x.id))), 1400);
    }
    if (!g.handInProgress && g.result && g.players[HERO].inHand) {
      const rec: HandRecord = {
        handNumber: g.handNumber,
        heroSeat: HERO,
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
        result: g.result,
      };
      setRecords((prev) => [rec, ...prev].slice(0, 50));
    }
    // 토너먼트: 탈락 처리
    const t = tourRef.current;
    if (!g.handInProgress && t) {
      const out = t.afterHand(g);
      if (out.length) {
        const names = out.map((e) => `${g.players[e.seat].name} ${e.place}위`).join(', ');
        setTimeout(() => showToast(`탈락: ${names}`), 1200);
      }
    }
    rerender();
  }, [showToast]);

  const startNext = useCallback(() => {
    const g = gameRef.current;
    const t = tourRef.current;
    if (t) {
      if (t.finished || t.isEliminated(HERO)) {
        rerender();
        return;
      }
      if (t.beforeHand(g)) {
        const b = t.blinds;
        showToast(`레벨 ${t.level + 1} · 블라인드 ${formatChips(b.smallBlind)}/${formatChips(b.bigBlind)}${b.ante ? ` · 앤티 ${formatChips(b.ante)}` : ''}`);
      }
    } else {
      // 캐시 게임: 봇이 파산하면 자동 리바이
      for (const p of g.players) if (!p.isHuman && p.stack === 0) p.stack = START_STACK;
    }
    if (g.players[HERO].stack === 0) {
      rerender();
      return;
    }
    g.startHand();
    setReservation(null);
    rerender();
  }, [showToast]);

  // 게임 루프: 봇 액션, 예약 액션, 다음 핸드
  useEffect(() => {
    if (!started) return;
    const g = gameRef.current;
    if (!g.handInProgress) {
      if (g.players[HERO].stack === 0 || tourRef.current?.finished) return;
      const t = setTimeout(startNext, g.handNumber === 0 ? 300 : 3500);
      return () => clearTimeout(t);
    }
    const seat = g.toAct;
    if (seat === HERO) {
      if (!reservation) return;
      const legal = g.legalActions(HERO);
      let a: Action | null = null;
      if (reservation === 'check' && legal.canCheck) a = { type: 'check' };
      if (reservation === 'fold') a = legal.canCheck ? { type: 'check' } : { type: 'fold' };
      if (reservation === 'call') a = legal.canCheck ? { type: 'check' } : { type: 'call' };
      setReservation(null);
      if (a) act(a);
      return;
    }
    const style = BOTS[seat - 1]?.style;
    const t = setTimeout(() => act(decideBotAction(g, style)), SPEEDS[speed]);
    return () => clearTimeout(t);
  }, [started, game, game.handNumber, game.log.length, game.toAct, game.handInProgress, reservation, speed, hero.stack, act, startNext]);

  // 효과음: 게임 상태 변화 감지
  const soundPrev = useRef({ hand: 0, hist: 0, board: 0, toAct: -1, result: false });
  useEffect(() => {
    const g = gameRef.current;
    const prev = soundPrev.current;
    if (g.handNumber !== prev.hand && g.handInProgress) sfx.card(4);
    else if (g.history.length > prev.hist) {
      const last = g.history[g.history.length - 1];
      if (last.kind === 'fold') sfx.fold();
      else if (last.kind === 'check') sfx.check();
      else if (last.allIn && last.kind !== 'call') sfx.allin();
      else sfx.chip(last.kind === 'call' ? 3 : 5);
    }
    if (g.board.length > prev.board && g.handNumber === prev.hand) setTimeout(() => sfx.card(g.board.length - prev.board), 350);
    if (g.toAct === HERO && prev.toAct !== HERO) setTimeout(() => sfx.turn(), 200);
    if (g.result && !prev.result && g.handNumber === prev.hand) {
      const heroWon = g.result.pots.some((pot) => pot.winners.includes(HERO));
      setTimeout(() => (heroWon ? sfx.win() : sfx.chip(6)), 600);
    }
    soundPrev.current = { hand: g.handNumber, hist: g.history.length, board: g.board.length, toAct: g.toAct, result: !!g.result };
  });

  // 단축키: A = 분석 패널
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'a' || e.key === 'A') setPanelOpen((v) => !v);
      if (e.key === 'h' || e.key === 'H') setModal((m) => (m === 'review' ? null : 'review'));
      if (e.key === 'Escape') setModal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const restart = (n: number, m: Mode = mode, hpl = handsPerLevel) => {
    gameRef.current = createGame(n);
    tourRef.current = m === 'tournament' ? new Tournament(hpl, n) : null;
    setMode(m);
    setHandsPerLevel(hpl);
    setRecords([]);
    setFlights([]);
    setToast(null);
    unlockAudio();
    setCount(n);
    setReservation(null);
    setStarted(true);
    rerender();
  };

  const layout = LAYOUTS[game.players.length];
  const revealedAll = !!game.result?.showdown;
  const heroDesc = hero.hole.length === 2 ? describeHand(evaluate([...hero.hole, ...game.board])) : '';
  const pocket =
    hero.inHand && hero.hole.length === 2
      ? (() => {
          const stars = pocketStars(hero.hole[0], hero.hole[1]);
          return { stars, label: gradeLabel(handClass(hero.hole[0], hero.hole[1])), top: topPercent(stars) };
        })()
      : null;
  const heroBusted = !game.handInProgress && hero.stack === 0 && started && !tour;
  const tourOver = !!tour && !game.handInProgress && (tour.finished || tour.isEliminated(HERO));

  const analysisMsg = useMemo(() => {
    if (!started) return '게임을 시작하세요';
    if (hero.folded) return '다이했습니다. 다음 핸드를 기다리는 중';
    return undefined;
  }, [started, hero.folded]);

  return (
    <div className="app">
      <AnalysisPanel
        result={result}
        loading={loading}
        open={panelOpen}
        onToggle={() => setPanelOpen((v) => !v)}
        message={analysisMsg}
        pocket={pocket}
        onShowGrades={() => setModal('grades')}
        useRanges={useRanges}
        onToggleRanges={() => setUseRanges((v) => !v)}
        ranges={ranges?.map((r) => ({ ...r, name: game.players[r.seat].name })) ?? null}
      />
      <main className="stage-wrap">
        <div className="stage">
          <div className="blind-banner">
            {tour && <span className="bb-level">Lv.{tour.level + 1}</span>}
            <span className="bb-label">블라인드</span>
            {formatChips(game.config.smallBlind)}/{formatChips(game.config.bigBlind)}
            {game.config.ante > 0 && <span className="bb-ante"> ({formatChips(game.config.ante)})</span>}
          </div>
          {tour && (
            <div className="tour-info">
              남은 인원 <b>{tour.remaining}</b>/{tour.totalPlayers} · 다음 레벨까지{' '}
              <b>{Math.max(0, tour.handsToNextLevel)}</b>핸드
            </div>
          )}
          {toast && (
            <div key={toast.id} className="toast">
              {toast.text}
            </div>
          )}
          <div className="table-rim">
            <div className="table-felt">
              <div className="felt-logo">HOLDEM</div>
            </div>
          </div>

          {(game.handInProgress || game.result) && (
            <div className="pot">
              <span className="chip-icon pot-icon">POT</span>
              {formatChips(game.handInProgress ? game.totalPot : game.result!.pots.reduce((s, p) => s + p.amount, 0))}
            </div>
          )}

          <div className="board">
            {game.board.map((c) => (
              <CardView key={c} card={c} size="lg" className="deal-in" />
            ))}
          </div>

          {game.players.map((p, i) => (
            <Seat
              key={p.id}
              game={game}
              player={p}
              pos={layout[i]}
              isHero={i === HERO}
              revealed={revealedAll}
              eliminatedPlace={tour?.eliminations.find((e) => e.seat === p.id)?.place}
            />
          ))}
          {game.handInProgress &&
            game.players.map((p, i) => (
              <BetChip key={`${p.id}-${p.streetBet}`} amount={p.streetBet} pos={toward(layout[i], 0.42)} from={layout[i]} />
            ))}
          {flights.map((f) => (
            <div
              key={f.id}
              className="flight"
              style={
                {
                  '--x1': `${f.from.x}%`,
                  '--y1': `${f.from.y}%`,
                  '--x2': `${f.to.x}%`,
                  '--y2': `${f.to.y}%`,
                  animationDelay: `${f.delay}s`,
                } as React.CSSProperties
              }
            >
              <span className="chip-icon" />
              <span className="chip-icon" />
              <span className="chip-icon" />
            </div>
          ))}

          {hero.inHand && hero.hole.length === 2 && (
            <div className={`hero-cards ${hero.folded ? 'folded' : ''}`}>
              <div className="hero-cards-row">
                {hero.hole.map((c, i) => (
                  <CardView key={`${game.handNumber}-${c}`} card={c} size="lg" className="deal-in" delay={0.15 + i * 0.25} />
                ))}
              </div>
              <div className="hero-hand">
                {heroDesc}
                {heroActive && result && panelOpen && <span className="hero-eq">승률 {pct(result.win, 0)}</span>}
              </div>
              {pocket && (
                <button className="hero-grade" onClick={() => setModal('grades')} title="포켓 등급표 보기">
                  <Stars value={pocket.stars} />
                  <span className="grade-q">?</span>
                </button>
              )}
            </div>
          )}

          <ActionPanel game={game} heroSeat={HERO} onAction={act} reservation={reservation} onReserve={setReservation} />

          {!started && (
            <div className="overlay">
              <div className="overlay-box">
                <h2>홀덤</h2>
                <p>봇 {count - 1}명과 노리밋 텍사스 홀덤 · 시작 칩 {formatChips(START_STACK)}</p>
                <div className="start-modes">
                  <button className="primary" onClick={() => restart(count, 'cash')}>
                    캐시 게임
                    <small>블라인드 고정 · 리바이 가능</small>
                  </button>
                  <button className="primary alt" onClick={() => restart(count, 'tournament')}>
                    토너먼트
                    <small>{handsPerLevel}핸드마다 블라인드 상승 · 마지막 1명까지</small>
                  </button>
                </div>
              </div>
            </div>
          )}
          {tourOver && tour && (
            <div className="overlay">
              <div className="overlay-box tour-result">
                <h2>
                  {tour.isEliminated(HERO)
                    ? `${tour.eliminations.find((e) => e.seat === HERO)!.place}위로 탈락`
                    : '🏆 우승!'}
                </h2>
                <p className="muted">
                  {game.handNumber}핸드 · 레벨 {tour.level + 1}
                </p>
                <ol className="standings">
                  {tour.standings(game).map((st) => (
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
          )}
          {heroBusted && (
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
          )}
        </div>
        <nav className="bottom-bar">
          <button onClick={() => setModal('options')}>⚙ 옵션</button>
          <button onClick={() => setModal('help')}>? 게임방법</button>
          <button onClick={() => setModal('grades')}>★ 포켓 등급</button>
          <button onClick={() => setModal('review')}>📜 복기 (H)</button>
          <button
            onClick={() => {
              unlockAudio();
              setMuted(!muted);
              setMutedState(!muted);
            }}
            title="효과음"
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button onClick={() => setPanelOpen((v) => !v)}>📊 분석 {panelOpen ? '끄기' : '켜기'} (A)</button>
          <span className="spacer" />
          <span className="hand-no">
            {MODE_KO[mode]} · #{game.handNumber}
          </span>
          <button onClick={() => restart(count)}>↻ 새 게임</button>
        </nav>
      </main>

      {modal && (
        <div className="overlay modal-bg" onClick={() => setModal(null)}>
          <div className="overlay-box modal" onClick={(e) => e.stopPropagation()}>
            {modal === 'review' ? (
              <>
                <h2>핸드 복기</h2>
                <ReviewModal records={records} />
              </>
            ) : modal === 'grades' ? (
              <>
                <h2>홀덤 포켓 등급</h2>
                <GradeTable current={pocket?.label} currentStars={pocket?.stars} />
              </>
            ) : modal === 'options' ? (
              <>
                <h2>옵션</h2>
                <label>
                  모드
                  <select value={mode} onChange={(e) => restart(count, e.target.value as Mode)}>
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
            ) : (
              <>
                <h2>게임방법</h2>
                <table className="help-table">
                  <tbody>
                    <tr><td>다이 (.)</td><td>포기</td></tr>
                    <tr><td>체크 (8) / 콜 (2)</td><td>넘기기 / 앞 베팅 맞추기</td></tr>
                    <tr><td>삥 (5)</td><td>최소 베팅·레이즈</td></tr>
                    <tr><td>따당 (7)</td><td>앞 베팅의 2배</td></tr>
                    <tr><td>쿼터 (4) / 하프 (1)</td><td>콜한 뒤 팟의 1/4, 1/2 만큼 레이즈</td></tr>
                    <tr><td>올인 (0)</td><td>가진 칩 전부</td></tr>
                  </tbody>
                </table>
                <p>내 차례가 아닐 때 체크·콜·다이를 누르면 <b>예약</b>됩니다.</p>
                <p>
                  <b>승률 분석 (A)</b>: 상대가 아무 패나 같은 확률로 들고 있다고 가정해 계산합니다. 상대 1명이고 플랍
                  이후면 모든 경우를 대입한 정확한 값, 그 외에는 시뮬레이션 값입니다. 족보 줄을 누르면 해당하는 상대 패가
                  펼쳐집니다.
                </p>
              </>
            )}
            <button className="primary" onClick={() => setModal(null)}>
              닫기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
