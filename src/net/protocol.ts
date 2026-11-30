import type { Action } from '../engine/game';
import type { TableView } from '../engine/view';

/** 온라인 방 설정 */
export interface RoomSettings {
  smallBlind: number;
  bigBlind: number;
  startStack: number;
  /** 최대 좌석 수 (2~7) */
  maxSeats: number;
  /** 승률 분석 패널 허용 */
  analysis: boolean;
  /** 한 액션 제한 시간 (초) */
  turnSeconds: number;
}

export const DEFAULT_SETTINGS: RoomSettings = {
  smallBlind: 10_000_000,
  bigBlind: 20_000_000,
  startStack: 1_000_000_000,
  maxSeats: 6,
  analysis: true,
  turnSeconds: 30,
};

export interface SeatInfo {
  seat: number;
  name: string;
  kind: 'empty' | 'human' | 'bot';
  connected: boolean;
}

export interface RoomInfo {
  code: string;
  hostSeat: number;
  settings: RoomSettings;
  started: boolean;
  seats: SeatInfo[];
  /** 현재 차례의 제한 시간 (epoch ms) */
  turnDeadline: number | null;
}

export type ClientMsg =
  | { t: 'create'; name: string; settings?: Partial<RoomSettings> }
  | { t: 'join'; code: string; name: string; token?: string }
  | { t: 'start' }
  | { t: 'act'; action: Action }
  | { t: 'addBot' }
  | { t: 'removeBot'; seat: number }
  | { t: 'rebuy' }
  | { t: 'leave' }
  | { t: 'chat'; text: string };

export interface ChatLine {
  id: number;
  seat: number;
  name: string;
  text: string;
}

export type ServerMsg =
  | { t: 'welcome'; code: string; seat: number; token: string }
  | { t: 'state'; room: RoomInfo; view: TableView }
  | { t: 'chat'; line: ChatLine }
  | { t: 'error'; message: string }
  | { t: 'left' };

export const MAX_NAME = 12;
export const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
