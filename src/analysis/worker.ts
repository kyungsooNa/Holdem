/// <reference lib="webworker" />
import { analyze, AnalysisInput } from './equity';

self.onmessage = (e: MessageEvent<{ id: number; input: AnalysisInput }>) => {
  const { id, input } = e.data;
  const result = analyze(input);
  (self as unknown as Worker).postMessage({ id, result });
};
