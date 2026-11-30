import { useMemo, useState } from 'react';
import { HandRecord, reviewHand, boardAtStreet } from '../analysis/review';
import type { ActionRecord } from '../engine/game';
import { CardChip } from './CardView';
import { formatChips, pct } from './format';

const STREETS: ActionRecord['street'][] = ['preflop', 'flop', 'turn', 'river'];
const STREET_KO = { preflop: '프리플랍', flop: '플랍', turn: '턴', river: '리버' } as const;
const VERDICT = { good: '✓', bad: '✗', neutral: '△' } as const;

export function ReviewModal({ records }: { records: HandRecord[] }) {
  const [sel, setSel] = useState(0);
  const rec = records[sel];
  const reviews = useMemo(() => (rec ? reviewHand(rec) : []), [rec]);

  if (!rec) return <p className="muted">아직 끝난 핸드가 없습니다. 한 핸드를 마치면 여기서 복기할 수 있습니다.</p>;

  const hero = rec.players[rec.heroSeat];
  const byIndex = new Map(reviews.map((r) => [r.index, r]));
  const good = reviews.filter((r) => r.verdict === 'good').length;
  const bad = reviews.filter((r) => r.verdict === 'bad').length;

  return (
    <div className="review">
      <ul className="review-list">
        {records.map((r, i) => {
          const net = r.result.net[r.heroSeat] ?? 0;
          const h = r.players[r.heroSeat];
          return (
            <li key={r.handNumber}>
              <button className={i === sel ? 'active' : ''} onClick={() => setSel(i)}>
                <span className="rl-no">#{r.handNumber}</span>
                <span className="rl-cards">
                  {h.hole.map((c) => (
                    <CardChip key={c} card={c} />
                  ))}
                </span>
                <span className={`rl-net ${net > 0 ? 'plus' : net < 0 ? 'minus' : ''}`}>
                  {net > 0 ? '+' : ''}
                  {formatChips(net)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="review-detail">
        <div className="rd-summary">
          내 결정 {reviews.length}번 · <span className="v-good">좋음 {good}</span> ·{' '}
          <span className="v-bad">아쉬움 {bad}</span>
          <span className="muted"> · {rec.allCardsKnown ? '모든 카드 공개' : '쇼다운에서 공개된 카드만'}</span>
        </div>

        <table className="rd-players">
          <tbody>
            {rec.players
              .filter((pl) => pl.inHand)
              .map((pl) => {
                const net = rec.result.net[pl.id] ?? 0;
                return (
                  <tr key={pl.id} className={pl.id === rec.heroSeat ? 'me' : ''}>
                    <td>
                      {pl.name}
                      {pl.id === rec.button && <span className="rd-d">D</span>}
                    </td>
                    <td>
                      {pl.hole.length ? pl.hole.map((c) => <CardChip key={c} card={c} />) : <span className="muted">?</span>}
                    </td>
                    <td className="muted">{rec.result.handDesc[pl.id] ?? ''}</td>
                    <td className={`num ${net > 0 ? 'plus' : net < 0 ? 'minus' : ''}`}>
                      {net > 0 ? '+' : ''}
                      {formatChips(net)}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>

        {STREETS.map((st) => {
          const actions = rec.history.map((a, i) => ({ a, i })).filter(({ a }) => a.street === st);
          if (actions.length === 0) return null;
          const board = boardAtStreet(rec.board, st);
          return (
            <section key={st} className="rd-street">
              <h4>
                {STREET_KO[st]}
                <span className="rd-board">
                  {board.map((c) => (
                    <CardChip key={c} card={c} />
                  ))}
                </span>
              </h4>
              <ol>
                {actions.map(({ a, i }) => {
                  const rv = byIndex.get(i);
                  const name = rec.players[a.seat].name;
                  return (
                    <li key={i} className={rv ? `hero v-${rv.verdict}` : ''}>
                      <div className="rd-action">
                        <b>{name}</b> {a.label}
                        {a.paid > 0 && <span className="muted"> {formatChips(a.paid)}</span>}
                      </div>
                      {rv && (
                        <div className="rd-review">
                          <span className="rd-mark">{VERDICT[rv.verdict]}</span>
                          <div>
                            <div className="rd-nums">
                              그때 추정 승률 <b>{pct(rv.estimated, 0)}</b>
                              {rv.toCall > 0 && <> · 필요 승률 {pct(rv.potOdds, 0)}</>}
                              {rv.actual !== null && (
                                <>
                                  {' · '}실제 상대 패 기준 <b>{pct(rv.actual, 0)}</b>
                                </>
                              )}
                            </div>
                            <div className="rd-note">{rv.note}</div>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}

        <p className="muted rd-foot">
          {hero.name}의 결정만 평가합니다. 추정 승률은 그 시점에 알 수 있던 정보(내 패, 보드, 상대 액션)로 계산했고,
          실제 승률은 상대 패를 다 알았을 때의 결과론적인 값입니다. 필요 승률 = 콜 금액 ÷ (팟 + 콜 금액).
        </p>
      </div>
    </div>
  );
}
