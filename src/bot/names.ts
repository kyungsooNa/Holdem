import type { BotStyle } from './bot';

/** 봇 이름과 성향 (로컬/온라인 공용) */
export const BOTS: { name: string; style: BotStyle }[] = [
  { name: '블러퍼', style: { aggression: 0.85, looseness: 0.6 } },
  { name: '타이트', style: { aggression: 0.3, looseness: 0.1 } },
  { name: '콜스테이션', style: { aggression: 0.15, looseness: 0.95 } },
  { name: '올인러', style: { aggression: 0.95, looseness: 0.4 } },
  { name: '조용한늑대', style: { aggression: 0.55, looseness: 0.35 } },
  { name: '포커왕', style: { aggression: 0.6, looseness: 0.5 } },
];
