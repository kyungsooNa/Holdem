/** 한국식 금액 표기: 243250000 → "2억 4325만" */
export function formatChips(n: number): string {
  if (n === 0) return '0';
  const sign = n < 0 ? '-' : '';
  let v = Math.abs(n);
  const parts: string[] = [];
  const jo = Math.floor(v / 1e12);
  v -= jo * 1e12;
  const eok = Math.floor(v / 1e8);
  v -= eok * 1e8;
  const man = Math.floor(v / 1e4);
  v -= man * 1e4;
  if (jo) parts.push(`${jo}조`);
  if (eok) parts.push(`${eok}억`);
  if (man) parts.push(`${man}만`);
  if (v) parts.push(`${v}`);
  return sign + parts.join(' ');
}

export function pct(p: number, digits = 1): string {
  const min = Math.pow(10, -digits);
  if (p > 0 && p * 100 < min) return `<${min}%`;
  return `${(p * 100).toFixed(digits)}%`;
}
