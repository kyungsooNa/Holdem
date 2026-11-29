import { POCKET_GRADES } from '../engine/pocketGrade';
import { Stars } from './Stars';

/** 홀덤 포켓 등급표. current 는 내 핸드의 등급표 표기 (예: "AK", "87s") */
export function GradeTable({ current, currentStars }: { current?: string; currentStars?: number }) {
  return (
    <div className="grade-table">
      <p className="muted">s = 두 장 같은 무늬, 표기 없음 = 다른 무늬, T = 10. 별이 많을수록 강한 스타팅 핸드입니다.</p>
      {[...POCKET_GRADES, { stars: 1, hands: [] as string[] }].map((g) => (
        <div key={g.stars} className={`grade-row ${currentStars === g.stars ? 'current' : ''}`}>
          <Stars value={g.stars} />
          <span className="grade-hands">
            {g.hands.length === 0
              ? '그 외'
              : g.hands.map((h) => (
                  <span key={h} className={h === current ? 'me' : ''}>
                    {h}
                  </span>
                ))}
          </span>
        </div>
      ))}
    </div>
  );
}
