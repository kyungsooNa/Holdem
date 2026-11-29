import { useState } from 'react';
import type { AnalysisResult, CategoryStat } from '../analysis/equity';
import type { RangeSummary } from '../analysis/range';
import { CardChip } from './CardView';
import { pct } from './format';
import { Stars } from './Stars';

interface Props {
  result: AnalysisResult | null;
  loading: boolean;
  open: boolean;
  onToggle: () => void;
  message?: string;
  pocket: { stars: number; label: string; top: number } | null;
  onShowGrades: () => void;
  useRanges: boolean;
  onToggleRanges: () => void;
  ranges: (RangeSummary & { name: string })[] | null;
}

function CategoryList({ groups, empty }: { groups: CategoryStat[]; empty: string }) {
  const [expanded, setExpanded] = useState<number | null>(null);
  if (groups.length === 0) return <div className="ap-empty">{empty}</div>;
  return (
    <ul className="ap-cats">
      {groups.map((g) => (
        <li key={g.category}>
          <button className="ap-cat" onClick={() => setExpanded(expanded === g.category ? null : g.category)}>
            <span className="ap-cat-name">{g.name}</span>
            <span className="ap-cat-bar">
              <span style={{ width: `${Math.min(100, g.prob * 400)}%` }} />
            </span>
            <span className="ap-cat-prob">{pct(g.prob)}</span>
            <span className="ap-caret">{expanded === g.category ? '▾' : '▸'}</span>
          </button>
          {expanded === g.category && (
            <div className="ap-hands">
              {g.hands.map((h) => (
                <span key={h.label} className="ap-hand">
                  <b>{h.label}</b> {pct(h.prob, 2)}
                </span>
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function AnalysisPanel({
  result,
  loading,
  open,
  onToggle,
  message,
  pocket,
  onShowGrades,
  useRanges,
  onToggleRanges,
  ranges,
}: Props) {
  return (
    <aside className={`analysis ${open ? 'open' : 'closed'}`}>
      <div className="ap-header">
        <span className="ap-title">승률 분석</span>
        {loading && <span className="ap-loading">계산 중…</span>}
        <button className="ap-toggle" onClick={onToggle} title="분석 패널 (A)">
          {open ? '◀' : '▶'}
        </button>
      </div>
      {open && (
        <div className="ap-body">
          {!result ? (
            <div className="ap-empty">{message ?? '핸드가 시작되면 표시됩니다'}</div>
          ) : (
            <>
              <section>
                <div className="ap-hero-hand">
                  {result.heroHand}
                  <span className="ap-sub">
                    vs 상대 {result.opponents}명 · {result.exact ? '정확 계산' : `시뮬레이션 ${result.samples.toLocaleString()}회`}
                    {result.rangeAware ? ' · 액션 반영' : ''}
                  </span>
                </div>
                <div className="ap-wtl">
                  <span className="w" style={{ flexGrow: result.win }} />
                  <span className="t" style={{ flexGrow: result.tie }} />
                  <span className="l" style={{ flexGrow: result.lose }} />
                </div>
                <div className="ap-wtl-legend">
                  <span className="w">승 {pct(result.win)}</span>
                  <span className="t">무 {pct(result.tie)}</span>
                  <span className="l">패 {pct(result.lose)}</span>
                </div>
              </section>

              <section>
                <label className="ap-switch">
                  <input type="checkbox" checked={useRanges} onChange={onToggleRanges} />
                  <span className="ap-switch-ui" />
                  상대 액션 반영
                  <span className="ap-sub">{useRanges ? '베팅한 상대는 강한 패 쪽에 가중치' : '모든 패를 같은 확률로 가정'}</span>
                </label>
                {useRanges && ranges && ranges.length > 0 && (
                  <ul className="ap-ranges">
                    {ranges.map((r) => (
                      <li key={r.seat}>
                        <span className="ap-range-name">{r.name}</span>
                        <span className="ap-range-bar">
                          <span style={{ width: `${r.width * 100}%` }} />
                        </span>
                        <span className="ap-range-w">{pct(r.width, 0)}</span>
                        {r.actions.length > 0 && <span className="ap-range-acts">{r.actions.join(' → ')}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {pocket && (
                <section>
                  <h4>포켓 등급</h4>
                  <button className="ap-grade" onClick={onShowGrades} title="등급표 보기">
                    <b>{pocket.label}</b>
                    <Stars value={pocket.stars} />
                    <span className="ap-sub">{pocket.stars > 1 ? `상위 ${pct(pocket.top, 0)}` : '하위 등급'} ▸</span>
                  </button>
                </section>
              )}

              {result.outs && (
                <section>
                  <h4>
                    아웃츠 {result.outs.cards.length}장
                    <span className="ap-sub">
                      다음 카드 {pct(result.outs.nextCard)}
                      {result.outs.byRiver !== null && ` · 리버까지 ${pct(result.outs.byRiver)}`}
                    </span>
                  </h4>
                  {result.outs.byCategory.length === 0 ? (
                    <div className="ap-empty">족보를 올려주는 카드 없음</div>
                  ) : (
                    result.outs.byCategory.map((g) => (
                      <div key={g.name} className="ap-outs-row">
                        <span className="ap-outs-name">
                          {g.name} {g.cards.length}
                        </span>
                        <span className="ap-outs-cards">
                          {g.cards.map((c) => (
                            <CardChip key={c} card={c} />
                          ))}
                        </span>
                      </div>
                    ))
                  )}
                </section>
              )}

              {result.beatingNow && (
                <section>
                  <h4>
                    지금 나를 이기는 패
                    <span className="ap-sub">
                      상대 1명당 {pct(result.beatingNow.prob)}
                      {result.opponents > 1 && ` · ${result.opponents}명 중 누군가 ≈${pct(result.beatingNow.anyOpponent)}`}
                    </span>
                  </h4>
                  <CategoryList groups={result.beatingNow.groups} empty="현재 넛 — 나를 이기는 패 없음" />
                </section>
              )}

              <section>
                <h4>
                  최종적으로 질 수 있는 경우
                  <span className="ap-sub">상대가 완성하는 족보별 · 합계 {pct(result.lose)}</span>
                </h4>
                <CategoryList groups={result.lossByCategory} empty="지는 경우 없음" />
              </section>

              {result.topThreats.length > 0 && (
                <section>
                  <h4>
                    가장 위험한 상대 패
                    <span className="ap-sub">그 패를 들고 있어서 내가 질 확률</span>
                  </h4>
                  <div className="ap-hands">
                    {result.topThreats.map((h) => (
                      <span key={h.label} className="ap-hand">
                        <b>{h.label}</b> {pct(h.prob, 2)}
                      </span>
                    ))}
                  </div>
                </section>
              )}
              <p className="ap-note">
                {result.rangeAware
                  ? '상대 범위 막대: 상대가 지금까지의 액션으로 들고 있을 법한 패의 폭(100% = 아무 패나). 추정치이므로 블러프 가능성도 일부 남겨 둡니다.'
                  : '상대가 아무 패나 같은 확률로 들고 있다고 가정한 값입니다.'}
              </p>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
