/** Highest trailing number in a list of codes like OP-1003 or ADV-07 (0 if none). */
export function maxSeq(codes: Array<string | undefined>): number {
  let max = 0;
  for (const c of codes) {
    const m = /(\d+)\s*$/.exec(c || '');
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}
