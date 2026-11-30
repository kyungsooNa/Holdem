import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HandRecord } from '../analysis/review';
import { handClass } from '../engine/cards';
import { describeHand, evaluate } from '../engine/evaluator';
import type { Action } from '../engine/game';
import { gradeLabel, pocketStars, topPercent } from '../engine/pocketGrade';
import { liveSeats, TableView } from '../engine/view';
import { ActionPanel, Reservation } from './ActionPanel';
import { AnalysisPanel } from './AnalysisPanel';
import { CardView } from './CardView';
import { formatChips, pct } from './format';
import { GradeTable } from './GradeTable';
import { ReviewModal } from './ReviewModal';
import { BetChip, Pos, Seat } from './Seat';
import { isMuted, setMuted, sfx, unlockAudio } from './sound';
import { Stars } from './Stars';
import { useAnalysis } from './useAnalysis';

// 좌석 위치 (스테이지 기준 %). 화면상 0번 자리는 항상 "나"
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
const toward = (p: Pos, t: number): Pos => ({ x: p.x + (CENTER.x - p.x) * t, y: p.y + (CENTER.y - p.y) * t });

interface Flight {
  id: number;
  from: Pos;
  to: Pos;
  delay: number;
}
let flightSeq = 0;

export type ModalKind = 'options' | 'help' | 'grades' | 'review' | null;

export interface GameShellProps {
  view: TableView;
  onAction: (a: Action) => void;
  records: HandRecord[];
  /** 분석 패널 사용 가능 여부 (온라인 방 설정) */
  analysisAllowed?: boolean;
  /** 배너 아래 추가 정보 */
  bannerExtra?: ReactNode;
  bannerPrefix?: ReactNode;
  /** 스테이지 위 오버레이 (시작/결과 화면 등) */
  overlay?: ReactNode;
  toast?: { id: number; text: string } | null;
  /** 하단 바 왼쪽 추가 버튼 */
  bottomExtra?: ReactNode;
  statusLabel: string;
  onNewGame?: () => void;
  newGameLabel?: string;
  optionsContent: ReactNode;
  /** 토너먼트 탈락 순위 */
  eliminatedPlace?: (seat: number) => number | undefined;
  /** 외부에서 모달 열기 요청 */
  modal: ModalKind;
  setModal: (m: ModalKind) => void;
}

