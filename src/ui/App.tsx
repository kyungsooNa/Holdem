import { useState } from 'react';
import type { ClientMsg } from '../net/protocol';
import { DEFAULT_SETTINGS, MAX_NAME } from '../net/protocol';
import { loadSession } from '../net/useOnline';
import { formatChips } from './format';
import { LocalGame, LocalMode, START_STACK } from './LocalGame';
import { OnlineGame } from './OnlineGame';
import { unlockAudio } from './sound';

type Screen = { kind: 'start' } | { kind: 'local'; mode: LocalMode } | { kind: 'online'; first: ClientMsg; key: number };

const NAME_KEY = 'holdem.name';
const readName = () => {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
};
const writeName = (n: string) => {
  try {
    localStorage.setItem(NAME_KEY, n);
  } catch {
    /* 무시 */
  }
};

const roomFromUrl = () => {
  try {
    return (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  } catch {
    return '';
  }
};

const BLIND_PRESETS = [
  { label: '500만/1000만', sb: 5_000_000, bb: 10_000_000 },
  { label: '1000만/2000만', sb: 10_000_000, bb: 20_000_000 },
  { label: '5000만/1억', sb: 50_000_000, bb: 100_000_000 },
];

export function App() {
  const [screen, setScreen] = useState<Screen>({ kind: 'start' });
  const [tab, setTab] = useState<'solo' | 'online'>(roomFromUrl() ? 'online' : 'solo');
  const [name, setName] = useState(readName);
  const [code, setCode] = useState(roomFromUrl);
  const [blind, setBlind] = useState(1);
  const [seats, setSeats] = useState(6);
  const [analysis, setAnalysis] = useState(true);
  const [turnSeconds, setTurnSeconds] = useState(30);
  const saved = loadSession();

  const goOnline = (first: ClientMsg) => {
    unlockAudio();
    writeName(name.trim());
    setScreen({ kind: 'online', first, key: Date.now() });
  };
  const exit = () => {
    try {
      history.replaceState(null, '', location.pathname);
    } catch {
      /* 무시 */
    }
    setScreen({ kind: 'start' });
  };

  if (screen.kind === 'local') return <LocalGame initialMode={screen.mode} initialCount={6} onExit={exit} />;
  if (screen.kind === 'online') return <OnlineGame key={screen.key} first={screen.first} onExit={exit} />;

  const nm = name.trim();
  return (
    <div className="center-screen">
      <div className="overlay-box start-box">
        <h1 className="title">HOLDEM</h1>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'solo'} className={tab === 'solo' ? 'on' : ''} onClick={() => setTab('solo')}>
            혼자 하기
          </button>
          <button
            role="tab"
            aria-selected={tab === 'online'}
            className={tab === 'online' ? 'on' : ''}
            onClick={() => setTab('online')}
          >
            온라인
          </button>
        </div>

        {tab === 'solo' ? (
          <>
            <p className="muted">봇 5명과 노리밋 텍사스 홀덤 · 시작 칩 {formatChips(START_STACK)}</p>
            <div className="start-modes">
              <button
                className="primary"
                onClick={() => {
                  unlockAudio();
                  setScreen({ kind: 'local', mode: 'cash' });
                }}
              >
                캐시 게임
                <small>블라인드 고정 · 리바이 가능</small>
              </button>
              <button
                className="primary alt"
                onClick={() => {
                  unlockAudio();
                  setScreen({ kind: 'local', mode: 'tournament' });
                }}
              >
                토너먼트
                <small>블라인드 상승 · 마지막 1명까지</small>
              </button>
            </div>
          </>
        ) : (
          <div className="online-form">
            <label>
              내 이름
              <input value={name} maxLength={MAX_NAME} placeholder="닉네임" onChange={(e) => setName(e.target.value)} />
            </label>

            {saved && (
              <button
                className="primary alt"
                onClick={() => goOnline({ t: 'join', code: saved.code, name: saved.name, token: saved.token })}
              >
                이전 방 {saved.code} 으로 돌아가기
              </button>
            )}

            <fieldset>
              <legend>코드로 입장</legend>
              <div className="row">
                <input
                  value={code}
                  maxLength={4}
                  placeholder="ABCD"
                  className="code-input"
                  aria-label="방 코드"
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
                />
                <button className="primary" disabled={!nm || code.length !== 4} onClick={() => goOnline({ t: 'join', code, name: nm })}>
                  입장
                </button>
              </div>
            </fieldset>

            <fieldset>
              <legend>방 만들기</legend>
              <label>
                블라인드
                <select value={blind} onChange={(e) => setBlind(Number(e.target.value))}>
                  {BLIND_PRESETS.map((b, i) => (
                    <option key={b.label} value={i}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                최대 인원
                <select value={seats} onChange={(e) => setSeats(Number(e.target.value))}>
                  {[2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n} value={n}>
                      {n}명
                    </option>
                  ))}
                </select>
              </label>
              <label>
                제한 시간
                <select value={turnSeconds} onChange={(e) => setTurnSeconds(Number(e.target.value))}>
                  {[15, 30, 60].map((n) => (
                    <option key={n} value={n}>
                      {n}초
                    </option>
                  ))}
                </select>
              </label>
              <label>
                승률 분석 패널 허용
                <input type="checkbox" checked={analysis} onChange={(e) => setAnalysis(e.target.checked)} />
              </label>
              <button
                className="primary"
                disabled={!nm}
                onClick={() =>
                  goOnline({
                    t: 'create',
                    name: nm,
                    settings: {
                      smallBlind: BLIND_PRESETS[blind].sb,
                      bigBlind: BLIND_PRESETS[blind].bb,
                      startStack: DEFAULT_SETTINGS.startStack,
                      maxSeats: seats,
                      analysis,
                      turnSeconds,
                    },
                  })
                }
              >
                방 만들기
              </button>
            </fieldset>
            <p className="muted small">
              방을 만들면 4자리 코드가 생깁니다. 친구에게 코드나 초대 링크를 보내세요. 빈 자리는 봇으로 채울 수 있습니다.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
