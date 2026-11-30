import type { PlayerView, TableView } from '../engine/view';
import { CardView } from './CardView';
import { formatChips } from './format';

export interface Pos {
  x: number;
  y: number;
}

const AVATAR_COLORS = ['#3d6ea8', '#a8573d', '#4f8a4a', '#8a4a86', '#a8913d', '#3d9aa8', '#a83d5e', '#6a6a6a'];

interface Props {
  game: TableView;
  player: PlayerView;
  pos: Pos;
  isHero: boolean;
  /** 토너먼트에서 탈락한 순위 */
  eliminatedPlace?: number;
}

export function Seat({ game, player: p, pos, isHero, eliminatedPlace }: Props) {
  if (p.empty) {
    return (
      <div className="seat empty" style={{ left: `${pos.x}%`, top: `${pos.y}%` }}>
        <div className="avatar avatar-empty">+</div>
        <div className="seat-name">빈 자리</div>
      </div>
    );
  }
  const revealed = p.hole.length > 0;
  const res = game.result;
  const net = res?.net[p.id];
  const isWinner = !!res && res.pots.some((pot) => pot.winners.includes(p.id));
  const acting = game.toAct === p.id;
  const isButton = game.button === p.id;
  const badge = p.inHand && game.handInProgress ? (game.sbSeat === p.id ? 'SB' : game.bbSeat === p.id ? 'BB' : null) : null;
  const showCards = p.inHand && p.holeCount > 0 && !(isHero && game.handInProgress && !p.folded);
  const bubble = p.lastAction && !res ? p.lastAction : null;
  const handDesc = res?.handDesc[p.id];

  return (
    <div
      className={`seat ${acting ? 'acting' : ''} ${p.folded ? 'folded' : ''} ${!p.inHand ? 'out' : ''} ${isHero ? 'hero' : ''} ${p.connected === false ? 'offline' : ''}`}
      style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
    >
      {showCards && !p.folded && !isHero && (
        <div className="seat-cards">
          {Array.from({ length: p.holeCount }, (_, i) => p.hole[i]).map((c, i) => (
            <CardView
              key={`${game.handNumber}-${i}-${revealed}`}
              card={c}
              hidden={!revealed}
              size="sm"
              className={revealed ? 'flip-in' : 'deal-in'}
              delay={revealed ? 0 : (p.id * 0.06 + i * 0.25) % 0.9}
            />
          ))}
        </div>
      )}
      <div className="avatar" style={{ background: AVATAR_COLORS[p.id % AVATAR_COLORS.length] }}>
        {isHero ? '나' : p.name.slice(0, 1)}
        {acting && <span className="acting-ring" />}
      </div>
      {isButton && <span className="dealer-btn">D</span>}
      {badge && <span className={`blind-badge ${badge.toLowerCase()}`}>{badge}</span>}
      {bubble && <span className={`action-bubble act-${bubble}`}>{bubble}</span>}
      {isWinner && <span className="winner-tag">WINNER</span>}
      {net !== undefined && net !== 0 && (
        <span className={`net-badge ${net > 0 ? 'plus' : 'minus'}`}>
          {net > 0 ? '+' : ''}
          {formatChips(net)}
        </span>
      )}
      <div className="seat-name">
        {p.isBot && <span className="bot-tag">BOT</span>}
        {p.name}
        {p.connected === false && <span className="offline-tag">끊김</span>}
      </div>
      <div className="seat-stack">
        {eliminatedPlace ? `탈락 · ${eliminatedPlace}위` : p.allIn && game.handInProgress ? '올인' : formatChips(p.stack)}
      </div>
      {handDesc && !p.folded && <div className="seat-hand">{handDesc}</div>}
    </div>
  );
}

/** 좌석 앞 베팅 칩 */
export function BetChip({ amount, pos, from }: { amount: number; pos: Pos; from: Pos }) {
  if (amount <= 0) return null;
  return (
    <div
      className="bet-chip"
      style={
        {
          left: `${pos.x}%`,
          top: `${pos.y}%`,
          '--x1': `${from.x}%`,
          '--y1': `${from.y}%`,
          '--x2': `${pos.x}%`,
          '--y2': `${pos.y}%`,
        } as React.CSSProperties
      }
    >
      <span className="chip-icon" />
      {formatChips(amount)}
    </div>
  );
}