export function GameShell(props: GameShellProps) {
  const { view, onAction, records, analysisAllowed = true, modal, setModal } = props;
  const viewer = view.viewer;
  const hero = view.players[viewer];
  const n = view.players.length;
  const layout = LAYOUTS[n];
  /** 실제 좌석 → 화면 위치 (나를 아래 가운데로 회전) */
  const posOf = useCallback((seat: number) => layout[(seat - viewer + n) % n], [layout, viewer, n]);

  const [panelOpen, setPanelOpen] = useState(true);
  const [useRanges, setUseRanges] = useState(true);
  const [reservation, setReservation] = useState<Reservation>(null);
  const [muted, setMutedState] = useState(isMuted());
  const showPanel = analysisAllowed && panelOpen;

  const heroActive = view.handInProgress && hero.inHand && !hero.folded && hero.hole.length === 2;
  const oppSeats = liveSeats(view)
    .filter((p) => p.id !== viewer)
    .map((p) => p.id);
  const { result, loading, ranges } = useAnalysis({
    hero: heroActive ? hero.hole : null,
    board: view.board,
    opponents: oppSeats,
    history: view.history,
    bigBlind: view.config.bigBlind,
    useRanges,
    enabled: showPanel,
  });

  // 예약 액션: 내 차례가 되면 실행
  useEffect(() => {
    if (!reservation || view.toAct !== viewer || !view.legal) return;
    const legal = view.legal;
    let a: Action | null = null;
    if (reservation === 'check' && legal.canCheck) a = { type: 'check' };
    if (reservation === 'fold') a = legal.canCheck ? { type: 'check' } : { type: 'fold' };
    if (reservation === 'call') a = legal.canCheck ? { type: 'check' } : { type: 'call' };
    setReservation(null);
    if (a) onAction(a);
  }, [reservation, view.toAct, view.legal, viewer, onAction]);
  useEffect(() => setReservation(null), [view.handNumber]);

  // ───── 칩 이동 애니메이션 + 효과음: 이전 상태와 비교 ─────
  const [flights, setFlights] = useState<Flight[]>([]);
  const prevRef = useRef<TableView | null>(null);
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = view;
    if (!prev) return;
    const newFlights: Flight[] = [];
    const sameHand = prev.handNumber === view.handNumber;

    if (sameHand && prev.handInProgress && (view.street !== prev.street || !view.handInProgress)) {
      const bets = new Map<number, number>();
      for (const p of prev.players) if (p.streetBet > 0) bets.set(p.id, p.streetBet);
      for (const h of view.history) if (h.street === prev.street) bets.set(h.seat, h.streetBetAfter);
      for (const [s, amt] of bets)
        if (amt > 0) newFlights.push({ id: ++flightSeq, from: toward(posOf(s), 0.42), to: POT_POS, delay: 0 });
    }
    if (sameHand && prev.handInProgress && !view.handInProgress && view.result) {
      const won = new Set<number>();
      for (const pot of view.result.pots) for (const id of Object.keys(pot.shares)) won.add(Number(id));
      for (const s of won) newFlights.push({ id: ++flightSeq, from: POT_POS, to: posOf(s), delay: 0.55 });
    }
    if (newFlights.length) {
      setFlights((f) => [...f, ...newFlights]);
      const ids = new Set(newFlights.map((f) => f.id));
      setTimeout(() => setFlights((f) => f.filter((x) => !ids.has(x.id))), 1400);
    }

    // 효과음
    if (!sameHand && view.handInProgress) sfx.card(4);
    else if (view.history.length > prev.history.length) {
      const last = view.history[view.history.length - 1];
      if (last.kind === 'fold') sfx.fold();
      else if (last.kind === 'check') sfx.check();
      else if (last.allIn && last.kind !== 'call') sfx.allin();
      else sfx.chip(last.kind === 'call' ? 3 : 5);
    }
    if (sameHand && view.board.length > prev.board.length) {
      const k = view.board.length - prev.board.length;
      setTimeout(() => sfx.card(k), 350);
    }
    if (view.toAct === viewer && prev.toAct !== viewer) setTimeout(() => sfx.turn(), 200);
    if (sameHand && view.result && !prev.result) {
      const heroWon = view.result.pots.some((pot) => pot.winners.includes(viewer));
      setTimeout(() => (heroWon ? sfx.win() : sfx.chip(6)), 600);
    }
  }, [view, viewer, posOf]);

  // 단축키
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' && (e.target as HTMLInputElement).type !== 'range') return;
      if (tag === 'TEXTAREA') return;
      if (e.key === 'a' || e.key === 'A') setPanelOpen((v) => !v);
      if (e.key === 'h' || e.key === 'H') setModal(modal === 'review' ? null : 'review');
      if (e.key === 'Escape') setModal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, setModal]);

  const heroDesc = hero.hole.length === 2 ? describeHand(evaluate([...hero.hole, ...view.board])) : '';
  const pocket =
    hero.inHand && hero.hole.length === 2
      ? (() => {
          const stars = pocketStars(hero.hole[0], hero.hole[1]);
          return { stars, label: gradeLabel(handClass(hero.hole[0], hero.hole[1])), top: topPercent(stars) };
        })()
      : null;

  const analysisMsg = useMemo(() => {
    if (!analysisAllowed) return '이 방에서는 분석 패널이 꺼져 있습니다';
    if (hero.folded) return '다이했습니다. 다음 핸드를 기다리는 중';
    return undefined;
  }, [analysisAllowed, hero.folded]);

  return (
    <div className="app">
      <AnalysisPanel
        result={analysisAllowed ? result : null}
        loading={loading}
        open={panelOpen}
        onToggle={() => setPanelOpen((v) => !v)}
        message={analysisMsg}
        pocket={analysisAllowed ? pocket : null}
        onShowGrades={() => setModal('grades')}
        useRanges={useRanges}
        onToggleRanges={() => setUseRanges((v) => !v)}
        ranges={ranges?.map((r) => ({ ...r, name: view.players[r.seat].name })) ?? null}
      />
      <main className="stage-wrap">
        <div className="stage">
          <div className="blind-banner">
            {props.bannerPrefix}
            <span className="bb-label">블라인드</span>
            {formatChips(view.config.smallBlind)}/{formatChips(view.config.bigBlind)}
            {view.config.ante > 0 && <span className="bb-ante"> ({formatChips(view.config.ante)})</span>}
          </div>
          {props.bannerExtra && <div className="tour-info">{props.bannerExtra}</div>}
          {props.toast && (
            <div key={props.toast.id} className="toast">
              {props.toast.text}
            </div>
          )}
          <div className="table-rim">
            <div className="table-felt">
              <div className="felt-logo">HOLDEM</div>
            </div>
          </div>

          {(view.handInProgress || view.result) && (
            <div className="pot">
              <span className="chip-icon pot-icon">POT</span>
              {formatChips(view.handInProgress ? view.totalPot : view.result!.pots.reduce((s, p) => s + p.amount, 0))}
            </div>
          )}

          <div className="board">
            {view.board.map((c) => (
              <CardView key={c} card={c} size="lg" className="deal-in" />
            ))}
          </div>

          {view.players.map((p) => (
            <Seat
              key={p.id}
              game={view}
              player={p}
              pos={posOf(p.id)}
              isHero={p.id === viewer}
              eliminatedPlace={props.eliminatedPlace?.(p.id)}
            />
          ))}
          {view.handInProgress &&
            view.players.map((p) => (
              <BetChip
                key={`${p.id}-${p.streetBet}`}
                amount={p.streetBet}
                pos={toward(posOf(p.id), 0.42)}
                from={posOf(p.id)}
              />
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
                  <CardView key={`${view.handNumber}-${c}`} card={c} size="lg" className="deal-in" delay={0.15 + i * 0.25} />
                ))}
              </div>
              <div className="hero-hand">
                {heroDesc}
                {heroActive && result && showPanel && <span className="hero-eq">승률 {pct(result.win, 0)}</span>}
              </div>
              {pocket && (
                <button className="hero-grade" onClick={() => setModal('grades')} title="포켓 등급표 보기">
                  <Stars value={pocket.stars} />
                  <span className="grade-q">?</span>
                </button>
              )}
            </div>
          )}

          <ActionPanel game={view} heroSeat={viewer} onAction={onAction} reservation={reservation} onReserve={setReservation} />

          {props.overlay}
        </div>
        <nav className="bottom-bar">
          {props.bottomExtra}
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
          {analysisAllowed && (
            <button onClick={() => setPanelOpen((v) => !v)}>📊 분석 {panelOpen ? '끄기' : '켜기'} (A)</button>
          )}
          <span className="spacer" />
          <span className="hand-no">{props.statusLabel}</span>
          {props.onNewGame && <button onClick={props.onNewGame}>{props.newGameLabel ?? '↻ 새 게임'}</button>}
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
                {props.optionsContent}
              </>
            ) : (
              <HelpContent />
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

function HelpContent() {
  return (
    <>
      <h2>게임방법</h2>
      <table className="help-table">
        <tbody>
          <tr>
            <td>다이 (.)</td>
            <td>포기</td>
          </tr>
          <tr>
            <td>체크 (8) / 콜 (2)</td>
            <td>넘기기 / 앞 베팅 맞추기</td>
          </tr>
          <tr>
            <td>삥 (5)</td>
            <td>최소 베팅·레이즈</td>
          </tr>
          <tr>
            <td>따당 (7)</td>
            <td>앞 베팅의 2배</td>
          </tr>
          <tr>
            <td>쿼터 (4) / 하프 (1)</td>
            <td>콜한 뒤 팟의 1/4, 1/2 만큼 레이즈</td>
          </tr>
          <tr>
            <td>올인 (0)</td>
            <td>가진 칩 전부</td>
          </tr>
        </tbody>
      </table>
      <p>내 차례가 아닐 때 체크·콜·다이를 누르면 <b>예약</b>됩니다.</p>
      <p>
        <b>승률 분석 (A)</b>: 내 카드, 보드, 상대 액션만으로 계산합니다. 상대 1명이고 플랍 이후면 모든 경우를 대입한
        정확한 값, 그 외에는 시뮬레이션 값입니다. 족보 줄을 누르면 세부 족보가 펼쳐집니다.
      </p>
      <p>
        <b>복기 (H)</b>: 끝난 핸드에서 내 결정마다 그때의 승률과 필요 승률을 비교합니다.
      </p>
    </>
  );
}
