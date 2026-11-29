import { Card, rankLabel, rankOf, suitOf, SUIT_SYMBOLS } from '../engine/cards';

interface Props {
  card?: Card;
  hidden?: boolean;
  size?: 'sm' | 'md' | 'lg';
  dim?: boolean;
  highlight?: boolean;
  className?: string;
  /** 등장 애니메이션 지연 (초) */
  delay?: number;
}

export function CardView({ card, hidden, size = 'md', dim, highlight, className = '', delay }: Props) {
  const style = delay !== undefined ? { animationDelay: `${delay}s` } : undefined;
  if (hidden || card === undefined) {
    return <div className={`card card-${size} card-back ${className}`} style={style} />;
  }
  const suit = suitOf(card);
  const red = suit === 1 || suit === 2;
  return (
    <div
      className={`card card-${size} ${red ? 'red' : 'black'} ${dim ? 'dim' : ''} ${highlight ? 'hl' : ''} ${className}`}
      style={style}
    >
      <span className="card-rank">{rankLabel(rankOf(card))}</span>
      <span className="card-suit-small">{SUIT_SYMBOLS[suit]}</span>
      <span className="card-suit">{SUIT_SYMBOLS[suit]}</span>
    </div>
  );
}

/** 텍스트 안에 쓰는 작은 카드 표기 (예: 9♥) */
export function CardChip({ card }: { card: Card }) {
  const suit = suitOf(card);
  const red = suit === 1 || suit === 2;
  return (
    <span className={`card-chip ${red ? 'red' : 'black'}`}>
      {rankLabel(rankOf(card))}
      {SUIT_SYMBOLS[suit]}
    </span>
  );
}
