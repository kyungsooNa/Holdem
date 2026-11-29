/**
 * 효과음: WebAudio 로 합성 (외부 음원 파일 없음).
 * 브라우저 정책상 첫 사용자 클릭 이후에 소리가 난다.
 */
let ctx: AudioContext | null = null;
let muted = (() => {
  try {
    return localStorage.getItem('holdem.muted') === '1';
  } catch {
    return false;
  }
})();

export const isMuted = () => muted;

export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem('holdem.muted', m ? '1' : '0');
  } catch {
    /* 저장 불가 환경은 무시 */
  }
}

/** 사용자 클릭 시 호출해서 오디오 잠금 해제 */
export function unlockAudio() {
  try {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
}

function ac(): AudioContext | null {
  if (muted || !ctx || ctx.state !== 'running') return null;
  return ctx;
}

function noiseBuffer(c: AudioContext, seconds: number) {
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function noise(c: AudioContext, at: number, dur: number, freq: number, q: number, gain: number, sweepTo?: number) {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, dur);
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.setValueAtTime(freq, at);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, at + dur);
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  src.connect(f).connect(g).connect(c.destination);
  src.start(at);
  src.stop(at + dur);
}

function tone(c: AudioContext, at: number, dur: number, freq: number, type: OscillatorType, gain: number) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(c.destination);
  o.start(at);
  o.stop(at + dur + 0.02);
}

export const sfx = {
  /** 칩 놓는 소리 */
  chip(count = 3) {
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    for (let i = 0; i < count; i++) {
      noise(c, t + i * 0.045 + Math.random() * 0.015, 0.05, 3800 + Math.random() * 1500, 6, 0.35);
      tone(c, t + i * 0.045, 0.04, 5200 + Math.random() * 600, 'sine', 0.04);
    }
  },
  /** 카드 미끄러지는 소리 */
  card(count = 1) {
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    for (let i = 0; i < count; i++) noise(c, t + i * 0.09, 0.09, 2500, 1.2, 0.25, 900);
  },
  /** 체크: 테이블 두드리는 소리 두 번 */
  check() {
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    for (const d of [0, 0.11]) {
      tone(c, t + d, 0.08, 140, 'sine', 0.5);
      noise(c, t + d, 0.04, 600, 2, 0.25);
    }
  },
  fold() {
    const c = ac();
    if (!c) return;
    noise(c, c.currentTime, 0.18, 1200, 0.8, 0.18, 400);
  },
  allin() {
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    tone(c, t, 0.5, 98, 'sawtooth', 0.12);
    tone(c, t, 0.5, 147, 'triangle', 0.15);
    this.chip(7);
  },
  /** 내 차례 알림 */
  turn() {
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    tone(c, t, 0.25, 880, 'sine', 0.12);
    tone(c, t + 0.12, 0.3, 1320, 'sine', 0.1);
  },
  /** 승리 */
  win() {
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(c, t + i * 0.09, 0.35, f, 'triangle', 0.16));
    this.chip(6);
  },
};
