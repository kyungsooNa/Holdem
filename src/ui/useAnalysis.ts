import { useEffect, useRef, useState } from 'react';
import type { AnalysisResult } from '../analysis/equity';
import type { Card } from '../engine/cards';

/** Web Worker 에서 확률 분석을 돌리고 최신 결과만 반환 */
export function useAnalysis(hero: Card[] | null, board: Card[], opponents: number, enabled: boolean) {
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

  const key = hero ? `${hero.join(',')}|${board.join(',')}|${opponents}` : '';
  useEffect(() => {
    if (!enabled || !hero || opponents < 1) {
      reqId.current++;
      setResult(null);
      setLoading(false);
      return;
    }
    const id = ++reqId.current;
    setLoading(true);
    workerRef.current?.postMessage({ id, input: { hero, board, opponents, iterations: 30000 } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  return { result, loading };
}
