import { useEffect, useState } from 'react';
import type { Action } from '../engine/game';
import type { TableView } from '../engine/view';
import { formatChips } from './format';

export type Reservation = 'check' | 'call' | 'fold' | null;

interface Props {
  game: TableView;
  heroSeat: number;
  onAction: (a: Action) => void;
  reservation: Reservation;
  onReserve: (r: Reservation) => void;
}

interface Btn {
  key: string;
  label: string;
  shortcut: string;
  action: Action | null;
  reserve?: Reservation;
}

export function ActionPanel({ game, heroSeat, onAction, reservation, onReserve }: Props) {
  const hero = game.players[heroSeat];
  const myTurn = game.handInProgress && game.toAct === heroSeat;
  const active = game.handInProgress && hero.inHand && !hero.folded && !hero.allIn;
  const legal = myTurn ? game.legal : null;
  const presets = myTurn ? game.presets : null;
  const toCall = active ? Math.min(hero.stack, Math.max(0, game.currentBet - hero.streetBet)) : 0;
  const [slider, setSlider] = useState(0);

  useEffect(() => {
    if (myTurn && legal) setSlider(legal.minRaiseTo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myTurn, game.currentBet, game.street]);

  const raise = (to: number | null | undefined, label: string): Action | null =>
    myTurn && to != null ? { type: 'raise', to, label } : null;

  const buttons: Btn[] = [
    { key: 'ddadang', label: '따당', shortcut: '7', action: raise(presets?.ddadang, '따당') },
    { key: 'check', label: '체크', shortcut: '8', action: myTurn && legal?.canCheck ? { type: 'check' } : null, reserve: 'check' },
    { key: 'quarter', label: '쿼터', shortcut: '4', action: raise(presets?.quarter, '쿼터') },
    { key: 'bbing', label: '삥', shortcut: '5', action: raise(presets?.bbing, '삥') },
    { key: 'half', label: '하프', shortcut: '1', action: raise(presets?.half, '하프') },
    {
      key: 'call',
      label: toCall > 0 ? `콜 ${formatChips(toCall)}` : '콜',
      shortcut: '2',
      action: myTurn && legal?.canCall ? { type: 'call' } : null,
      reserve: 'call',
    },
    { key: 'allin', label: '올인', shortcut: '0', action: raise(presets?.allin, '올인') },
    { key: 'fold', label: '다이', shortcut: '.', action: myTurn ? { type: 'fold' } : null, reserve: 'fold' },
  ];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'range') return;
      const b = buttons.find((x) => x.shortcut === e.key || (e.key === 'Delete' && x.shortcut === '.'));
      if (!b) return;
      if (b.action) onAction(b.action);
      else if (active && !myTurn && b.reserve) onReserve(reservation === b.reserve ? null : b.reserve);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className={`action-panel ${myTurn ? 'my-turn' : ''}`}>
      {myTurn && legal?.canRaise && (
        <div className="raise-row">
          <input
            type="range"
            min={legal.minRaiseTo}
            max={legal.maxRaiseTo}
            step={game.config.smallBlind}
            value={slider}
            onChange={(e) => setSlider(Number(e.target.value))}
          />
          <button className="raise-btn" onClick={() => onAction({ type: 'raise', to: slider })}>
            {formatChips(slider)}
          </button>
        </div>
      )}
      <div className="action-grid">
        {buttons.map((b) => {
          const reservable = active && !myTurn && !!b.reserve;
          const reserved = reservable && reservation === b.reserve;
          const enabled = !!b.action || reservable;
          return (
            <button
              key={b.key}
              className={`act-btn act-${b.key} ${reserved ? 'reserved' : ''}`}
              disabled={!enabled}
              onClick={() => {
                if (b.action) onAction(b.action);
                else if (reservable) onReserve(reserved ? null : b.reserve!);
              }}
            >
              {reservable && <span className={`reserve-box ${reserved ? 'on' : ''}`} />}
              <span className="act-label">{b.label}</span>
              <span className="act-key">{b.shortcut}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
