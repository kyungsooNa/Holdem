/** 0.5 단위 별점 (예: 3.5 → ★★★½☆) */
export function Stars({ value, className = '' }: { value: number; className?: string }) {
  return (
    <span className={`stars ${className}`} aria-label={`별 ${value}개`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className="star">
          ★
          <span className="star-fill" style={{ width: `${Math.max(0, Math.min(1, value - i)) * 100}%` }}>
            ★
          </span>
        </span>
      ))}
    </span>
  );
}
