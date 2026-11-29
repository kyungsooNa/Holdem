import { useEffect, useMemo, useRef, useState } from 'react';
import type { AnalysisResult } from '../analysis/equity';
import { estimateRanges, RangeSummary } from '../analysis/range';
import type { Card } from '../engine/cards';
import type { ActionRecord } from '../engine/game';

interface Params {
  hero: Card[] | null;
  board: Card[];
  /** 남아 있는 상대 좌석 */
  opponents: number[];
  history: ActionRecord[];
  bigBlind: number;
  /** 상대 액션을 범위에 반영할지 */
  useRanges: boolean;
  enabled: boolean;
}

/** Web Worker 에서 확률 분석을 돌리고 최신 결과만 반환 */
export function useAnalysis({ hero, board, opponents, history, bigBlind, useRanges, enabled }: Params) {
  const workerRef = useRef<Worker | null>(null);
  const reqId = useRef(0);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const w = new Worker(new URL('../analysis/worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ id: number; result: AnalysisResult }>) => {
      if (e.data.id === reqId.current) {
        setResult(e.data.result);
        setLoading(false);
      }
    };
    workerRef.current = w;
    return () => w.terminate();
  }, []);

  const key = hero ? `${hero.join(',')}|${board.join(',')}|${opponents.join(',')}|${history.length}` : '';

  const ranges: RangeSummary[] | null = useMemo(
    () => (hero && enabled ? estimateRanges(history, board, opponents, bigBlind, hero) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, enabled],
  );

  useEffect(() => {
    if (!enabled || !hero || opponents.length < 1) {
      reqId.current++;
      setResult(null);
      setLoading(false);
      return;
    }
    const id = ++reqId.current;
    setLoading(true);
    workerRef.current?.postMessage({
      id,
      input: {
        hero,
        board,
        opponents: opponents.length,
        iterations: 30000,
        ranges: useRanges && ranges ? ranges.map((r) => r.weights) : undefined,
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, useRanges]);

  return { result, loading, ranges };
}
