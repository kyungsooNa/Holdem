import { useCallback, useEffect, useRef, useState } from 'react';
import type { TableView } from '../engine/view';
import type { ChatLine, ClientMsg, RoomInfo, ServerMsg } from './protocol';

const STORE_KEY = 'holdem.online';

export interface SavedSession {
  code: string;
  token: string;
  name: string;
}

export function loadSession(): SavedSession | null {
  try {
    const v = localStorage.getItem(STORE_KEY);
    return v ? (JSON.parse(v) as SavedSession) : null;
  } catch {
    return null;
  }
}

function saveSession(s: SavedSession | null) {
  try {
    if (s) localStorage.setItem(STORE_KEY, JSON.stringify(s));
    else localStorage.removeItem(STORE_KEY);
  } catch {
    /* 저장 불가 환경 */
  }
}

export const wsUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

export type ConnStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

/**
 * 게임 서버 연결. 끊기면 자동으로 다시 연결하고 저장된 토큰으로 같은 자리에 재입장한다.
 * @param first 처음 연결되면 보낼 메시지 (방 만들기 / 입장)
 */
export function useOnline(first: ClientMsg) {
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [view, setView] = useState<TableView | null>(null);
  const [seat, setSeat] = useState<number | null>(null);
  const [error, setError] = useState<{ id: number; message: string } | null>(null);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [left, setLeft] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const sessionRef = useRef<SavedSession | null>(null);
  const closedByUs = useRef(false);

  useEffect(() => {
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      const ws = new WebSocket(wsUrl());
      wsRef.current = ws;
      ws.onopen = () => {
        retry = 0;
        setStatus('open');
        const s = sessionRef.current;
        // 재접속이면 토큰으로 같은 자리에
        ws.send(JSON.stringify(s ? { t: 'join', code: s.code, name: s.name, token: s.token } : first));
      };
      ws.onmessage = (e) => {
        let msg: ServerMsg;
        try {
          msg = JSON.parse(String(e.data));
        } catch {
          return;
        }
        switch (msg.t) {
          case 'welcome': {
            const name = first.t === 'create' || first.t === 'join' ? first.name : '';
            sessionRef.current = { code: msg.code, token: msg.token, name: sessionRef.current?.name ?? name };
            saveSession(sessionRef.current);
            setSeat(msg.seat);
            break;
          }
          case 'state':
            setRoom(msg.room);
            setView(msg.view);
            break;
          case 'chat':
            setChat((c) => [...c, msg.line].slice(-30));
            break;
          case 'error':
            setError({ id: Date.now() + Math.random(), message: msg.message });
            // 저장된 방이 사라졌으면 세션 삭제
            if (msg.message.includes('찾을 수 없')) saveSession(null);
            break;
          case 'left':
            closedByUs.current = true;
            setLeft(true);
            ws.close();
            break;
        }
      };
      ws.onclose = () => {
        if (closedByUs.current) {
          setStatus('closed');
          return;
        }
        setStatus('reconnecting');
        retry++;
        timer = setTimeout(connect, Math.min(8000, 500 * 2 ** Math.min(retry, 4)));
      };
    };
    connect();
    return () => {
      closedByUs.current = true;
      if (timer) clearTimeout(timer);
      wsRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = useCallback((m: ClientMsg) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
  }, []);

  const leave = useCallback(() => {
    saveSession(null);
    send({ t: 'leave' });
  }, [send]);

  return { status, room, view, seat, error, chat, left, send, leave };
}
